import { Request, Response } from "express";
import prisma from "../lib/prisma.js";
import catchAsync from "../utils/catchAsync.js";
import ApiResponse from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { ensureAssessmentVersion } from "../lib/assessment/assessmentEngine.js";
import { getAttemptQuestions } from "../utils/questionShuffle.js";

/**
 * 1. GET /api/public/exam/invite/:accessCode
 * Fetch test metadata and institution co-branding for the invite landing page
 */
export const getInviteExamInfo = catchAsync(async (req: Request, res: Response) => {
  const accessCode = req.params.accessCode as string;

  if (!accessCode) {
    throw ApiError.badRequest("Access code is required");
  }

  let test: any = null;
  let institution: any = null;
  let targetInstitutionId: string | null = null;
  let expiresAt: Date | null = null;
  let invitePasscode: string | null = null;

  // 1. First check if accessCode matches an Institution-specific Invite Link
  const invite = await prisma.institutionTestInvite.findUnique({
    where: { accessCode },
    include: {
      institution: {
        select: {
          id: true,
          name: true,
          logoUrl: true,
          email: true,
          phone1: true,
          referralCode: true,
        },
      },
      test: {
        include: {
          _count: {
            select: {
              questions: { where: { isDeleted: false } },
            },
          },
        },
      },
    },
  });

  if (invite) {
    test = invite.test;
    institution = invite.institution;
    targetInstitutionId = invite.institutionId;
    expiresAt = invite.expiresAt;
    invitePasscode = invite.passcode || test.passcode;
  } else {
    // 2. Otherwise look up custom test directly by its own accessCode
    const customTest = await prisma.test.findUnique({
      where: { accessCode },
      include: {
        institution: {
          select: {
            id: true,
            name: true,
            logoUrl: true,
            email: true,
            phone1: true,
            referralCode: true,
          },
        },
        _count: {
          select: {
            questions: { where: { isDeleted: false } },
          },
        },
      },
    });

    if (customTest) {
      test = customTest;
      institution = customTest.institution;
      targetInstitutionId = customTest.institutionId;
      expiresAt = customTest.endDate;
      invitePasscode = customTest.passcode;
    }
  }

  if (!test || test.isDeleted) {
    throw ApiError.notFound("Invalid or expired test link.");
  }

  if (!test.isActive) {
    throw ApiError.badRequest("This test is currently inactive. Please contact your institution.");
  }

  // ── LINK EXPIRY & FRAUD PREVENTION VERIFICATION ─────────────────────
  const isExpired = Boolean(expiresAt && new Date(expiresAt) < new Date());
  if (isExpired) {
    const formattedDate = new Date(expiresAt!).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    throw ApiError.forbidden(
      `This assessment invitation link expired on ${formattedDate}. For security and fraud prevention, link access has been locked. Please contact your institution coordinator or teacher to receive an updated link.`
    );
  }

  const refCode = (req.query.ref || req.query.inst) as string | undefined;

  // Resolve institution if this is a super admin test accessed via fallback refCode
  if (!targetInstitutionId && refCode) {
    const matchedInst = await prisma.institution.findFirst({
      where: {
        OR: [
          { referralCode: { equals: refCode.trim(), mode: "insensitive" } },
          { id: refCode.trim() },
        ],
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        logoUrl: true,
        email: true,
        phone1: true,
        referralCode: true,
      },
    });
    if (matchedInst) {
      institution = matchedInst;
      targetInstitutionId = matchedInst.id;
    }
  }

  // Check if institution subscription is active
  let subscriptionData: any = null;
  if (targetInstitutionId) {
    const subscription = await prisma.institutionSubscription.findUnique({
      where: { institutionId: targetInstitutionId },
      select: {
        status: true,
        usedSeats: true,
        seatLimit: true,
      },
    });

    if (!subscription || subscription.status !== "ACTIVE") {
      throw ApiError.forbidden("This institution's assessment access is currently inactive.");
    }

    subscriptionData = {
      usedSeats: subscription.usedSeats,
      seatLimit: subscription.seatLimit,
      isExceeded: subscription.usedSeats >= subscription.seatLimit,
    };
  }

  const testPayload = {
    id: test.id,
    title: test.title,
    duration: test.duration,
    instructions: test.instructions,
    termsConditions: test.termsConditions,
    questionCount: test._count.questions,
    totalQuestions:
      test.questionsToDisplay && test.questionsToDisplay > 0 && test.questionsToDisplay < test._count.questions
        ? test.questionsToDisplay
        : test._count.questions,
    questionsToDisplay: test.questionsToDisplay,
    hasPasscode: Boolean(invitePasscode || test.passcode),
    allowedAttempts:
      test.institutionId === null
        ? test.allowedAttempts || test.maxAttemptsPerUser || 1
        : test.maxAttemptsPerUser || test.allowedAttempts || 1,
    maxAttemptsPerUser:
      test.institutionId === null
        ? test.allowedAttempts || test.maxAttemptsPerUser || 1
        : test.maxAttemptsPerUser || test.allowedAttempts || 1,
    expiresAt: expiresAt ? expiresAt.toISOString() : null,
    isExpired,
  };

  res.json(
    ApiResponse.success({
      test: testPayload,
      ...testPayload,
      institution: institution,
      studentQuota: subscriptionData,
    })
  );
});

