import { Request, Response } from "express";
import crypto from "crypto";
import prisma from "../lib/prisma.js";
import catchAsync from "../utils/catchAsync.js";
import ApiResponse from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { getPaginationData, formatPaginatedResponse } from "../utils/pagination.js";
import { TenantRequest } from "../middleware/tenantContext.js";

/**
 * Generate a clean, URL-safe random access code (e.g. "kyp-9a8f2c")
 */
function generateAccessCode(): string {
  const hex = crypto.randomBytes(4).toString("hex");
  return `kyp-${hex}`;
}

/**
 * 1. GET /api/institution-portal/tests
 * List all custom tests for the tenant institution
 */
export const getTenantTests = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  if (!institutionId) {
    throw ApiError.badRequest("Tenant context missing");
  }

  const institution = await prisma.institution.findUnique({
    where: { id: institutionId },
    select: { id: true, name: true, referralCode: true },
  });

  const { skip, take, page, limit, search } = getPaginationData(req.query);
  const filterType = (req.query.type as string | undefined)?.toLowerCase();

  let conditions: any[] = [];
  if (filterType === "custom") {
    conditions = [{ institutionId, isDeleted: false }];
  } else if (filterType === "superadmin" || filterType === "platform") {
    conditions = [{ institutionId: null, isDeleted: false, isActive: true }];
  } else {
    // Show both Custom Institution Tests and Super Admin Platform Assessments
    conditions = [
      { institutionId, isDeleted: false },
      { institutionId: null, isDeleted: false, isActive: true },
    ];
  }

  const where: any = {
    OR: conditions,
  };

  if (search) {
    where.AND = [{ title: { contains: search, mode: "insensitive" } }];
  }

  const [tests, total] = await Promise.all([
    prisma.test.findMany({
      where,
      skip,
      take,
      orderBy: [
        { institutionId: "desc" },
        { createdAt: "desc" },
      ],
      include: {
        _count: {
          select: {
            questions: { where: { isDeleted: false } },
            testAttempts: true,
          },
        },
      },
    }),
    prisma.test.count({ where }),
  ]);

  const frontendBaseUrl =
    process.env.FRONTEND_URL ||
    process.env.STUDENT_PORTAL_URL ||
    "http://localhost:5173";

  // Fetch institution-specific invites for Super Admin tests
  const existingInvites = await prisma.institutionTestInvite.findMany({
    where: { institutionId },
  });
  const invitesByTestId = new Map(existingInvites.map((inv) => [inv.testId, inv]));

  // Ensure every test has an accessCode and every super admin test has an invite for this institution
  for (const t of tests) {
    if (t.institutionId === null) {
      if (!invitesByTestId.has(t.id)) {
        let inviteCode = generateAccessCode();
        while (
          (await prisma.institutionTestInvite.findUnique({ where: { accessCode: inviteCode } })) ||
          (await prisma.test.findUnique({ where: { accessCode: inviteCode } }))
        ) {
          inviteCode = generateAccessCode();
        }
        const createdInvite = await prisma.institutionTestInvite.create({
          data: {
            institutionId,
            testId: t.id,
            accessCode: inviteCode,
            expiresAt: null,
          },
        }).catch(() => null);
        if (createdInvite) {
          invitesByTestId.set(t.id, createdInvite);
        }
      }
    } else {
      if (!t.accessCode) {
        let code = generateAccessCode();
        await prisma.test.update({
          where: { id: t.id },
          data: { accessCode: code },
        }).catch(() => {});
        t.accessCode = code;
      }
    }
  }

  const formatted = tests.map((t) => {
    const isSuperAdminTest = t.institutionId === null;
    let accessCode = t.accessCode;
    let expiresAt: Date | null = t.endDate;
    let effectivePasscode: string | null = t.passcode;

    if (isSuperAdminTest) {
      const invite = invitesByTestId.get(t.id);
      if (invite) {
        accessCode = invite.accessCode;
        expiresAt = invite.expiresAt;
        effectivePasscode = invite.passcode || null;
      } else {
        effectivePasscode = null;
      }
    }

    const isExpired = Boolean(expiresAt && new Date(expiresAt) < new Date());
    const shareParam = institution?.referralCode
      ? `?ref=${encodeURIComponent(institution.referralCode)}`
      : `?inst=${encodeURIComponent(institutionId)}`;

    return {
      id: t.id,
      title: t.title,
      duration: t.duration,
      instructions: t.instructions,
      isActive: t.isActive,
      visibility: t.visibility,
      isPublic: t.isPublic,
      accessCode,
      passcode: effectivePasscode,
      hasPasscode: Boolean(effectivePasscode),
      maxAttemptsPerUser: t.maxAttemptsPerUser,
      questionCount: t._count.questions,
      questionsToDisplay: t.questionsToDisplay,
      effectiveQuestionCount:
        t.questionsToDisplay && t.questionsToDisplay > 0 && t.questionsToDisplay < t._count.questions
          ? t.questionsToDisplay
          : t._count.questions,
      totalAttempts: t._count.testAttempts,
      isSuperAdminTest,
      isCustom: !isSuperAdminTest,
      canEdit: !isSuperAdminTest,
      canDelete: !isSuperAdminTest,
      canManageQuestions: !isSuperAdminTest,
      canRegenerateLink: true,
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
      isExpired,
      source: isSuperAdminTest ? "SUPER_ADMIN" : "INSTITUTION",
      shareUrl: accessCode
        ? `${frontendBaseUrl}/exam/invite/${accessCode}${shareParam}`
        : null,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    };
  });

  res.json(ApiResponse.success(formatPaginatedResponse(formatted, total, page, limit)));
});

