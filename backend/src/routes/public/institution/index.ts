import { Router, Request, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { z } from "zod";
import prisma from "../../../lib/prisma.js";
import { generateAccessToken } from "../../../lib/jwt.js";
import { ApiError } from "../../../utils/ApiError.js";
import ApiResponse from "../../../utils/ApiResponse.js";

const router = Router();

const publicRegisterSchema = z.object({
  name: z.string().trim().min(2, "Institution name must be at least 2 characters").max(120),
  email: z.string().trim().email("Please provide a valid email address").transform((v) => v.toLowerCase()),
  phone: z.string().trim().max(25).optional(),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
  customReferralCode: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{3,24}$/, "Referral code must be 3-24 alphanumeric characters")
    .optional()
    .or(z.literal("")),
});

/**
 * 1. POST /api/public/institution/register
 * Self-Service Institution Onboarding (Public Web Flow)
 */
router.post("/register", async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parsed = publicRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      throw ApiError.badRequest(parsed.error.issues[0]?.message || "Invalid registration details.");
    }
    const { name, email, phone, password, customReferralCode } = parsed.data;

    // Check if owner email exists
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw ApiError.conflict("An account with this email already exists.");
    }

    // Generate unique referral code (e.g. STMARYS2026 or sanitize name)
    let referralCode = customReferralCode
      ? customReferralCode.trim().toUpperCase()
      : name.replace(/[^a-zA-Z0-9]/g, "").substring(0, 8).toUpperCase() + Math.floor(100 + Math.random() * 900);

    const existingCode = await prisma.institution.findUnique({ where: { referralCode } });
    if (existingCode) {
      referralCode = `${referralCode}_${Math.floor(100 + Math.random() * 900)}`;
    }

    // Find or create INSTITUTION_ADMIN role
    let instAdminRole = await prisma.role.findFirst({
      where: { name: "INSTITUTION_ADMIN" },
    });

    if (!instAdminRole) {
      instAdminRole = await prisma.role.create({
        data: { name: "INSTITUTION_ADMIN", isSystem: true, description: "Institution Administrator / Owner" },
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Transactional multi-tenant creation
    const result = await prisma.$transaction(async (tx) => {
      // Self-service registration always starts on the starter/trial tier — never grant paid Enterprise/Gold for free
      let plan = await tx.subscriptionPlan.findFirst({
        where: { code: "BRONZE" },
      });

      if (!plan) {
        plan = await tx.subscriptionPlan.findFirst({
          orderBy: { priceMonthly: "asc" },
        });
      }

      if (!plan) {
        plan = await tx.subscriptionPlan.create({
          data: {
            name: "Starter Trial Plan",
            code: "BRONZE",
            description: "Starter 14-day trial institution workspace",
            priceMonthly: 0,
            priceAnnual: 0,
            maxStudents: 50,
            features: ["STUDENT_ROSTER", "ASSESSMENT_CAMPAIGNS"],
          },
        });
      }

      const seatLimit = Math.min(plan.maxStudents || 50, 50);

      // Create Institution
      const institution = await tx.institution.create({
        data: {
          name,
          email,
          phone1: phone || null,
          referralCode,
          isActive: true,
        },
      });

      // Create Owner User
      const user = await tx.user.create({
        data: {
          name,
          email,
          phone: phone || null,
          password: hashedPassword,
          roleId: instAdminRole!.id,
          institutionId: institution.id,
          isActive: true,
        },
      });

      // Create InstitutionMembership
      await tx.institutionMembership.create({
        data: {
          institutionId: institution.id,
          userId: user.id,
          role: "INSTITUTION_OWNER",
          status: "ACTIVE",
        },
      });

      // Create InstitutionSubscription in 14-day TRIALING status until paid checkout
      const periodEnd = new Date();
      periodEnd.setDate(periodEnd.getDate() + 14);

      const subscription = await tx.institutionSubscription.create({
        data: {
          institutionId: institution.id,
          planId: plan.id,
          status: "TRIALING",
          billingCycle: "MONTHLY",
          usedSeats: 0,
          seatLimit,
          currentPeriodStart: new Date(),
          currentPeriodEnd: periodEnd,
        },
      });

      return { institution, user, subscription, plan };
    });

    // Generate JWT access token for Institution Portal
    const accessToken = generateAccessToken(
      {
        id: result.user.id,
        email: result.user.email,
        role: "INSTITUTION_OWNER",
        name: result.user.name,
      },
      "24h"
    );

    const publicWebsiteUrl = (
      process.env.PUBLIC_WEBSITE_URL ||
      process.env.FRONTEND_URL ||
      "https://kyp5.com"
    ).replace(/\/+$/, "");

    const referralUrl = `${publicWebsiteUrl}/sign-up?ref=${result.institution.referralCode}`;

    res.status(201).json(
      ApiResponse.success(
        {
          accessToken,
          user: {
            id: result.user.id,
            name: result.user.name,
            email: result.user.email,
            role: "INSTITUTION_OWNER",
          },
          institution: {
            id: result.institution.id,
            name: result.institution.name,
            referralCode: result.institution.referralCode,
            referralUrl,
            subscription: result.subscription,
          },
          subscription: {
            planName: result.plan?.name || "Silver Plan",
            seatLimit: result.subscription.seatLimit,
          },
        },
        "Institution registered successfully! Customer workspace activated."
      )
    );
  } catch (error) {
    next(error);
  }
});

/**
 * 2. GET /api/public/institution/verify-referral/:code
 * Public Referral Code Verification for Student Signup Banner
 */
router.get("/verify-referral/:code", async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const code = req.params.code as string;

    const institution = await prisma.institution.findFirst({
      where: {
        referralCode: { equals: code, mode: "insensitive" },
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        logoUrl: true,
        referralCode: true,
      },
    });

    if (!institution) {
      throw ApiError.notFound("Invalid or inactive institution referral code.");
    }

    res.json(
      ApiResponse.success({
        valid: true,
        institution,
      })
    );
  } catch (error) {
    next(error);
  }
});

export default router;
