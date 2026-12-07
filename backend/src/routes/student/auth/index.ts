import { Router } from "express";
import { Request, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import prisma from "../../../lib/prisma.js";
import {
  generateAccessToken,
  verifyAccessToken,
  verifyAccessTokenAllowExpired,
} from "../../../lib/jwt.js";
import {
  createAuditLog,
  getRequestMeta,
} from "../../../middleware/auditLog.js";
import { ApiError } from "../../../utils/ApiError.js";
import ApiResponse from "../../../utils/ApiResponse.js";
import catchAsync from "../../../utils/catchAsync.js";
import { validate } from "../../../middleware/validate.js";
import { authenticate } from "../../../middleware/auth.js";
import { env } from "../../../lib/env.js";
import {
  loginSchema,
  studentRegisterSchema,
  changePasswordSchema,
  resetPasswordSchema,
  sendOtpSchema,
  verifyOtpSchema,
} from "../../../schemas/admin/auth/index.js";
import {
  sendOtpEmail,
  sendPasswordResetOtpEmail,
} from "../../../utils/mailer.js";
import { getSettingBoolean } from "../../../lib/settings.js";
import logger from "../../../utils/logger.js";

const router = Router();

// --- Resend OTP ---
router.post(
  "/resend-otp",
  validate(sendOtpSchema),
  catchAsync(async (req: Request, res: Response) => {
    const { email } = req.body;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw ApiError.notFound("User not found.");
    if (user.isEmailVerified)
      throw ApiError.badRequest("Email already verified.");

    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await prisma.user.update({
      where: { id: user.id },
      data: { otp, otpExpiresAt },
    });

    // Send email
    try {
      const emailSent = await sendOtpEmail(email, otp, user.name);
      if (!emailSent) {
        logger.warn(
          `[OTP DELIVERY]: Email is disabled or SMTP not configured. Generated OTP for ${email} is: ${otp}`,
        );
      } else {
        logger.info(`OTP email sent to ${email} for resend request.`);
      }
    } catch (err: any) {
      logger.error(
        `Failed to send OTP email on resend for ${email}: ${err.message}. Generated OTP: ${otp}`,
      );
    }

    res.json(
      ApiResponse.success(
        null,
        "OTP sent successfully to your email.",
      ),
    );
  }),
);

// --- Verify OTP ---
router.post(
  "/verify-otp",
  validate(verifyOtpSchema),
  catchAsync(async (req: Request, res: Response) => {
    const { email, otp } = req.body;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw ApiError.notFound("User not found.");

    if (user.isEmailVerified)
      throw ApiError.badRequest("Email already verified.");

    if (
      user.otp !== otp ||
      !user.otpExpiresAt ||
      new Date() > user.otpExpiresAt
    ) {
      throw ApiError.badRequest("Invalid or expired OTP.");
    }

    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: {
        isEmailVerified: true,
        otp: null,
        otpExpiresAt: null,
      },
      include: { role: { select: { name: true } } },
    });

    const accessToken = generateAccessToken(
      {
        id: updatedUser.id,
        email: updatedUser.email,
        role: updatedUser.role.name,
        name: updatedUser.name,
      },
      "24h",
    );

    res.json(
      ApiResponse.success(
        {
          user: {
            id: updatedUser.id,
            name: updatedUser.name,
            email: updatedUser.email,
            role: updatedUser.role.name,
            avatar: updatedUser.avatar,
          },
          accessToken,
        },
        "Email verified successfully. You are now logged in.",
      ),
    );
  }),
);