/**
 * 2. POST /api/institution-portal/tests
 * Create a new custom test for the tenant institution
 */
export const createTenantTest = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  if (!institutionId) {
    throw ApiError.badRequest("Tenant context missing");
  }

  const {
    title,
    duration = 30,
    instructions = "Answer all questions honestly. Choose the option that best reflects you.",
    termsConditions = "Standard assessment terms apply.",
    minAnswersRequired = 1,
    passcode,
    maxAttemptsPerUser = 1,
    shuffleQuestions = true,
    questionsToDisplay,
    autoSubmit = true,
    isActive = true,
    image,
    startDate,
    endDate,
    submissionMessage,
    groupIds,
    reportTemplateId,
  } = req.body;

  if (!title || typeof title !== "string" || !title.trim()) {
    throw ApiError.badRequest("Test title is required");
  }

  // Ensure unique accessCode
  let accessCode = generateAccessCode();
  let existing = await prisma.test.findUnique({ where: { accessCode } });
  while (existing) {
    accessCode = generateAccessCode();
    existing = await prisma.test.findUnique({ where: { accessCode } });
  }

  let selectedTemplateId: string | null = null;
  if (reportTemplateId) {
    const validTemplate = await prisma.reportTemplate.findFirst({
      where: {
        id: String(reportTemplateId),
        OR: [{ institutionId }, { institutionId: null, isActive: true }],
      },
      select: { id: true },
    });
    if (validTemplate) {
      selectedTemplateId = validTemplate.id;
    }
  }
  if (!selectedTemplateId) {
    const defaultTemplate = await prisma.reportTemplate.findFirst({
      where: { isActive: true, institutionId: null },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    selectedTemplateId = defaultTemplate?.id || null;
  }

  const test = await prisma.test.create({
    data: {
      title: title.trim(),
      duration: Number(duration) || 30,
      instructions: String(instructions || "").trim(),
      termsConditions: String(termsConditions || "").trim(),
      minAnswersRequired: Number(minAnswersRequired) || 1,
      institutionId,
      visibility: "PRIVATE_LINK",
      isPublic: false, // Strictly excluded from public website
      accessCode,
      passcode: passcode && String(passcode).trim() ? String(passcode).trim() : null,
      maxAttemptsPerUser: Number(maxAttemptsPerUser) || 1,
      allowedAttempts: Number(maxAttemptsPerUser) || 1,
      shuffleQuestions: Boolean(shuffleQuestions),
      questionsToDisplay:
        questionsToDisplay !== undefined && questionsToDisplay !== "" && Number(questionsToDisplay) > 0
          ? Number(questionsToDisplay)
          : null,
      autoSubmit: Boolean(autoSubmit),
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      image: image && String(image).trim() ? String(image).trim() : null,
      startDate: startDate ? new Date(startDate) : null,
      endDate: endDate ? new Date(endDate) : null,
      submissionMessage: submissionMessage && String(submissionMessage).trim() ? String(submissionMessage).trim() : null,
      price: 0,
      isFree: true,
      reportTemplateId: selectedTemplateId,
    },
  });

  // Attach selected assessment groups or all active groups
  const groupsToMap: string[] = Array.isArray(groupIds) && groupIds.length > 0
    ? groupIds
    : (await prisma.assessmentGroup.findMany({ where: { isDeleted: false, isActive: true }, select: { id: true }, orderBy: { order: "asc" } })).map((g) => g.id);

  if (groupsToMap.length > 0) {
    await prisma.assessmentGroupMapping.createMany({
      data: groupsToMap.map((gId: string, idx: number) => ({
        testId: test.id,
        groupId: gId,
        order: idx + 1,
        isActive: true,
      })),
      skipDuplicates: true,
    });
  }

  const frontendBaseUrl =
    process.env.FRONTEND_URL ||
    process.env.STUDENT_PORTAL_URL ||
    "http://localhost:5173";

  res.status(201).json(
    ApiResponse.success(
      {
        ...test,
        shareUrl: `${frontendBaseUrl}/exam/invite/${test.accessCode}`,
      },
      "Test created successfully"
    )
  );
});

