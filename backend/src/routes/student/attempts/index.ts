import { Prisma } from "@prisma/client";
import { Router } from "express";
import { Request, Response } from "express";
import prisma from "../../../lib/prisma.js";
import {
  autoGradeExpiredAttempt,
} from "../../../lib/examAttemptTimeouts.js";
import {
  calculateAssessmentResult,
  saveAssessmentResult,
} from "../../../lib/assessment/assessmentEngine.js";
import {
  enqueueReportJob,
  triggerReportWorker,
} from "../../../lib/report/reportQueue.js";
import catchAsync from "../../../utils/catchAsync.js";
import ApiResponse from "../../../utils/ApiResponse.js";
import { ApiError } from "../../../utils/ApiError.js";
import {
  ensureBaseLanguages,
  resolveTranslatedText,
} from "../../../lib/languages.js";
import {
  getAttemptQuestions,
  getStableQuestionSortValue,
} from "../../../utils/questionShuffle.js";
import {
  acquireSubmitLock,
  flushRedisAnswersToDb,
  getCachedAttemptMeta,
  getCachedQuestionPaper,
  getCachedSubmitResult,
  getCachedValidQuestionOptions,
  invalidateAttemptCache,
  releaseSubmitLock,
  saveAnswerToRedis,
  setCachedAttemptMeta,
  setCachedQuestionPaper,
  setCachedSubmitResult,
  setCachedValidQuestionOptions,
} from "../../../lib/examRedis.js";

const router = Router();
const START_ATTEMPT_MAX_RETRIES = 5;
const SUBMIT_ATTEMPT_MAX_RETRIES = 5;

type StudentAttemptResponse = {
  id: string;
  userId: string;
  testId: string;
  attemptNumber: number;
  status: string;
  startTime: Date;
  endTime: Date | null;
  expiresAt: Date;
  selectedLanguage: string;
  browserWarnings: number;
  isTabSwitched: boolean;
};

function getAvailableLanguageCodes(
  testLanguages: Array<{ language: { code: string } }>,
) {
  return testLanguages.length > 0
    ? testLanguages.map((item) => item.language.code)
    : ["en"];
}

function serializeStudentAttempt(
  attempt: StudentAttemptResponse,
): StudentAttemptResponse {
  return {
    id: attempt.id,
    userId: attempt.userId,
    testId: attempt.testId,
    attemptNumber: attempt.attemptNumber,
    status: attempt.status,
    startTime: attempt.startTime,
    endTime: attempt.endTime,
    expiresAt: attempt.expiresAt,
    selectedLanguage: attempt.selectedLanguage,
    browserWarnings: attempt.browserWarnings,
    isTabSwitched: attempt.isTabSwitched,
  };
}

function isRetryableTransactionError(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
  );
}

function getAnsweredQuestionCount(userAnswers: any[]) {
  return userAnswers.filter((answer) => !!answer.selectedOptionId).length;
}

function serializeUserAnswerForStudent(answer: any) {
  return {
    id: answer.id,
    attemptId: answer.attemptId,
    questionId: answer.questionId,
    selectedOptionId: answer.selectedOptionId,
    isMarkedForReview: answer.isMarkedForReview,
    isAnswered: answer.isAnswered,
    timeTakenSeconds: answer.timeTakenSeconds,
  };
}

const DEFAULT_SUBMISSION_MESSAGE =
  "Your answers have been submitted successfully. Thank you!";

function getAttemptQuestionOrder<T extends { id: string; order?: number | null }>(
  questions: T[],
  attemptId: string,
  shouldShuffle: boolean,
  questionsToDisplay?: number | null,
) {
  return getAttemptQuestions(questions, attemptId, shouldShuffle, questionsToDisplay);
}

function buildSubmitResultPayload(source: { assessmentResult?: any; reportStatus?: string }) {
  return {
    primaryGroup: source.assessmentResult?.primaryGroup ?? null,
    secondaryGroup: source.assessmentResult?.secondaryGroup ?? null,
    tertiaryGroup: source.assessmentResult?.tertiaryGroup ?? null,
    rankedGroups: source.assessmentResult?.rankedGroups ?? [],
    normalizedScores: source.assessmentResult?.normalizedScores ?? [],
    subGroupScores: source.assessmentResult?.subGroupScores ?? [],
    recommendations: source.assessmentResult?.recommendations ?? [],
    reportStatus: source.reportStatus || "PROCESSING",
  };
}