/**
 * 2. POST /api/student/exam/invite/:accessCode/start
 * Authenticate student, check quota, allocate seat atomically, and launch test
 */
export const startInviteExamAttempt = catchAsync(async (req: Request, res: Response) => {
  const accessCode = req.params.accessCode as string;
  const { passcode } = req.body;
  const userId = (req as any).user?.id;

  if (!userId) {
    throw ApiError.unauthorized("Please log in or register to take this assessment");
  }

  let test: any = null;
  let targetInstitution: any = null;
  let targetInstitutionId: string | null = null;
  let linkExpiresAt: Date | null = null;
  let requiredPasscode: string | null = null;

  // 1. Check if accessCode matches an Institution-specific Invite Link
  const invite = await prisma.institutionTestInvite.findUnique({
    where: { accessCode },
    include: {
      institution: true,
      test: {
        include: {
          questions: {
            where: { isDeleted: false },
            orderBy: { order: "asc" },
            include: {
              options: {
                orderBy: { order: "asc" },
                select: {
                  id: true,
                  text: true,
                  order: true,
                  imageUrl: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (invite) {
    test = invite.test;
    targetInstitution = invite.institution;
    targetInstitutionId = invite.institutionId;
    linkExpiresAt = invite.expiresAt;
    requiredPasscode = invite.passcode || test.passcode;
  } else {
    // 2. Otherwise look up custom test directly by its own accessCode
    const customTest = await prisma.test.findUnique({
      where: { accessCode },
      include: {
        institution: true,
        questions: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: {
            options: {
              orderBy: { order: "asc" },
              select: {
                id: true,
                text: true,
                order: true,
                imageUrl: true,
              },
            },
          },
        },
      },
    });

    if (customTest) {
      test = customTest;
      targetInstitution = customTest.institution;
      targetInstitutionId = customTest.institutionId;
      linkExpiresAt = customTest.endDate;
      requiredPasscode = customTest.passcode;
    }
  }

  if (!test || test.isDeleted || !test.isActive) {
    throw ApiError.notFound("Test is unavailable or has expired.");
  }

  if (!test.questions || test.questions.length === 0) {
    throw ApiError.badRequest("This assessment has no active questions and cannot be started yet.");
  }

  if (targetInstitutionId) {
    const instStatus = await prisma.institution.findUnique({
      where: { id: targetInstitutionId },
      select: {
        isActive: true,
        subscription: { select: { status: true } },
      },
    });
    if (!instStatus || !instStatus.isActive) {
      throw ApiError.forbidden("This institution workspace has been deactivated.");
    }
    if (instStatus.subscription?.status === "SUSPENDED") {
      throw ApiError.forbidden(
        "This institution's account is currently suspended. Please contact your institution administrator."
      );
    }
  }

  // ── LINK EXPIRY & ANTI-FRAUD VERIFICATION ───────────────────────────
  const isExpired = Boolean(linkExpiresAt && new Date(linkExpiresAt) < new Date());
  if (isExpired) {
    const formattedDate = new Date(linkExpiresAt!).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    throw ApiError.forbidden(
      `This assessment invitation link expired on ${formattedDate}. For security and fraud prevention, link access has been locked. Please contact your institution coordinator or teacher to receive an updated link.`
    );
  }

  // Passcode verification if required
  if (requiredPasscode) {
    if (!passcode || String(passcode).trim() !== requiredPasscode) {
      throw ApiError.forbidden("Invalid test passcode. Please check with your teacher or institution.");
    }
  }

  const student = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, institutionId: true },
  });

  if (!student) {
    throw ApiError.notFound("Student account not found");
  }

  // ── ATOMIC STUDENT QUOTA VERIFICATION ─────────────────────────────────
  const refCode = (req.body.ref || req.body.inst || req.query.ref || req.query.inst) as string | undefined;

  if (!targetInstitutionId && refCode) {
    const matchedInst = await prisma.institution.findFirst({
      where: {
        OR: [
          { referralCode: { equals: refCode.trim(), mode: "insensitive" } },
          { id: refCode.trim() },
        ],
        isActive: true,
      },
    });
    if (matchedInst) {
      targetInstitutionId = matchedInst.id;
      targetInstitution = matchedInst;
    }
  }

  // Also check if student was already linked to an institution
  if (!targetInstitutionId && student.institutionId) {
    targetInstitutionId = student.institutionId;
    targetInstitution = await prisma.institution.findUnique({
      where: { id: targetInstitutionId },
    });
  }

  if (targetInstitutionId) {
    await prisma.$transaction(async (tx) => {
      const sub = await tx.institutionSubscription.findUnique({
        where: { institutionId: targetInstitutionId },
      });

      if (!sub || sub.status !== "ACTIVE") {
        throw ApiError.forbidden("Institution subscription is currently inactive.");
      }

      const isAlreadyEnrolled = student.institutionId === targetInstitutionId;

      if (!isAlreadyEnrolled) {
        // New student taking test under this institution: verify quota
        if (sub.usedSeats >= sub.seatLimit) {
          throw ApiError.forbidden(
            `Student quota limit (${sub.seatLimit} students) has been reached for ${targetInstitution?.name || "this institution"}. Please contact your administrator to purchase additional student quota.`
          );
        }

        // Link student to this institution and increment used seats atomically
        await tx.user.update({
          where: { id: student.id },
          data: {
            institutionId: targetInstitutionId,
            ...(targetInstitution?.name && { schoolInstitute: targetInstitution.name }),
            ...(targetInstitution?.referralCode && { teacherReferrer: targetInstitution.referralCode }),
          },
        });

        await tx.institutionSubscription.update({
          where: { institutionId: targetInstitutionId },
          data: { usedSeats: { increment: 1 } },
        });
      } else {
        // If already enrolled, ensure schoolInstitute is kept up to date
        if (targetInstitution?.name) {
          await tx.user.update({
            where: { id: student.id },
            data: {
              schoolInstitute: targetInstitution.name,
              ...(targetInstitution.referralCode && { teacherReferrer: targetInstitution.referralCode }),
            },
          });
        }
      }
    });
  }

  // ── ATTEMPT LIMIT CHECK ────────────────────────────────────────────────
  const existingAttempts = await prisma.testAttempt.findMany({
    where: {
      userId: student.id,
      testId: test.id,
    },
    orderBy: { attemptNumber: "desc" },
  });

  // Check if student has an in-progress attempt they can resume
  const ongoing = existingAttempts.find((a) => a.status === "IN_PROGRESS");
  if (ongoing) {
    const resumedQuestions = getAttemptQuestions(
      test.questions,
      ongoing.id,
      test.shuffleQuestions,
      test.questionsToDisplay
    );

    return res.json(
      ApiResponse.success(
        {
          attemptId: ongoing.id,
          testId: test.id,
          title: test.title,
          duration: test.duration,
          expiresAt: ongoing.expiresAt,
          questions: resumedQuestions,
          totalQuestions: resumedQuestions.length,
          totalBankQuestions: test.questions.length,
          isResumed: true,
        },
        "Resumed in-progress test"
      )
    );
  }

  // Check max attempts (Super Admin tests use allowedAttempts; Custom tests use maxAttemptsPerUser)
  const allowed =
    test.institutionId === null
      ? test.allowedAttempts || test.maxAttemptsPerUser || 1
      : test.maxAttemptsPerUser || test.allowedAttempts || 1;
  if (existingAttempts.length >= allowed) {
    throw ApiError.badRequest(
      `You have reached the maximum allowed attempts (${allowed}) for this test.`
    );
  }

  // Ensure test has group mappings for proper psychometric scoring
  const existingMappings = await prisma.assessmentGroupMapping.count({
    where: { testId: test.id, isActive: true },
  });
  if (existingMappings === 0) {
    const activeGroups = await prisma.assessmentGroup.findMany({
      where: { isDeleted: false, isActive: true },
    });
    for (const [idx, g] of activeGroups.entries()) {
      await prisma.assessmentGroupMapping.create({
        data: {
          testId: test.id,
          groupId: g.id,
          order: idx + 1,
          isActive: true,
        },
      });
    }
  }

  const version = await ensureAssessmentVersion(prisma, test.id);

  // Create new TestAttempt
  const attemptNumber = existingAttempts.length + 1;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (test.duration || 30) * 60 * 1000);

  const totalInBank = test.questions.length;
  const questionsToServe =
    test.questionsToDisplay && test.questionsToDisplay > 0 && test.questionsToDisplay < totalInBank
      ? test.questionsToDisplay
      : totalInBank;

  const attempt = await prisma.testAttempt.create({
    data: {
      userId: student.id,
      testId: test.id,
      assessmentVersionId: version.id,
      attemptNumber,
      status: "IN_PROGRESS",
      startTime: now,
      expiresAt,
      lastActivityAt: now,
      totalQuestions: questionsToServe,
      attemptedCount: 0,
      selectedLanguage: "en",
    },
  });

  const attemptQuestions = getAttemptQuestions(
    test.questions,
    attempt.id,
    test.shuffleQuestions,
    test.questionsToDisplay
  );

  res.status(201).json(
    ApiResponse.success(
      {
        attemptId: attempt.id,
        testId: test.id,
        title: test.title,
        duration: test.duration,
        expiresAt: attempt.expiresAt,
        questions: attemptQuestions,
        totalQuestions: attemptQuestions.length,
        totalBankQuestions: totalInBank,
        isResumed: false,
      },
      "Test attempt started successfully"
    )
  );
});
