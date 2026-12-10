import { Router, Request, Response } from "express";
import { z } from "zod";
import prisma from "../../../lib/prisma.js";
import catchAsync from "../../../utils/catchAsync.js";
import ApiResponse from "../../../utils/ApiResponse.js";
import { ApiError } from "../../../utils/ApiError.js";
import { ensureDefaultIndividualPackages } from "../../../lib/individualPackages.js";

const router = Router();

const packageBodySchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, "Package code is required")
    .max(40)
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9_]/g, "_")),
  name: z.string().trim().min(2, "Package name is required").max(120),
  badgeText: z.string().trim().max(60).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  price: z.coerce.number().nonnegative("Price must be 0 or greater"),
  originalPrice: z.coerce.number().nonnegative().optional().nullable(),
  validityDays: z.coerce.number().int().min(1).default(365),
  testLimit: z.coerce.number().int().min(-1).refine((v) => v !== 0, "Test limit must be > 0 or -1 for unlimited"),
  includesCounseling: z.boolean().default(false),
  counselingSessions: z.coerce.number().int().min(0).default(0),
  features: z.array(z.string().trim().min(1)).default([]),
  isFeatured: z.boolean().default(false),
  order: z.coerce.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
});

// GET /api/admin/individual-packages
router.get(
  "/",
  catchAsync(async (req: Request, res: Response) => {
    await ensureDefaultIndividualPackages();

    const search = String(req.query.search || "").trim();
    const where: any = { isDeleted: false };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { code: { contains: search, mode: "insensitive" } },
      ];
    }

    const packages = await prisma.individualPackage.findMany({
      where,
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
      include: {
        _count: { select: { subscriptions: true } },
      },
    });

    res.json(ApiResponse.success(packages));
  })
);

// GET /api/admin/individual-packages/subscriptions
router.get(
  "/subscriptions",
  catchAsync(async (_req: Request, res: Response) => {
    const subscriptions = await prisma.userPackageSubscription.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        package: { select: { id: true, code: true, name: true, price: true } },
      },
    });
    res.json(ApiResponse.success(subscriptions));
  })
);

// GET /api/admin/individual-packages/counseling-requests
router.get(
  "/counseling-requests",
  catchAsync(async (_req: Request, res: Response) => {
    const requests = await prisma.counselingRequest.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
      },
    });
    res.json(ApiResponse.success(requests));
  })
);

// PATCH /api/admin/individual-packages/counseling-requests/:id
router.patch(
  "/counseling-requests/:id",
  catchAsync(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const { status, adminRemarks } = req.body;
    const validStatuses = ["SCHEDULED", "COMPLETED", "FOLLOW_UP"];

    const existing = await prisma.counselingRequest.findUnique({ where: { id } });
    if (!existing) throw ApiError.notFound("Counseling request not found");

    const updated = await prisma.counselingRequest.update({
      where: { id },
      data: {
        ...(status && validStatuses.includes(status) ? { status } : {}),
        ...(adminRemarks !== undefined ? { adminRemarks: adminRemarks ? String(adminRemarks).trim() : null } : {}),
      },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
      },
    });

    res.json(ApiResponse.success(updated, "Counseling request updated"));
  })
);

// POST /api/admin/individual-packages
router.post(
  "/",
  catchAsync(async (req: Request, res: Response) => {
    const parsed = packageBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw ApiError.badRequest(parsed.error.issues[0]?.message || "Invalid package data");
    }

    const data = parsed.data;
    const existing = await prisma.individualPackage.findFirst({
      where: { code: data.code, isDeleted: false },
    });
    if (existing) {
      throw ApiError.conflict(`A package with code ${data.code} already exists`);
    }

    const pkg = await prisma.individualPackage.create({
      data: {
        ...data,
        badgeText: data.badgeText || null,
        description: data.description || null,
        originalPrice: data.originalPrice ?? null,
        counselingSessions: data.includesCounseling ? Math.max(1, data.counselingSessions) : 0,
      },
    });

    res.status(201).json(ApiResponse.success(pkg, "Individual package created successfully"));
  })
);

// PUT /api/admin/individual-packages/:id
router.put(
  "/:id",
  catchAsync(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const parsed = packageBodySchema.partial().safeParse(req.body);
    if (!parsed.success) {
      throw ApiError.badRequest(parsed.error.issues[0]?.message || "Invalid package data");
    }

    const existing = await prisma.individualPackage.findUnique({ where: { id } });
    if (!existing || existing.isDeleted) {
      throw ApiError.notFound("Individual package not found");
    }

    const data = parsed.data;
    const includesCounseling =
      data.includesCounseling !== undefined ? data.includesCounseling : existing.includesCounseling;
    const counselingSessions =
      data.counselingSessions !== undefined ? data.counselingSessions : existing.counselingSessions;

    const updated = await prisma.individualPackage.update({
      where: { id },
      data: {
        ...data,
        counselingSessions: includesCounseling ? Math.max(1, counselingSessions) : 0,
      },
    });

    res.json(ApiResponse.success(updated, "Individual package updated successfully"));
  })
);

// DELETE /api/admin/individual-packages/:id
router.delete(
  "/:id",
  catchAsync(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const existing = await prisma.individualPackage.findUnique({ where: { id } });
    if (!existing || existing.isDeleted) {
      throw ApiError.notFound("Individual package not found");
    }

    await prisma.individualPackage.update({
      where: { id },
      data: { isDeleted: true, isActive: false },
    });

    res.json(ApiResponse.success(null, "Individual package deleted successfully"));
  })
);

export default router;