/**
 * 3. GET /api/institution-portal/tests/:testId
 * Fetch single custom test details with questions
 */
export const getTenantTestById = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const testId = req.params.testId as string;

  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const test = await prisma.test.findFirst({
    where: {
      id: testId,
      OR: [
        { institutionId },
        { institutionId: null },
      ],
      isDeleted: false,
    },
    include: {
      questions: {
        where: { isDeleted: false },
        orderBy: { order: "asc" },
        include: {
          options: {
            orderBy: { order: "asc" },
            include: {
              assessmentScores: {
                include: {
                  group: true,
                },
              },
            },
          },
        },
      },
      assessmentGroupMappings: {
        where: { isActive: true },
        include: {
          group: true,
        },
      },
      _count: {
        select: {
          testAttempts: true,
        },
      },
    },
  });

  if (!test) {
    throw ApiError.notFound("Test not found or access denied");
  }

  const isSuperAdminTest = test.institutionId === null;
  let accessCode = test.accessCode;
  let expiresAt: Date | null = test.endDate;

  const [institution, invite] = await Promise.all([
    prisma.institution.findUnique({
      where: { id: institutionId },
      select: { referralCode: true },
    }),
    isSuperAdminTest
      ? prisma.institutionTestInvite.findFirst({
          where: { institutionId, testId: test.id },
          select: { accessCode: true, expiresAt: true, passcode: true },
        })
      : Promise.resolve(null),
  ]);

  let effectivePasscode: string | null = isSuperAdminTest ? null : test.passcode;
  if (isSuperAdminTest && invite) {
    accessCode = invite.accessCode;
    expiresAt = invite.expiresAt;
    effectivePasscode = invite.passcode || null;
  }

  const shareParam = institution?.referralCode
    ? `?ref=${encodeURIComponent(institution.referralCode)}`
    : `?inst=${encodeURIComponent(institutionId)}`;

  const frontendBaseUrl =
    process.env.FRONTEND_URL ||
    process.env.STUDENT_PORTAL_URL ||
    "http://localhost:5173";

  res.json(
    ApiResponse.success({
      ...test,
      accessCode,
      passcode: effectivePasscode,
      hasPasscode: Boolean(effectivePasscode),
      totalAttempts: test._count?.testAttempts ?? 0,
      isSuperAdminTest,
      isCustom: !isSuperAdminTest,
      canEdit: !isSuperAdminTest,
      canDelete: !isSuperAdminTest,
      canManageQuestions: !isSuperAdminTest,
      source: isSuperAdminTest ? "SUPER_ADMIN" : "INSTITUTION",
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
      isExpired: Boolean(expiresAt && new Date(expiresAt) < new Date()),
      shareUrl: accessCode ? `${frontendBaseUrl}/exam/invite/${accessCode}${shareParam}` : null,
    })
  );
});

/**
 * 4. PUT /api/institution-portal/tests/:testId
 * Update test settings
 */
export const updateTenantTest = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const testId = req.params.testId as string;

  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const existing = await prisma.test.findFirst({
    where: { id: testId, institutionId, isDeleted: false },
  });

  if (!existing) {
    throw ApiError.notFound("Test not found or access denied");
  }

  const {
    title,
    duration,
    instructions,
    termsConditions,
    minAnswersRequired,
    passcode,
    maxAttemptsPerUser,
    isActive,
    shuffleQuestions,
    questionsToDisplay,
    autoSubmit,
    image,
    startDate,
    endDate,
    submissionMessage,
    groupIds,
    reportTemplateId,
  } = req.body;

  let resolvedTemplateId: string | null | undefined = undefined;
  if (reportTemplateId !== undefined) {
    if (!reportTemplateId) {
      resolvedTemplateId = null;
    } else {
      const validTemplate = await prisma.reportTemplate.findFirst({
        where: {
          id: String(reportTemplateId),
          OR: [{ institutionId }, { institutionId: null, isActive: true }],
        },
        select: { id: true },
      });
      if (validTemplate) {
        resolvedTemplateId = validTemplate.id;
      }
    }
  }

  const updated = await prisma.test.update({
    where: { id: testId },
    data: {
      ...(title !== undefined && { title: String(title).trim() }),
      ...(duration !== undefined && { duration: Number(duration) }),
      ...(instructions !== undefined && { instructions: String(instructions) }),
      ...(termsConditions !== undefined && { termsConditions: String(termsConditions) }),
      ...(minAnswersRequired !== undefined && { minAnswersRequired: Number(minAnswersRequired) }),
      ...(passcode !== undefined && {
        passcode: passcode && String(passcode).trim() ? String(passcode).trim() : null,
      }),
      ...(maxAttemptsPerUser !== undefined && {
        maxAttemptsPerUser: Number(maxAttemptsPerUser),
        allowedAttempts: Number(maxAttemptsPerUser),
      }),
      ...(isActive !== undefined && { isActive: Boolean(isActive) }),
      ...(shuffleQuestions !== undefined && { shuffleQuestions: Boolean(shuffleQuestions) }),
      ...(questionsToDisplay !== undefined && {
        questionsToDisplay:
          questionsToDisplay !== null && questionsToDisplay !== "" && Number(questionsToDisplay) > 0
            ? Number(questionsToDisplay)
            : null,
      }),
      ...(autoSubmit !== undefined && { autoSubmit: Boolean(autoSubmit) }),
      ...(image !== undefined && { image: image && String(image).trim() ? String(image).trim() : null }),
      ...(startDate !== undefined && { startDate: startDate ? new Date(startDate) : null }),
      ...(endDate !== undefined && { endDate: endDate ? new Date(endDate) : null }),
      ...(submissionMessage !== undefined && {
        submissionMessage: submissionMessage && String(submissionMessage).trim() ? String(submissionMessage).trim() : null,
      }),
      ...(resolvedTemplateId !== undefined && { reportTemplateId: resolvedTemplateId }),
    },
  });

  if (Array.isArray(groupIds)) {
    await prisma.assessmentGroupMapping.deleteMany({ where: { testId } });
    if (groupIds.length > 0) {
      await prisma.assessmentGroupMapping.createMany({
        data: groupIds.map((gId: string, idx: number) => ({
          testId,
          groupId: gId,
          order: idx + 1,
          isActive: true,
        })),
        skipDuplicates: true,
      });
    }
  }

  res.json(ApiResponse.success(updated, "Test updated successfully"));
});