function buildSubmitApiResponse(source: {
  submissionMessage: string | null | undefined;
  assessmentResult?: any;
  reportStatus?: string;
}) {
  const showResult = true;
  return {
    showResult,
    submissionMessage:
      source.submissionMessage?.trim() || DEFAULT_SUBMISSION_MESSAGE,
    result: buildSubmitResultPayload(source),
  };
}

/**
 * Check if an IN_PROGRESS attempt has expired. If yes, auto-grade it and
 * throw so the student gets a clear "time expired" message.
 * Returns the attempt unchanged when it is still within the time window.
 */
async function enforceTimeLimit(attempt: { id: string; status: string; expiresAt: Date }) {
  if (attempt.status !== "IN_PROGRESS") {
    return;
  }

  if (new Date() > attempt.expiresAt) {
    await autoGradeExpiredAttempt(attempt.id);
    throw ApiError.badRequest(
      "Test time has expired. Your answers have been auto-submitted.",
    );
  }
}


// ─── START ATTEMPT ───────────────────────────────────────────────────────────

router.post(
  "/:testId/start",
  catchAsync(async (req: Request, res: Response) => {
    const testId = req.params.testId as string;
    const userId = req.user!.id;
    const requestedLanguageCode =
      typeof req.body.languageCode === "string" &&
      req.body.languageCode.trim()
        ? req.body.languageCode.toLowerCase().trim()
        : "en";

    await ensureBaseLanguages();

    for (let retry = 0; retry < START_ATTEMPT_MAX_RETRIES; retry++) {
      try {
        const result = await prisma.$transaction(
          async (tx) => {
            const now = new Date();
            const test = await tx.test.findUnique({
              where: { id: testId },
              include: {
                testLanguages: {
                  include: {
                    language: true,
                  },
                },
              },
            });

            if (!test || test.isDeleted || !test.isActive) {
              throw ApiError.notFound("Test not available");
            }

            const activeQuestionCount = await tx.question.count({
              where: { testId, isDeleted: false },
            });

            if (activeQuestionCount === 0) {
              throw ApiError.badRequest(
                "This test has no questions and cannot be started",
              );
            }

            const availableLanguageCodes = getAvailableLanguageCodes(
              test.testLanguages,
            );

            if (!availableLanguageCodes.includes(requestedLanguageCode)) {
              throw ApiError.badRequest(
                "Selected language is not available for this test",
              );
            }

            // if (test.startDate && now < test.startDate) {
            //   throw ApiError.badRequest("Test has not started yet");
            // }
            // if (test.endDate && now > test.endDate) {
            //   throw ApiError.badRequest("Test has expired");
            // }

            // Check for an existing IN_PROGRESS attempt
            const inProgress = await tx.testAttempt.findFirst({
              where: {
                testId,
                userId,
                status: "IN_PROGRESS",
              },
              orderBy: { startTime: "desc" },
            });

            if (inProgress) {
              // If the existing attempt has expired, auto-grade it
              if (now > inProgress.expiresAt) {
                return {
                  kind: "expired" as const,
                  attemptId: inProgress.id,
                };
              }

              // Still within time — let the student continue (same session)
              return {
                kind: "continue" as const,
                attempt: serializeStudentAttempt(inProgress),
              };
            }

            // No in-progress attempt — check if the student has remaining attempts
            const completedCount = await tx.testAttempt.count({
              where: {
                testId,
                userId,
                status: { in: ["COMPLETED", "TIMED_OUT"] },
              },
            });

            if (completedCount >= test.allowedAttempts) {
              throw ApiError.forbidden(
                `Maximum attempts (${test.allowedAttempts}) reached`,
              );
            }

            const totalAttemptCount = await tx.testAttempt.count({
              where: { testId, userId },
            });
            const assessmentVersion = await tx.assessmentVersion.findFirst({
              where: { testId, isActive: true },
              orderBy: { version: "desc" },
            });

            if (!assessmentVersion) {
              throw ApiError.badRequest("This test is not published yet and cannot be attempted");
            }

            const expiresAt = new Date(now.getTime() + test.duration * 60000);
            const attempt = await tx.testAttempt.create({
              data: {
                userId,
                testId,
                assessmentVersionId: assessmentVersion.id,
                attemptNumber: totalAttemptCount + 1,
                status: "IN_PROGRESS",
                expiresAt,
                ipAddress: (req.ip as string) || undefined,
                userAgent: (req.headers["user-agent"] as string) || undefined,
                selectedLanguage: requestedLanguageCode,
              },
            });

            return {
              kind: "created" as const,
              attempt: serializeStudentAttempt(attempt),
            };
          },
          {
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          },
        );

        if (result.kind === "expired") {
          // Auto-grade the expired attempt and retry (will create a new one if allowed)
          await autoGradeExpiredAttempt(result.attemptId);
          continue;
        }

        if (result.kind === "continue") {
          await setCachedAttemptMeta(result.attempt);
          return res.json(
            ApiResponse.success(result.attempt, "Continue existing attempt"),
          );
        }

        await setCachedAttemptMeta(result.attempt);
        return res
          .status(201)
          .json(ApiResponse.created(result.attempt, "Attempt started"));
      } catch (error) {
        if (
          isRetryableTransactionError(error) &&
          retry < START_ATTEMPT_MAX_RETRIES - 1
        ) {
          continue;
        }

        throw error;
      }
    }

    throw ApiError.conflict(
      "Could not start the attempt right now. Please try again.",
    );
  }),
);