// --- Forgot Password ---
router.post(
  "/forgot-password",
  validate(sendOtpSchema),
  catchAsync(async (req: Request, res: Response) => {
    const { email } = req.body;

    const user = await prisma.user.findUnique({
      where: { email },
      include: { role: { select: { name: true } } },
    });

    if (!user) throw ApiError.notFound("Student not found.");
    if (user.role.name !== "STUDENT") {
      throw ApiError.forbidden("Password reset is available for students only.");
    }
    if (!user.isActive || user.isDeleted) {
      throw ApiError.forbidden("Account is deactivated.");
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await prisma.user.update({
      where: { id: user.id },
      data: { otp, otpExpiresAt },
    });

    try {
      const emailSent = await sendPasswordResetOtpEmail(email, otp, user.name);
      if (!emailSent) {
        logger.warn(
          `[PASSWORD RESET OTP]: Email is disabled or SMTP not configured. Generated OTP for ${email} is: ${otp}`,
        );
      }
    } catch (err: any) {
      logger.error(
        `Failed to send password reset OTP for ${email}: ${err.message}. Generated OTP: ${otp}`,
      );
    }

    res.json(
      ApiResponse.success(
        null,
        "Password reset OTP sent successfully to your email.",
      ),
    );
  }),
);

// --- Reset Password ---
router.post(
  "/reset-password",
  validate(resetPasswordSchema),
  catchAsync(async (req: Request, res: Response) => {
    const { email, otp, newPassword } = req.body;

    const user = await prisma.user.findUnique({
      where: { email },
      include: { role: { select: { name: true } } },
    });

    if (!user) throw ApiError.notFound("Student not found.");
    if (user.role.name !== "STUDENT") {
      throw ApiError.forbidden("Password reset is available for students only.");
    }
    if (!user.isActive || user.isDeleted) {
      throw ApiError.forbidden("Account is deactivated.");
    }
    if (
      user.otp !== otp ||
      !user.otpExpiresAt ||
      new Date() > user.otpExpiresAt
    ) {
      throw ApiError.badRequest("Invalid or expired OTP.");
    }

    const isSamePassword = await bcrypt.compare(newPassword, user.password);
    if (isSamePassword) {
      throw ApiError.badRequest(
        "New password must be different from current password.",
      );
    }

    const hashedPassword = await bcrypt.hash(
      newPassword,
      env.BCRYPT_SALT_ROUNDS,
    );

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        otp: null,
        otpExpiresAt: null,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });

    await createAuditLog({
      userId: user.id,
      action: "PASSWORD_RESET",
      module: "auth",
      description: `Password reset for student ${user.email}`,
      ...getRequestMeta(req),
    });

    res.json(ApiResponse.success(null, "Password reset successfully."));
  }),
);

// --- Student Login ---
router.post(
  "/login",
  validate(loginSchema),
  catchAsync(async (req: Request, res: Response) => {
    const { email, password } = req.body;
    const meta = getRequestMeta(req);

    const user = await prisma.user.findUnique({
      where: { email },
      include: { role: { select: { name: true } } },
    });

    if (!user) throw ApiError.unauthorized("Invalid email or password.");

    // Only students can login here
    if (user.role.name !== "STUDENT") {
      throw ApiError.forbidden("Admins must use the admin login portal.");
    }

    if (!user.isActive || user.isDeleted) {
      throw ApiError.forbidden("Account is deactivated.");
    }

    const emailEnabled = await getSettingBoolean("email_enabled");
    if (emailEnabled && !user.isEmailVerified) {
      throw ApiError.forbidden("Please verify your email before logging in.");
    }

    // Check account lock
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw ApiError.forbidden(
        `Account locked until ${user.lockedUntil.toLocaleTimeString()}. Please try again later.`,
      );
    }

    // Verify password
    const isValid = await bcrypt.compare(password, user.password);

    if (!isValid) {
      // Brute-force protection: increment failed count, lock after 5 attempts
      const maxAttempts = 5;
      const lockoutMins = 30;
      const newCount = user.failedLoginCount + 1;
      const shouldLock = newCount >= maxAttempts;
      const lockUntil = shouldLock
        ? new Date(Date.now() + lockoutMins * 60 * 1000)
        : null;

      await prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: newCount, lockedUntil: lockUntil },
      });

      throw ApiError.unauthorized("Invalid email or password.");
    }

    // Success — reset failed count
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        lastLoginIp: meta.ipAddress || undefined,
      },
    });

    const accessToken = generateAccessToken(
      { id: user.id, email: user.email, role: user.role.name, name: user.name },
      "7d",
    );

    await createAuditLog({
      userId: user.id,
      action: "LOGIN",
      module: "auth",
      description: `Student ${user.email} logged in`,
      ...meta,
    });

    res.json(
      ApiResponse.success(
        {
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role.name,
            avatar: user.avatar,
          },
          accessToken,
        },
        "Login successful",
      ),
    );
  }),
);