/**
 * 5. DELETE /api/institution-portal/tests/:testId
 * Soft delete a tenant test
 */
export const deleteTenantTest = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const testId = req.params.testId as string;

  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const existing = await prisma.test.findFirst({
    where: { id: testId, institutionId, isDeleted: false },
  });

  if (!existing) {
    throw ApiError.notFound("Test not found or access denied");
  }

  await prisma.test.update({
    where: { id: testId },
    data: { isDeleted: true },
  });

  res.json(ApiResponse.success(null, "Test deleted successfully"));
});

/**
 * 6. POST /api/institution-portal/tests/:testId/regenerate-link
 * Regenerate a new access code / secret link if compromised, with optional expiration
 */
export const regenerateTenantTestLink = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const testId = req.params.testId as string;
  const { expiryOption, customExpiryDate, passcode } = req.body || {};
  const hasPasscodeInput = passcode !== undefined;
  const normalizedPasscode =
    passcode && String(passcode).trim() ? String(passcode).trim() : null;

  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  // Determine expiration window
  let newExpiresAt: Date | null | undefined = undefined;
  if (expiryOption === "24h") {
    newExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  } else if (expiryOption === "3d") {
    newExpiresAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  } else if (expiryOption === "7d") {
    newExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  } else if (expiryOption === "30d") {
    newExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  } else if (expiryOption === "never" || expiryOption === "none") {
    newExpiresAt = null;
  } else if (expiryOption === "custom" && customExpiryDate) {
    newExpiresAt = new Date(customExpiryDate);
  }

  // Find target test (either custom belonging to this institution or active Super Admin test)
  const test = await prisma.test.findFirst({
    where: {
      id: testId,
      OR: [
        { institutionId },
        { institutionId: null, isDeleted: false, isActive: true },
      ],
    },
  });

  if (!test) {
    throw ApiError.notFound("Test not found or access denied");
  }

  const institution = await prisma.institution.findUnique({
    where: { id: institutionId },
    select: { referralCode: true },
  });

  const frontendBaseUrl =
    process.env.FRONTEND_URL ||
    process.env.STUDENT_PORTAL_URL ||
    "http://localhost:5173";

  // Generate unique accessCode
  let accessCode = generateAccessCode();
  while (
    (await prisma.institutionTestInvite.findUnique({ where: { accessCode } })) ||
    (await prisma.test.findUnique({ where: { accessCode } }))
  ) {
    accessCode = generateAccessCode();
  }

  const isSuperAdminTest = test.institutionId === null;
  const shareParam = institution?.referralCode
    ? `?ref=${encodeURIComponent(institution.referralCode)}`
    : `?inst=${encodeURIComponent(institutionId)}`;

  if (isSuperAdminTest) {
    // Upsert institution test invite
    const invite = await prisma.institutionTestInvite.upsert({
      where: {
        institutionId_testId: { institutionId, testId },
      },
      update: {
        accessCode,
        ...(newExpiresAt !== undefined && { expiresAt: newExpiresAt }),
        ...(hasPasscodeInput && { passcode: normalizedPasscode }),
        updatedAt: new Date(),
      },
      create: {
        institutionId,
        testId,
        accessCode,
        expiresAt: newExpiresAt !== undefined ? newExpiresAt : null,
        passcode: hasPasscodeInput ? normalizedPasscode : null,
      },
    });

    const isExpired = Boolean(invite.expiresAt && new Date(invite.expiresAt) < new Date());
    return res.json(
      ApiResponse.success({
        accessCode: invite.accessCode,
        expiresAt: invite.expiresAt ? invite.expiresAt.toISOString() : null,
        isExpired,
        passcode: invite.passcode || null,
        hasPasscode: Boolean(invite.passcode),
        shareUrl: `${frontendBaseUrl}/exam/invite/${invite.accessCode}${shareParam}`,
      }, "Super Admin assessment student invite link regenerated successfully")
    );
  } else {
    // Custom test
    const updated = await prisma.test.update({
      where: { id: testId },
      data: {
        accessCode,
        ...(newExpiresAt !== undefined && { endDate: newExpiresAt }),
        ...(hasPasscodeInput && { passcode: normalizedPasscode }),
      },
    });

    const isExpired = Boolean(updated.endDate && new Date(updated.endDate) < new Date());
    return res.json(
      ApiResponse.success({
        accessCode: updated.accessCode,
        expiresAt: updated.endDate ? updated.endDate.toISOString() : null,
        isExpired,
        passcode: updated.passcode || null,
        hasPasscode: Boolean(updated.passcode),
        shareUrl: `${frontendBaseUrl}/exam/invite/${updated.accessCode}${shareParam}`,
      }, "Custom assessment student invite link regenerated successfully")
    );
  }
});