// ─── PULL QUESTION PAPER ─────────────────────────────────────────────────────

router.get(
  "/:attemptId/questions",
  catchAsync(async (req: Request, res: Response) => {
    const attemptId = req.params.attemptId as string;
    const userId = req.user!.id;

    // Ensure any Redis-buffered answers are flushed to DB before loading attempt
    await flushRedisAnswersToDb(prisma, attemptId);

    const baseAttempt = await prisma.testAttempt.findUnique({
      where: { id: attemptId },
      include: {
        userAnswers: true,
      },
    });

    if (!baseAttempt) throw ApiError.notFound("Attempt not found");
    if (baseAttempt.userId !== userId) throw ApiError.forbidden("Access denied");

    // Strict time check — no recovery
    await enforceTimeLimit(baseAttempt);

    if (baseAttempt.status !== "IN_PROGRESS") {
      throw ApiError.forbidden("This attempt is no longer active");
    }

    await setCachedAttemptMeta(baseAttempt);

    const selectedLanguageCode = baseAttempt.selectedLanguage || "en";
    const cachedPaper = await getCachedQuestionPaper<{
      testMeta: any;
      rawQuestions: any[];
      availableLanguages: any[];
    }>(baseAttempt.testId, selectedLanguageCode);

    let testMeta: any;
    let rawQuestions: any[];
    let availableLanguages: any[];

    if (cachedPaper) {
      testMeta = cachedPaper.testMeta;
      rawQuestions = cachedPaper.rawQuestions;
      availableLanguages = cachedPaper.availableLanguages;
    } else {
      const test = await prisma.test.findUnique({
        where: { id: baseAttempt.testId },
        include: {
          testLanguages: {
            include: {
              language: true,
            },
          },
          questions: {
            where: { isDeleted: false },
            orderBy: { order: "asc" },
            include: {
              translations: {
                include: {
                  language: true,
                },
              },
              options: {
                select: {
                  id: true,
                  text: true,
                  order: true,
                  imageUrl: true,
                  translations: {
                    include: {
                      language: true,
                    },
                  },
                },
                orderBy: { order: "asc" },
              },
            },
          },
        },
      });

      if (!test) throw ApiError.notFound("Test not found");

      testMeta = {
        id: test.id,
        title: test.title,
        duration: test.duration,
        totalBankQuestions: test.questions?.length || 0,
        minAnswersRequired: test.minAnswersRequired,
        shuffleQuestions: test.shuffleQuestions,
        questionsToDisplay: test.questionsToDisplay,
      };

      // Cache valid question -> optionIds map for ultra-fast answer validation
      const validQaMap: Record<string, string[]> = {};
      rawQuestions = test.questions.map((question: any) => {
        const optionIds = question.options.map((o: any) => o.id);
        validQaMap[question.id] = optionIds;
        return {
          id: question.id,
          text: resolveTranslatedText(question, selectedLanguageCode),
          order: question.order,
          imageUrl: question.imageUrl,
          options: question.options.map((option: any) => ({
            id: option.id,
            text: resolveTranslatedText(option, selectedLanguageCode),
            order: option.order,
            imageUrl: option.imageUrl,
          })),
        };
      });

      availableLanguages = [
        { id: "en", code: "en", name: "English", isRtl: false },
        ...test.testLanguages
          .filter((item: any) => item.language.code !== "en")
          .map((item: any) => ({
            id: item.language.id,
            code: item.language.code,
            name: item.language.name,
            isRtl: item.language.isRtl,
          })),
      ];

      await Promise.all([
        setCachedQuestionPaper(baseAttempt.testId, selectedLanguageCode, {
          testMeta,
          rawQuestions,
          availableLanguages,
        }),
        setCachedValidQuestionOptions(baseAttempt.testId, validQaMap),
      ]);
    }

    const orderedQuestions = getAttemptQuestionOrder(
      rawQuestions,
      baseAttempt.id,
      testMeta.shuffleQuestions,
      testMeta.questionsToDisplay,
    );

    res.json(
      ApiResponse.success({
        test: {
          id: testMeta.id,
          title: testMeta.title,
          duration: testMeta.duration,
          totalQuestions: orderedQuestions.length,
          totalBankQuestions: testMeta.totalBankQuestions,
          expiresAt: baseAttempt.expiresAt,
          minAnswersRequired: testMeta.minAnswersRequired,
          selectedLanguage: selectedLanguageCode,
          availableLanguages,
        },
        questions: orderedQuestions,
        userAnswers: baseAttempt.userAnswers.map(serializeUserAnswerForStudent),
      }),
    );
  }),
);

