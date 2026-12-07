import { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import prisma from "../../../lib/prisma.js";
import { env } from "../../../lib/env.js";
import { validatePasswordComplexity } from "../../../lib/authUtils.js";
import { createAuditLog, getRequestMeta } from "../../../middleware/auditLog.js";
import { sendPasswordResetOtpEmail } from "../../../utils/mailer.js";
import { ApiError } from "../../../utils/ApiError.js";
import ApiResponse from "../../../utils/ApiResponse.js";
import logger from "../../../utils/logger.js";

const GENERIC_FORGOT_MSG =
  "If an admin account exists with this email, a password reset OTP has been sent.";

/**
 * POST /api/admin/auth/forgot-password
 */
export async function forgotPassword(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const cleanEmail = String(req.body.email || "").trim().toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
      include: { role: { select: { name: true } } },
    });

    // Never reveal whether an admin email exists or is eligible
    if (
      !user ||
      user.role.name === "STUDENT" ||
      !user.isActive ||
      user.isDeleted
    ) {
      res.json(ApiResponse.success(null, GENERIC_FORGOT_MSG));
      return;
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await prisma.user.update({
      where: { id: user.id },
      data: { otp, otpExpiresAt },
    });

    try {
      const emailSent = await sendPasswordResetOtpEmail(
        user.email,
        otp,
        user.name,
      );
      if (!emailSent) {
        logger.warn(
          `[ADMIN PASSWORD RESET OTP]: SMTP disabled/unconfigured. OTP for ${user.email}: ${otp}`,
        );
      }
    } catch (err: any) {
      logger.error(
        `Failed to send admin password reset OTP for ${user.email}: ${err.message}`,
      );
    }

    await createAuditLog({
      userId: user.id,
      action: "PASSWORD_RESET_REQUEST",
      module: "auth",
      description: `Password reset OTP requested for ${user.email}`,
      ...getRequestMeta(req),
    });

    res.json(ApiResponse.success(null, GENERIC_FORGOT_MSG));
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/admin/auth/reset-password
 */
export async function resetPassword(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const cleanEmail = String(req.body.email || "").trim().toLowerCase();
    const cleanOtp = String(req.body.otp || "").trim();
    const newPassword = String(req.body.newPassword || "");

    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
      include: { role: { select: { name: true } } },
    });

    if (
      !user ||
      user.role.name === "STUDENT" ||
      !user.isActive ||
      user.isDeleted ||
      user.otp !== cleanOtp ||
      !user.otpExpiresAt ||
      new Date() > user.otpExpiresAt
    ) {
      throw ApiError.badRequest("Invalid or expired OTP.");
    }

    validatePasswordComplexity(newPassword);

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
      description: `Password reset completed via OTP for ${user.email}`,
      ...getRequestMeta(req),
    });

    res.json(
      ApiResponse.success(
        null,
        "Password reset successfully. You can now sign in.",
      ),
    );
  } catch (error) {
    next(error);
  }
}