/**
 * 6b. PATCH /api/institution-portal/tests/:testId/invite-passcode
 * Set, update, or remove per-institution passcode on a Super Admin or Custom test invite
 */
export const updateTenantTestInvitePasscode = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const testId = req.params.testId as string;
  const { passcode } = req.body || {};

  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const normalizedPasscode =
    passcode && String(passcode).trim() ? String(passcode).trim() : null;

  const test = await prisma.test.findFirst({
    where: {
      id: testId,
      OR: [
        { institutionId },
        { institutionId: null, isDeleted: false, isActive: true },
      ],
    },
  });

  if (!test) {
    throw ApiError.notFound("Test not found or access denied");
  }

  if (test.institutionId === null) {
    let invite = await prisma.institutionTestInvite.findUnique({
      where: { institutionId_testId: { institutionId, testId } },
    });

    if (invite) {
      invite = await prisma.institutionTestInvite.update({
        where: { id: invite.id },
        data: { passcode: normalizedPasscode },
      });
    } else {
      let accessCode = generateAccessCode();
      while (
        (await prisma.institutionTestInvite.findUnique({ where: { accessCode } })) ||
        (await prisma.test.findUnique({ where: { accessCode } }))
      ) {
        accessCode = generateAccessCode();
      }
      invite = await prisma.institutionTestInvite.create({
        data: {
          institutionId,
          testId,
          accessCode,
          passcode: normalizedPasscode,
        },
      });
    }

    return res.json(
      ApiResponse.success(
        {
          passcode: invite.passcode || null,
          hasPasscode: Boolean(invite.passcode),
        },
        normalizedPasscode
          ? "Passcode protection enabled for this assessment link"
          : "Passcode protection removed"
      )
    );
  }

  const updated = await prisma.test.update({
    where: { id: testId },
    data: { passcode: normalizedPasscode },
  });

  return res.json(
    ApiResponse.success(
      {
        passcode: updated.passcode || null,
        hasPasscode: Boolean(updated.passcode),
      },
      normalizedPasscode
        ? "Passcode protection enabled for this assessment"
        : "Passcode protection removed"
    )
  );
});

/**
 * 7. GET /api/institution-portal/tests/:testId/questions
 * List all questions for the tenant's test
 */
export const getTenantTestQuestions = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const testId = req.params.testId as string;
  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const test = await prisma.test.findFirst({
    where: {
      id: testId,
      OR: [
        { institutionId },
        { institutionId: null },
      ],
      isDeleted: false,
    },
    select: { id: true, title: true, institutionId: true },
  });
  if (!test) throw ApiError.notFound("Test not found or access denied");

  const questions = await prisma.question.findMany({
    where: { testId, isDeleted: false },
    orderBy: { order: "asc" },
    include: {
      options: {
        orderBy: { order: "asc" },
        include: {
          assessmentScores: {
            include: { group: true }
          }
        }
      }
    }
  });

  res.json(ApiResponse.success(questions));
});

/**
 * 7b. GET /api/institution-portal/tests/:testId/questions/:questionId
 * Get a single question with its options and scoring
 */