// ─── CHANGE LANGUAGE ─────────────────────────────────────────────────────────

router.patch(
  "/:attemptId/language",
  catchAsync(async (req: Request, res: Response) => {
    const attemptId = req.params.attemptId as string;
    const userId = req.user!.id;
    const languageCode = (req.body.languageCode as string | undefined)
      ?.toLowerCase()
      .trim();

    if (!languageCode) {
      throw ApiError.badRequest("languageCode is required");
    }

    const attempt = await prisma.testAttempt.findUnique({
      where: { id: attemptId },
      include: {
        test: {
          include: {
            testLanguages: {
              include: {
                language: true,
              },
            },
          },
        },
      },
    });

    if (!attempt || attempt.userId !== userId) {
      throw ApiError.forbidden("Access denied");
    }

    // Strict time check — no recovery
    await enforceTimeLimit(attempt);

    if (attempt.status !== "IN_PROGRESS") {
      throw ApiError.badRequest("Attempt is no longer active");
    }

    const availableLanguageCodes = [
      "en",
      ...attempt.test.testLanguages.map((item: any) => item.language.code),
    ];

    if (!availableLanguageCodes.includes(languageCode)) {
      throw ApiError.badRequest(
        "Selected language is not available for this test",
      );
    }

    const updated = await prisma.testAttempt.update({
      where: { id: attemptId },
      data: {
        selectedLanguage: languageCode,
      },
    });

    await setCachedAttemptMeta(updated);

    res.json(
      ApiResponse.success(
        {
          id: updated.id,
          selectedLanguage: updated.selectedLanguage,
        },
        "Attempt language updated successfully",
      ),
    );
  }),
);

// ─── SAVE ANSWER (Auto-save) ─────────────────────────────────────────────────

