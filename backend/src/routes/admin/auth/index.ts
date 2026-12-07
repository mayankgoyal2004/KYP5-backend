import { Router } from "express";
import { login } from "./login.js";
import { logout } from "./logout.js";
import { changePassword } from "./changePassword.js";
import { forgotPassword, resetPassword } from "./forgotPassword.js";
import { getMe, getMyPermissions, updateMe } from "./me.js";
import { authenticate } from "../../../middleware/auth.js";
import { validate } from "../../../middleware/validate.js";
import {
  changePasswordSchema,
  loginSchema,
  sendOtpSchema,
  resetPasswordSchema,
} from "../../../schemas/admin/auth/index.js";

const router = Router();

// ─── Public routes (no auth needed) ─────────────────────
router.post("/login", validate(loginSchema), login);
router.post("/forgot-password", validate(sendOtpSchema), forgotPassword);
router.post("/reset-password", validate(resetPasswordSchema), resetPassword);

// ─── Protected routes ───────────────────────────────────
router.post("/logout", authenticate, logout);
router.post(
  "/change-password",
  authenticate,
  validate(changePasswordSchema),
  changePassword,
);
router.get("/me", authenticate, getMe);
router.patch("/me", authenticate, updateMe);
router.get("/me/permissions", authenticate, getMyPermissions);

export default router;