export const getTenantTestQuestionById = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const testId = req.params.testId as string;
  const questionId = req.params.questionId as string;
  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const test = await prisma.test.findFirst({
    where: {
      id: testId,
      OR: [
        { institutionId },
        { institutionId: null },
      ],
      isDeleted: false,
    },
    select: { id: true, title: true, institutionId: true },
  });
  if (!test) throw ApiError.notFound("Test not found or access denied");

  const question = await prisma.question.findFirst({
    where: { id: questionId, testId, isDeleted: false },
    include: {
      options: {
        orderBy: { order: "asc" },
        include: {
          assessmentScores: {
            include: { group: true }
          }
        }
      }
    }
  });
  if (!question) throw ApiError.notFound("Question not found");

  res.json(ApiResponse.success(question));
});

/**
 * 8. POST /api/institution-portal/tests/:testId/questions
 * Create a new question for the tenant's test
 */
export const createTenantTestQuestion = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const testId = req.params.testId as string;
  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const test = await prisma.test.findFirst({
    where: { id: testId, institutionId, isDeleted: false },
  });
  if (!test) throw ApiError.notFound("Test not found or access denied");

  const { text, options, order, imageUrl } = req.body;
  if (!text || typeof text !== "string" || !text.trim()) {
    throw ApiError.badRequest("Question text is required");
  }

  let questionOrder = order;
  if (typeof questionOrder !== "number") {
    const lastQuestion = await prisma.question.findFirst({
      where: { testId, isDeleted: false },
      orderBy: { order: "desc" },
      select: { order: true }
    });
    questionOrder = (lastQuestion?.order || 0) + 1;
  }

  const createdQuestion = await prisma.$transaction(async (tx) => {
    const q = await tx.question.create({
      data: {
        testId,
        text: text.trim(),
        order: questionOrder,
        imageUrl: imageUrl ? imageUrl.trim() : null,
      }
    });

    if (Array.isArray(options) && options.length > 0) {
      for (const [idx, opt] of options.entries()) {
        const optText = typeof opt === "string" ? opt : opt.text;
        if (!optText || !optText.trim()) continue;

        const createdOpt = await tx.option.create({
          data: {
            questionId: q.id,
            text: optText.trim(),
            order: opt.order || idx + 1,
            imageUrl: opt.imageUrl ? opt.imageUrl.trim() : null,
          }
        });

        const scoresToInsert: Array<{ groupId: string; score: number }> = [];
        if (Array.isArray(opt.assessmentScores) && opt.assessmentScores.length > 0) {
          for (const s of opt.assessmentScores) {
            if (s.groupId && s.score !== undefined) {
              scoresToInsert.push({ groupId: s.groupId, score: Number(s.score) || 0 });
            }
          }
        } else if (opt.groupId && opt.score !== undefined) {
          scoresToInsert.push({ groupId: opt.groupId, score: Number(opt.score) || 0 });
        }

        for (const s of scoresToInsert) {
          // Ensure mapping exists on test
          const mapCount = await tx.assessmentGroupMapping.count({
            where: { testId, groupId: s.groupId, isActive: true },
          });
          if (mapCount === 0) {
            await tx.assessmentGroupMapping.create({
              data: { testId, groupId: s.groupId, isActive: true, order: 0 },
            });
          }

          await tx.assessmentOptionScore.create({
            data: {
              optionId: createdOpt.id,
              groupId: s.groupId,
              score: s.score,
            },
          });
        }
      }
    }

    return q;
  });

  res.status(201).json(ApiResponse.created(createdQuestion));
});

/**
 * 9. PUT /api/institution-portal/tests/:testId/questions/:questionId
 * Update an existing question and its options
 */
export const updateTenantTestQuestion = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const testId = req.params.testId as string;
  const questionId = req.params.questionId as string;
  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const test = await prisma.test.findFirst({
    where: { id: testId, institutionId, isDeleted: false },
  });
  if (!test) throw ApiError.notFound("Test not found or access denied");

  const question = await prisma.question.findFirst({
    where: { id: questionId, testId, isDeleted: false }
  });
  if (!question) throw ApiError.notFound("Question not found");

  const { text, options, order, imageUrl } = req.body;

  await prisma.$transaction(async (tx) => {
    if (text !== undefined || order !== undefined || imageUrl !== undefined) {
      await tx.question.update({
        where: { id: questionId },
        data: {
          ...(text ? { text: text.trim() } : {}),
          ...(typeof order === "number" ? { order } : {}),
          ...(imageUrl !== undefined ? { imageUrl: imageUrl ? imageUrl.trim() : null } : {}),
        }
      });
    }

    if (Array.isArray(options)) {
      await tx.option.deleteMany({
        where: { questionId }
      });

      for (const [idx, opt] of options.entries()) {
        const optText = typeof opt === "string" ? opt : opt.text;
        if (!optText || !optText.trim()) continue;

        const createdOpt = await tx.option.create({
          data: {
            questionId,
            text: optText.trim(),
            order: opt.order || idx + 1,
            imageUrl: opt.imageUrl ? opt.imageUrl.trim() : null,
          }
        });

        const scoresToInsert: Array<{ groupId: string; score: number }> = [];
        if (Array.isArray(opt.assessmentScores) && opt.assessmentScores.length > 0) {
          for (const s of opt.assessmentScores) {
            if (s.groupId && s.score !== undefined) {
              scoresToInsert.push({ groupId: s.groupId, score: Number(s.score) || 0 });
            }
          }
        } else if (opt.groupId && opt.score !== undefined) {
          scoresToInsert.push({ groupId: opt.groupId, score: Number(opt.score) || 0 });
        }

        for (const s of scoresToInsert) {
          const mapCount = await tx.assessmentGroupMapping.count({
            where: { testId, groupId: s.groupId, isActive: true },
          });
          if (mapCount === 0) {
            await tx.assessmentGroupMapping.create({
              data: { testId, groupId: s.groupId, isActive: true, order: 0 },
            });
          }

          await tx.assessmentOptionScore.create({
            data: {
              optionId: createdOpt.id,
              groupId: s.groupId,
              score: s.score,
            },
          });
        }
      }
    }
  });

  res.json(ApiResponse.success({ id: questionId, message: "Question updated successfully" }));
});