const saveAnswerHandler = catchAsync(async (req: Request, res: Response) => {
  const attemptId = req.params.attemptId as string;
  const {
    questionId: rawQuestionId,
    selectedOptionId: rawSelectedOptionId,
    isMarkedForReview,
    timeTakenSeconds,
  } = req.body;
  const userId = req.user!.id;
  const questionId =
    typeof rawQuestionId === "string" ? rawQuestionId.trim() : "";

  if (!questionId) {
    throw ApiError.badRequest("questionId is required");
  }

  // 1. Fast Redis lookup for attempt session metadata
  let attemptMeta = await getCachedAttemptMeta(attemptId);
  if (!attemptMeta) {
    const dbAttempt = await prisma.testAttempt.findUnique({
      where: { id: attemptId },
    });
    if (!dbAttempt) {
      throw ApiError.forbidden("Access denied");
    }
    await setCachedAttemptMeta(dbAttempt);
    attemptMeta = {
      id: dbAttempt.id,
      userId: dbAttempt.userId,
      testId: dbAttempt.testId,
      status: dbAttempt.status,
      startTime: dbAttempt.startTime.toISOString(),
      expiresAt: dbAttempt.expiresAt.toISOString(),
      selectedLanguage: dbAttempt.selectedLanguage,
    };
  }

  if (attemptMeta.userId !== userId) {
    throw ApiError.forbidden("Access denied");
  }

  // Strict time check — no recovery
  await enforceTimeLimit({
    id: attemptMeta.id,
    status: attemptMeta.status,
    expiresAt: new Date(attemptMeta.expiresAt),
  });

  if (attemptMeta.status !== "IN_PROGRESS") {
    throw ApiError.badRequest("Attempt is no longer active");
  }

  const selectedOptionId =
    typeof rawSelectedOptionId === "string"
      ? rawSelectedOptionId.trim() || null
      : rawSelectedOptionId == null
        ? null
        : undefined;

  if (selectedOptionId === undefined) {
    throw ApiError.badRequest("selectedOptionId must be a string or null");
  }

  // 2. Fast Redis validation of questionId + selectedOptionId
  const cachedQa = await getCachedValidQuestionOptions(attemptMeta.testId);
  if (cachedQa) {
    const validOptions = cachedQa[questionId];
    if (!validOptions) {
      throw ApiError.badRequest("Question does not belong to this test");
    }
    if (selectedOptionId && !validOptions.includes(selectedOptionId)) {
      throw ApiError.badRequest("Selected option is invalid for this question");
    }
  } else {
    const question = await prisma.question.findFirst({
      where: {
        id: questionId,
        testId: attemptMeta.testId,
        isDeleted: false,
      },
      select: { id: true },
    });

    if (!question) {
      throw ApiError.badRequest("Question does not belong to this test");
    }

    if (selectedOptionId) {
      const option = await prisma.option.findFirst({
        where: { id: selectedOptionId, questionId },
        select: { id: true },
      });

      if (!option) {
        throw ApiError.badRequest(
          "Selected option is invalid for this question",
        );
      }
    }
  }

  // 3. Buffer answer in Redis (write-behind via BullMQ) or fall back directly to PostgreSQL
  const buffered = await saveAnswerToRedis(attemptId, attemptMeta.expiresAt, {
    questionId,
    selectedOptionId,
    isMarkedForReview: isMarkedForReview ?? false,
    timeTakenDelta: timeTakenSeconds || 0,
  });

  if (buffered) {
    return res.json(
      ApiResponse.success(serializeUserAnswerForStudent(buffered), "Answer saved")
    );
  }

  const answer = await prisma.userAnswer.upsert({
    where: {
      attemptId_questionId: { attemptId, questionId },
    },
    update: {
      selectedOptionId,
      isMarkedForReview: isMarkedForReview ?? false,
      isAnswered: !!selectedOptionId,
      timeTakenSeconds: { increment: timeTakenSeconds || 0 },
    },
    create: {
      attemptId,
      questionId,
      selectedOptionId,
      isMarkedForReview: isMarkedForReview ?? false,
      isAnswered: !!selectedOptionId,
      timeTakenSeconds: timeTakenSeconds || 0,
    },
  });

  res.json(ApiResponse.success(serializeUserAnswerForStudent(answer), "Answer saved"));
});

router.post("/:attemptId/save", saveAnswerHandler);
router.post("/:attemptId/answer", saveAnswerHandler);

// ─── SUBMIT EXAM & GRADE ─────────────────────────────────────────────────────

