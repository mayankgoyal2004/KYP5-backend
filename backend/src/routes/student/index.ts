import { Router } from "express";
import authRoutes from "./auth/index.js";
import dashboardRoutes from "./dashboard/index.js";
import testsRoutes from "./tests/index.js";
import attemptsRoutes from "./attempts/index.js";
import resultsRoutes from "./results/index.js";
import reportsRoutes from "./reports/index.js";
import packagesRoutes from "./packages/index.js";
import { startInviteExamAttempt } from "../../controllers/examInvite.controller.js";
import { authenticate, requireActiveUser, studentOnly } from "../../middleware/auth.js";

const router = Router();

// Public / Auth routes (login, register)
router.use("/auth", authRoutes);

// Protected routes — auth + active check + student role guard
router.use(authenticate, requireActiveUser, studentOnly);
router.post("/exam/invite/:accessCode/start", startInviteExamAttempt);
router.use("/dashboard", dashboardRoutes);
router.use("/tests", testsRoutes);
router.use("/attempts", attemptsRoutes);
router.use("/results", resultsRoutes);
router.use("/reports", reportsRoutes);
router.use("/packages", packagesRoutes);

export default router;