/**
 * 10. DELETE /api/institution-portal/tests/:testId/questions/:questionId
 * Soft delete question
 */
export const deleteTenantTestQuestion = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const testId = req.params.testId as string;
  const questionId = req.params.questionId as string;
  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const test = await prisma.test.findFirst({
    where: { id: testId, institutionId, isDeleted: false },
  });
  if (!test) throw ApiError.notFound("Test not found or access denied");

  const question = await prisma.question.findFirst({
    where: { id: questionId, testId, isDeleted: false }
  });
  if (!question) throw ApiError.notFound("Question not found");

  await prisma.question.update({
    where: { id: questionId },
    data: { isDeleted: true }
  });

  res.json(ApiResponse.success({ id: questionId, message: "Question deleted successfully" }));
});

/**
 * 11. POST /api/institution-portal/tests/:testId/questions/bulk-upload
 * Bulk upload questions from Excel or CSV
 */
export const bulkUploadTenantTestQuestions = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const testId = req.params.testId as string;
  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const test = await prisma.test.findFirst({
    where: { id: testId, institutionId, isDeleted: false },
  });
  if (!test) throw ApiError.notFound("Test not found or access denied");

  const { rows } = req.body;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw ApiError.badRequest("Rows array is required and must not be empty");
  }

  const lastQuestion = await prisma.question.findFirst({
    where: { testId, isDeleted: false },
    orderBy: { order: "desc" },
    select: { order: true }
  });
  let currentOrder = lastQuestion?.order || 0;

  const groups = await prisma.assessmentGroup.findMany({
    where: { isDeleted: false }
  });
  const groupCodeMap = new Map<string, string>();
  for (const g of groups) {
    groupCodeMap.set(g.code.toUpperCase(), g.id);
    groupCodeMap.set(g.name.toUpperCase(), g.id);
  }

  let createdCount = 0;

  await prisma.$transaction(async (tx) => {
    for (const row of rows) {
      const qText = (row.questionText || row.question || row.text || row.Question || "")?.toString().trim();
      if (!qText) continue;

      currentOrder += 1;
      const q = await tx.question.create({
        data: {
          testId,
          text: qText,
          order: currentOrder
        }
      });
      createdCount++;

      const optionsToCreate: Array<{ text: string; scores: Array<{ groupId: string; score: number }> }> = [];

      if (Array.isArray(row.options)) {
        for (const opt of row.options) {
          const optText = typeof opt === "string" ? opt : opt.text;
          if (optText && optText.trim()) {
            optionsToCreate.push({
              text: optText.trim(),
              scores: opt.assessmentScores || []
            });
          }
        }
      } else {
        for (let i = 1; i <= 10; i++) {
          const optKey = `option${i}`;
          const optVal = (row[optKey] || row[`Option ${i}`] || row[`option_${i}`] || "")?.toString().trim();
          if (optVal) {
            const scores: Array<{ groupId: string; score: number }> = [];
            for (const [key, val] of Object.entries(row)) {
              if (key.toLowerCase().startsWith(`option${i}_`)) {
                const groupIdentifier = key.substring(`option${i}_`.length).toUpperCase();
                const matchedGroupId = groupCodeMap.get(groupIdentifier);
                if (matchedGroupId && !isNaN(Number(val))) {
                  scores.push({ groupId: matchedGroupId, score: Number(val) });
                }
              }
            }
            optionsToCreate.push({ text: optVal, scores });
          }
        }
      }

      for (const [idx, opt] of optionsToCreate.entries()) {
        const createdOpt = await tx.option.create({
          data: {
            questionId: q.id,
            text: opt.text,
            order: idx + 1
          }
        });

        for (const s of opt.scores) {
          await tx.assessmentOptionScore.create({
            data: {
              optionId: createdOpt.id,
              groupId: s.groupId,
              score: s.score
            }
          });
        }
      }
    }
  });

  res.json(ApiResponse.success({
    message: `Successfully uploaded ${createdCount} questions`,
    totalUploaded: createdCount
  }));
});