router.post(
  "/:attemptId/submit",
  catchAsync(async (req: Request, res: Response) => {
    const attemptId = req.params.attemptId as string;
    const userId = req.user!.id;

    // 1. Return cached submission result immediately if already finalized
    const cachedResult = await getCachedSubmitResult<{
      payload: any;
      message: string;
    }>(attemptId);
    if (cachedResult) {
      return res.json(ApiResponse.success(cachedResult.payload, cachedResult.message));
    }

    // 2. Acquire Redis distributed lock to prevent double-submit race conditions
    const lockToken = await acquireSubmitLock(attemptId);
    if (!lockToken) {
      throw ApiError.conflict("Your submission is already being processed. Please wait a moment.");
    }

    try {
      for (let retry = 0; retry < SUBMIT_ATTEMPT_MAX_RETRIES; retry++) {
        try {
          const result = await prisma.$transaction(
            async (tx) => {
              const now = new Date();
              // Flush any buffered Redis answers into PostgreSQL before grading
              await flushRedisAnswersToDb(tx, attemptId);

              const attempt = await tx.testAttempt.findUnique({
                where: { id: attemptId },
                include: {
                  test: {
                    include: {
                      questions: {
                        where: { isDeleted: false },
                        include: { options: true },
                      },
                    },
                  },
                  assessmentVersion: true,
                  userAnswers: true,
                  assessmentResult: true,
                },
              });

              if (!attempt || attempt.userId !== userId) {
                throw ApiError.forbidden("Access denied");
              }

              // Already finalized — return the existing result
              if (attempt.status === "COMPLETED" || attempt.status === "TIMED_OUT") {
                return {
                  kind: "already-finalized" as const,
                  message:
                    attempt.status === "TIMED_OUT"
                      ? "Test time has expired. Your answers were already submitted."
                      : "Exam already submitted",
                  payload: buildSubmitApiResponse({
                    submissionMessage: attempt.test.submissionMessage,
                    assessmentResult: attempt.assessmentResult,
                    reportStatus: attempt.assessmentResult?.reportStatus,
                  }),
                };
              }

              // If time expired, auto-grade as TIMED_OUT (no recovery)
              if (now > attempt.expiresAt) {
                const timedOutResult = await calculateAssessmentResult(tx, attempt);

                const timeSpent = Math.round(
                  (attempt.expiresAt.getTime() -
                    attempt.startTime.getTime()) /
                    1000,
                );

                await saveAssessmentResult(tx, attemptId, timedOutResult);
                await enqueueReportJob(tx, attemptId);

                await tx.testAttempt.update({
                  where: { id: attemptId },
                  data: {
                    status: "TIMED_OUT",
                    endTime: attempt.expiresAt,
                    totalQuestions: timedOutResult.totalQuestions,
                    attemptedCount: timedOutResult.attemptedCount,
                    timeSpent,
                  },
                });

                return {
                  kind: "timed-out" as const,
                  message: "Test time has expired. Your answers have been submitted.",
                  payload: buildSubmitApiResponse({
                    submissionMessage: attempt.test.submissionMessage,
                    assessmentResult: timedOutResult,
                    reportStatus: "PROCESSING",
                  }),
                };
              }

              // Still within time — grade and submit as COMPLETED
              const answeredQuestionCount = getAnsweredQuestionCount(
                attempt.userAnswers,
              );
              if (answeredQuestionCount < attempt.test.minAnswersRequired) {
                throw ApiError.badRequest(
                  `Minimum ${attempt.test.minAnswersRequired} answered question(s) are required before submission`,
                );
              }

              const gradedResult = await calculateAssessmentResult(tx, attempt);

              const timeSpent = Math.round(
                (now.getTime() - attempt.startTime.getTime()) / 1000,
              );

              await saveAssessmentResult(tx, attemptId, gradedResult);
              await enqueueReportJob(tx, attemptId);

              await tx.testAttempt.update({
                where: { id: attemptId },
                data: {
                  status: "COMPLETED",
                  endTime: now,
                  totalQuestions: gradedResult.totalQuestions,
                  attemptedCount: gradedResult.attemptedCount,
                  timeSpent,
                },
              });

              return {
                kind: "completed" as const,
                message: "Assessment submitted successfully",
                payload: buildSubmitApiResponse({
                  submissionMessage: attempt.test.submissionMessage,
                  assessmentResult: gradedResult,
                  reportStatus: "PROCESSING",
                }),
              };
            },
            {
              isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
            },
          );

          await invalidateAttemptCache(attemptId);
          await setCachedSubmitResult(attemptId, {
            payload: result.payload,
            message: result.message,
          });

          if (result.kind !== "already-finalized") {
            triggerReportWorker(attemptId);
          }

          return res.json(ApiResponse.success(result.payload, result.message));
        } catch (error) {
          if (
            isRetryableTransactionError(error) &&
            retry < SUBMIT_ATTEMPT_MAX_RETRIES - 1
          ) {
            continue;
          }

          throw error;
        }
      }

      throw ApiError.conflict(
        "Could not submit the attempt right now. Please try again.",
      );
    } finally {
      await releaseSubmitLock(attemptId, lockToken);
    }
  }),
);

// ─── REPORT BROWSER WARNING ──────────────────────────────────────────────────

router.post(
  "/:attemptId/browser-warning",
  catchAsync(async (req: Request, res: Response) => {
    const attemptId = req.params.attemptId as string;
    const userId = req.user!.id;

    const attempt = await prisma.testAttempt.findUnique({
      where: { id: attemptId },
    });

    if (!attempt || attempt.userId !== userId) {
      throw ApiError.forbidden("Access denied");
    }

    // Strict time check — no recovery
    await enforceTimeLimit(attempt);

    if (attempt.status !== "IN_PROGRESS") {
      throw ApiError.badRequest("Attempt is no longer active");
    }

    await prisma.testAttempt.update({
      where: { id: attemptId },
      data: {
        browserWarnings: { increment: 1 },
        isTabSwitched: true,
      },
    });

    res.json(ApiResponse.success(null, "Warning recorded"));
  }),
);

export default router;
