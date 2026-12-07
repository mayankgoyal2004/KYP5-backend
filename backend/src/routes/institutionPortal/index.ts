import { Router } from "express";
import { authenticate } from "../../middleware/auth.js";
import { resolveTenantContext, requireTenantRole } from "../../middleware/tenantContext.js";
import { requireEntitlement } from "../../middleware/entitlement.js";
import {
  getTenantDashboard,
  getTenantStudents,
  createTenantStudent,
  updateTenantStudent,
  deleteTenantStudent,
  toggleTenantStudentStatus,
  getTenantStudentReport,
  importTenantStudents,
  getTenantCounselingLogs,
  createTenantCounselingLog,
  getTenantProfile,
  updateTenantProfile,
  uploadTenantLogo,
  getTenantStaff,
  createTenantStaff,
  updateTenantStaff,
  deleteTenantStaff,
  toggleTenantStaffStatus,
  getTenantAttemptDetail,
} from "../../controllers/institutionPortal.controller.js";
import {
  createInstitutionCheckout,
  verifyInstitutionPayment,
  getInstitutionBillingStatus,
  getInstitutionBillingHistory,
  getInstitutionInvoiceById,
  getInstitutionInvoicePrintHtml,
  getQuotaTopUpPacks,
  createQuotaTopUpCheckout,
  verifyQuotaTopUpPayment,
} from "../../controllers/billing.controller.js";
import {
  getTenantTests,
  createTenantTest,
  getTenantTestById,
  updateTenantTest,
  deleteTenantTest,
  regenerateTenantTestLink,
  updateTenantTestInvitePasscode,
  getTenantTestQuestions,
  getTenantTestQuestionById,
  createTenantTestQuestion,
  updateTenantTestQuestion,
  deleteTenantTestQuestion,
  bulkUploadTenantTestQuestions,
  getTenantAssessmentGroups,
  getTenantReportTemplates,
  createTenantReportTemplate,
  updateTenantReportTemplate,
  deleteTenantReportTemplate,
} from "../../controllers/institutionTests.controller.js";
import {
  getInstitutionTicket,
  sendInstitutionMessage,
  resolveInstitutionTicket,
} from "../../controllers/support.controller.js";
import { createUploader } from "../../lib/upload.js";
import authRoutes from "./auth.js";

const logoUploader = createUploader("institutions");
const attachmentUploader = createUploader("attachments");
const router = Router();

// Public auth routes for institution portal (login, logout, session me, change password)
router.use("/auth", authRoutes);

// Protect all tenant endpoints with authentication & tenant context resolution
router.use(authenticate, resolveTenantContext);

// 1. Dashboard
router.get("/dashboard", getTenantDashboard);

// 2. Student Roster, Single Student CRUD, Student Report & Bulk Import
router.get("/students", getTenantStudents);
router.post("/students", createTenantStudent);
router.put("/students/:studentId", updateTenantStudent);
router.delete("/students/:studentId", deleteTenantStudent);
router.patch("/students/:studentId/status", toggleTenantStudentStatus);
router.get("/students/:studentId/report", getTenantStudentReport);
router.post("/students/import", importTenantStudents);
router.get("/attempts/:attemptId", getTenantAttemptDetail);

// 3. Staff & Counselor Management
router.get("/staff", getTenantStaff);
router.post("/staff", requireTenantRole("INSTITUTION_OWNER", "INSTITUTION_ADMIN"), createTenantStaff);
router.put("/staff/:memberId", requireTenantRole("INSTITUTION_OWNER", "INSTITUTION_ADMIN"), updateTenantStaff);
router.delete("/staff/:memberId", requireTenantRole("INSTITUTION_OWNER", "INSTITUTION_ADMIN"), deleteTenantStaff);
router.patch("/staff/:memberId/status", requireTenantRole("INSTITUTION_OWNER", "INSTITUTION_ADMIN"), toggleTenantStaffStatus);

// 4. Student Counseling & Stream Recommendations (Guarded by Entitlement)
router.get("/counseling", requireEntitlement("COUNSELING"), getTenantCounselingLogs);
router.post("/counseling", requireEntitlement("COUNSELING"), createTenantCounselingLog);

// 5. Subscription & Billing Checkout & History
router.get("/billing/status", getInstitutionBillingStatus);
router.get("/billing/history", getInstitutionBillingHistory);
router.get("/billing/invoices/:id/print", getInstitutionInvoicePrintHtml);
router.get("/billing/invoices/:id", getInstitutionInvoiceById);
router.post("/billing/checkout", createInstitutionCheckout);
router.post("/billing/verify", verifyInstitutionPayment);
router.get("/billing/quota-topup/packs", getQuotaTopUpPacks);
router.post("/billing/quota-topup/checkout", createQuotaTopUpCheckout);
router.post("/billing/quota-topup/verify", verifyQuotaTopUpPayment);

// 6. Custom Institution Tests & Share Links
router.get("/tests/assessment-groups", getTenantAssessmentGroups);
router.get("/report-templates", getTenantReportTemplates);
router.post("/report-templates", createTenantReportTemplate);
router.put("/report-templates/:templateId", updateTenantReportTemplate);
router.delete("/report-templates/:templateId", deleteTenantReportTemplate);
router.get("/tests", getTenantTests);
router.post("/tests", createTenantTest);
router.get("/tests/:testId", getTenantTestById);
router.put("/tests/:testId", updateTenantTest);
router.delete("/tests/:testId", deleteTenantTest);
router.post("/tests/:testId/regenerate-link", regenerateTenantTestLink);
router.patch("/tests/:testId/invite-passcode", updateTenantTestInvitePasscode);

// Question Management for Custom Institution Tests
router.get("/tests/:testId/questions", getTenantTestQuestions);
router.get("/tests/:testId/questions/:questionId", getTenantTestQuestionById);
router.post("/tests/:testId/questions", createTenantTestQuestion);
router.put("/tests/:testId/questions/:questionId", updateTenantTestQuestion);
router.delete("/tests/:testId/questions/:questionId", deleteTenantTestQuestion);
router.post("/tests/:testId/questions/bulk-upload", bulkUploadTenantTestQuestions);

// 7. Institution Profile & Co-Branding Settings
router.get("/profile", getTenantProfile);
router.put("/profile", updateTenantProfile);
router.post("/profile/logo", logoUploader.single("logoFile"), uploadTenantLogo);

// 8. Priority Live Support Desk
router.get("/support/ticket", getInstitutionTicket);
router.post("/support/messages", sendInstitutionMessage);
router.post("/support/resolve", resolveInstitutionTicket);
router.post("/support/upload", attachmentUploader.single("file"), (req, res) => {
  if (!req.file) {
    res.status(400).json({ success: false, message: "No file uploaded" });
    return;
  }
  const fileUrl = `/uploads/attachments/${req.file.filename}`;
  res.json({
    success: true,
    data: {
      url: fileUrl,
      filename: req.file.filename,
      originalName: req.file.originalname,
      size: req.file.size,
      mimetype: req.file.mimetype,
    },
  });
});

export default router;