/**
 * 12. GET /api/institution-portal/tests/assessment-groups
 * List all available assessment groups for scoring alignment
 */
export const getTenantAssessmentGroups = catchAsync(async (req: TenantRequest, res: Response) => {
  const groups = await prisma.assessmentGroup.findMany({
    where: { isDeleted: false, isActive: true },
    orderBy: { order: "asc" },
    select: {
      id: true,
      name: true,
      code: true,
      description: true,
      color: true,
    },
  });

  res.json(ApiResponse.success(groups));
});

/**
 * 13. GET /api/institution/report-templates
 * List institution's custom report templates + active global templates
 */
export const getTenantReportTemplates = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const templates = await prisma.reportTemplate.findMany({
    where: {
      OR: [
        { institutionId },
        { institutionId: null, isActive: true },
      ],
    },
    include: {
      _count: { select: { tests: true } },
    },
    orderBy: [
      { institutionId: "desc" },
      { createdAt: "desc" },
    ],
  });

  const formatted = templates.map((t) => ({
    ...t,
    isCustom: t.institutionId === institutionId,
    isGlobal: t.institutionId === null,
  }));

  res.json(ApiResponse.success(formatted));
});

/**
 * 14. POST /api/institution/report-templates
 * Create an institution-owned report template
 */
export const createTenantReportTemplate = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const {
    name,
    coverTitle,
    page7Heading,
    recommendedTest,
    brandingConfig,
    isActive = true,
  } = req.body || {};

  if (!name || typeof name !== "string" || !name.trim()) {
    throw ApiError.badRequest("Template name is required");
  }

  const created = await prisma.reportTemplate.create({
    data: {
      name: name.trim(),
      coverTitle: coverTitle ? String(coverTitle).trim() : null,
      page7Heading: page7Heading ? String(page7Heading).trim() : null,
      recommendedTest: recommendedTest ? String(recommendedTest).trim() : null,
      brandingConfig: brandingConfig && typeof brandingConfig === "object" ? brandingConfig : {},
      isActive: Boolean(isActive),
      institutionId,
    },
  });

  res.status(201).json(
    ApiResponse.success(
      { ...created, isCustom: true, isGlobal: false },
      "Report template created successfully"
    )
  );
});

/**
 * 15. PUT /api/institution/report-templates/:templateId
 * Update an institution-owned report template
 */
export const updateTenantReportTemplate = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const templateId = req.params.templateId as string;
  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const existing = await prisma.reportTemplate.findFirst({
    where: { id: templateId, institutionId },
  });
  if (!existing) {
    throw ApiError.notFound("Report template not found or access denied");
  }

  const {
    name,
    coverTitle,
    page7Heading,
    recommendedTest,
    brandingConfig,
    isActive,
  } = req.body || {};

  const updated = await prisma.reportTemplate.update({
    where: { id: templateId },
    data: {
      ...(name !== undefined && { name: String(name).trim() }),
      ...(coverTitle !== undefined && { coverTitle: coverTitle ? String(coverTitle).trim() : null }),
      ...(page7Heading !== undefined && { page7Heading: page7Heading ? String(page7Heading).trim() : null }),
      ...(recommendedTest !== undefined && { recommendedTest: recommendedTest ? String(recommendedTest).trim() : null }),
      ...(brandingConfig !== undefined && { brandingConfig: brandingConfig || {} }),
      ...(isActive !== undefined && { isActive: Boolean(isActive) }),
    },
  });

  res.json(
    ApiResponse.success(
      { ...updated, isCustom: true, isGlobal: false },
      "Report template updated successfully"
    )
  );
});

/**
 * 16. DELETE /api/institution/report-templates/:templateId
 * Delete an institution-owned report template
 */
export const deleteTenantReportTemplate = catchAsync(async (req: TenantRequest, res: Response) => {
  const institutionId = req.tenant?.institutionId;
  const templateId = req.params.templateId as string;
  if (!institutionId) throw ApiError.badRequest("Tenant context missing");

  const existing = await prisma.reportTemplate.findFirst({
    where: { id: templateId, institutionId },
  });
  if (!existing) {
    throw ApiError.notFound("Report template not found or access denied");
  }

  await prisma.$transaction([
    prisma.test.updateMany({
      where: { institutionId, reportTemplateId: templateId },
      data: { reportTemplateId: null },
    }),
    prisma.reportTemplate.delete({
      where: { id: templateId },
    }),
  ]);

  res.json(ApiResponse.success(null, "Report template deleted successfully"));
});