// --- Student Register ---
router.post(
  "/register",
  validate(studentRegisterSchema),
  catchAsync(async (req: Request, res: Response) => {
    const {
      name,
      email,
      password,
      phone,
      dateOfBirth,
      gender,
      fatherName,
      motherName,
      address,
      city,
      state,
      country,
      schoolInstitute,
      teacherReferrer,
      institutionId,
    } = req.body;
    const meta = getRequestMeta(req);

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) throw ApiError.conflict("Email is already registered.");

    let studentRole = await prisma.role.findUnique({
      where: { name: "STUDENT" },
    });

    const hashedPassword = await bcrypt.hash(password, env.BCRYPT_SALT_ROUNDS);
    if (!studentRole) throw new Error("STUDENT role not found");

    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 mins expiry

    let matchedInstitutionId: string | null = null;
    let matchedInstitutionName: string | null = null;
    let matchedReferralCode: string | null = null;
    const lookupRef = (teacherReferrer || institutionId || "").trim();
    if (lookupRef) {
      const inst = await prisma.institution.findFirst({
        where: {
          OR: [
            { referralCode: { equals: lookupRef, mode: "insensitive" } },
            { id: lookupRef },
          ],
          isActive: true,
        },
      });
      if (inst) {
        matchedInstitutionId = inst.id;
        matchedInstitutionName = inst.name;
        matchedReferralCode = inst.referralCode;
      }
    }

    const emailEnabled = await getSettingBoolean("email_enabled");
    const user = await prisma.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
        phone,
        roleId: studentRole.id,
        dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
        gender,
        fatherName,
        motherName,
        address,
        city,
        state,
        country,

        schoolInstitute: schoolInstitute || matchedInstitutionName || null,
        teacherReferrer: teacherReferrer || matchedReferralCode || null,
        institutionId: matchedInstitutionId,
        isActive: true,
        isEmailVerified: !emailEnabled,
        otp,
        otpExpiresAt,
      },
    });

    // Atomically increment institution quota seat count if matched
    if (matchedInstitutionId) {
      try {
        await prisma.institutionSubscription.updateMany({
          where: { institutionId: matchedInstitutionId, status: "ACTIVE" },
          data: { usedSeats: { increment: 1 } },
        });
      } catch (quotaErr) {
        logger.error(`Failed to increment quota for institution ${matchedInstitutionId}:`, quotaErr);
      }
    }

    // Send email
    try {
      const emailSent = await sendOtpEmail(email, otp, user.name);
      if (!emailSent) {
        logger.warn(
          `Registration successful for ${email}, but OTP email failed to send (check if Email Enabled is set to true).`,
        );
      } else {
        logger.info(`OTP email sent to ${email} for registration.`);
      }
    } catch (err: any) {
      logger.error(
        `Failed to send OTP email on register for ${email}:`,
        err.message,
      );
    }

    await createAuditLog({
      userId: user.id,
      action: "REGISTER",
      module: "auth",
      description: `Student ${user.email} registered`,
      ...meta,
    });

    const accessToken = generateAccessToken(
      {
        id: user.id,
        email: user.email,
        role: "STUDENT",
        name: user.name,
      },
      "7d",
    );

    res.status(201).json(
      ApiResponse.success(
        {
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            role: "STUDENT",
          },
          accessToken,
        },
        "Registration successful. Please check your email for the OTP to verify your account.",
      ),
    );
  }),
);

// --- Change Password ---
router.post(
  "/change-password",
  authenticate,
  validate(changePasswordSchema),
  catchAsync(async (req: Request, res: Response) => {
    const { currentPassword, newPassword } = req.body;
    const userId = req.user!.id;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw ApiError.notFound("User not found");

    const isValid = await bcrypt.compare(currentPassword, user.password);
    if (!isValid) throw ApiError.unauthorized("Current password is incorrect");

    const hashedPassword = await bcrypt.hash(
      newPassword,
      env.BCRYPT_SALT_ROUNDS,
    );
    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    res.json(ApiResponse.success(null, "Password changed successfully"));
  }),
);

// --- Get Me ---
router.get(
  "/me",
  authenticate,
  catchAsync(async (req: Request, res: Response) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: { select: { name: true } },
        isActive: true,
        avatar: true,
        dateOfBirth: true,
        gender: true,
        fatherName: true,
        motherName: true,
        address: true,
        city: true,
        state: true,
        country: true,

        schoolInstitute: true,
        teacherReferrer: true,
        lastLoginAt: true,
      },
    });

    if (!user) throw ApiError.notFound("User not found");
    res.json(ApiResponse.success(user));
  }),
);

// --- Student Token Refresh / Session Renewal ---
router.post(
  "/refresh",
  catchAsync(async (req: Request, res: Response) => {
    let token = "";
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.split(" ")[1];
    } else if (typeof req.body?.token === "string" && req.body.token.trim()) {
      token = req.body.token.trim();
    }

    if (!token) throw ApiError.unauthorized("No token provided");

    let userId: string | null = null;

    try {
      const decoded = verifyAccessToken(token);
      userId = decoded.id;
    } catch (err: any) {
      // If token expired, cryptographically verify signature before checking 14-day grace window
      if (err?.name === "TokenExpiredError") {
        try {
          const decodedVerified = verifyAccessTokenAllowExpired(token);
          if (decodedVerified?.id && decodedVerified?.exp) {
            const expiredSecondsAgo = Date.now() / 1000 - decodedVerified.exp;
            if (expiredSecondsAgo >= 0 && expiredSecondsAgo < 14 * 24 * 3600) {
              userId = decodedVerified.id;
            }
          }
        } catch {
          userId = null;
        }
      }
    }

    if (!userId) {
      throw ApiError.unauthorized("Session expired. Please log in again.");
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: { select: { name: true } } },
    });

    if (!user || !user.isActive || user.isDeleted) {
      throw ApiError.unauthorized("User account deactivated or not found.");
    }

    const newAccessToken = generateAccessToken(
      { id: user.id, email: user.email, role: user.role.name, name: user.name },
      "7d"
    );

    res.json(
      ApiResponse.success(
        {
          accessToken: newAccessToken,
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role.name,
            avatar: user.avatar,
          },
        },
        "Token renewed successfully"
      )
    );
  })
);

// --- Update Profile ---
router.patch(
  "/me",
  authenticate,
  catchAsync(async (req: Request, res: Response) => {
    const {
      name,
      phone,
      dateOfBirth,
      gender,
      fatherName,
      motherName,

      address,
      city,
      state,
      country,

      schoolInstitute,
      teacherReferrer,
    } = req.body;

    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: {
        ...(name !== undefined && { name }),
        ...(phone !== undefined && { phone }),
        ...(dateOfBirth !== undefined && {
          dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
        }),
        ...(gender !== undefined && { gender }),
        ...(fatherName !== undefined && {
          fatherName,
        }),

        ...(motherName !== undefined && {
          motherName,
        }),

        ...(address !== undefined && { address }),
        ...(city !== undefined && { city }),
        ...(state !== undefined && { state }),
        ...(country !== undefined && {
          country,
        }),

        ...(schoolInstitute !== undefined && {
          schoolInstitute,
        }),

        ...(teacherReferrer !== undefined && {
          teacherReferrer,
        }),
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        avatar: true,
        dateOfBirth: true,
        gender: true,
        fatherName: true,
        motherName: true,
        address: true,
        city: true,
        state: true,

        country: true,

        schoolInstitute: true,
        teacherReferrer: true,
      },
    });

    res.json(ApiResponse.success(updated, "Profile updated successfully"));
  }),
);

// --- Logout ---
router.post(
  "/logout",
  authenticate,
  catchAsync(async (req: Request, res: Response) => {
    await createAuditLog({
      userId: req.user!.id,
      action: "LOGOUT",
      module: "auth",
      description: `${req.user!.name} logged out`,
      ...getRequestMeta(req),
    });
    res.json(ApiResponse.success(null, "Logged out successfully"));
  }),
);

export default router;
