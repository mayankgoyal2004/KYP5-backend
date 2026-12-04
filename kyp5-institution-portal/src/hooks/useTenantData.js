import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "../lib/api";

// 1. Dashboard Aggregate Query
export function useTenantDashboardQuery() {
  return useQuery({
    queryKey: ["tenant-dashboard"],
    queryFn: async () => {
      const res = await api.get("/institution/dashboard");
      return res.data?.data;
    },
  });
}

// 2. Student Roster Query
export function useTenantStudentsQuery(search = "") {
  return useQuery({
    queryKey: ["tenant-students", search],
    queryFn: async () => {
      const res = await api.get("/institution/students", { params: { search } });
      return res.data?.data || [];
    },
  });
}

// 3. Single Student Detailed Report Query
export function useTenantStudentReportQuery(studentId) {
  return useQuery({
    queryKey: ["tenant-student-report", studentId],
    queryFn: async () => {
      if (!studentId) return null;
      const res = await api.get(`/institution/students/${studentId}/report`);
      return res.data?.data;
    },
    enabled: !!studentId,
  });
}

// 4. Counseling Logs Query
export function useTenantCounselingQuery() {
  return useQuery({
    queryKey: ["tenant-counseling"],
    queryFn: async () => {
      const res = await api.get("/institution/counseling");
      return res.data?.data || [];
    },
  });
}

// 5. SaaS Subscription Tiers Query
export function useTenantSaaSPlansQuery() {
  return useQuery({
    queryKey: ["public-saas-plans"],
    queryFn: async () => {
      const res = await api.get("/public/pricing-plans/saas");
      return res.data?.data || [];
    },
  });
}

// 6. Create Counseling Log Mutation
export function useCreateCounselingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data) => {
      const res = await api.post("/institution/counseling", data);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-counseling"] });
      qc.invalidateQueries({ queryKey: ["tenant-students"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 7. Bulk Import Students Mutation
export function useImportStudentsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (rows) => {
      const res = await api.post("/institution/students/import", { rows });
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-students"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 8. Create Single Student Mutation
export function useCreateStudentMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data) => {
      const res = await api.post("/institution/students", data);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-students"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 9. Update Student Mutation
export function useUpdateStudentMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ studentId, data }) => {
      const res = await api.put(`/institution/students/${studentId}`, data);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-students"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 10. Delete Student Mutation
export function useDeleteStudentMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (studentId) => {
      const res = await api.delete(`/institution/students/${studentId}`);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-students"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 11. Toggle Student Status Mutation
export function useToggleStudentStatusMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (studentId) => {
      const res = await api.patch(`/institution/students/${studentId}/status`);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-students"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 12. Tenant Profile Query (Institution details, branding logo, school admin details)
export function useTenantProfileQuery() {
  return useQuery({
    queryKey: ["tenant-profile"],
    queryFn: async () => {
      const res = await api.get("/institution/profile");
      return res.data?.data;
    },
  });
}

// 13. Update Tenant Profile Mutation
export function useUpdateTenantProfileMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data) => {
      const res = await api.put("/institution/profile", data);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-profile"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 14. Upload Tenant Branding Logo Mutation
export function useUploadTenantLogoMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file) => {
      const fd = new FormData();
      fd.append("logoFile", file);
      const res = await api.post("/institution/profile/logo", fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-profile"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 15. Tenant Billing Status Query
export function useTenantBillingStatusQuery() {
  return useQuery({
    queryKey: ["tenant-billing-status"],
    queryFn: async () => {
      const res = await api.get("/institution/billing/status");
      return res.data?.data;
    },
  });
}

// 16. Tenant Billing & Payment History Query
export function useTenantBillingHistoryQuery() {
  return useQuery({
    queryKey: ["tenant-billing-history"],
    queryFn: async () => {
      const res = await api.get("/institution/billing/history");
      return res.data?.data;
    },
  });
}

// 16b. Tenant Single Invoice Details Query
export function useTenantInvoiceDetailsQuery(invoiceId) {
  return useQuery({
    queryKey: ["tenant-invoice-details", invoiceId],
    queryFn: async () => {
      if (!invoiceId) return null;
      const res = await api.get(`/institution/billing/invoices/${invoiceId}`);
      return res.data?.data;
    },
    enabled: !!invoiceId,
  });
}

// 17. Create Razorpay Checkout Order Mutation
export function useCreateCheckoutMutation() {
  return useMutation({
    mutationFn: async ({ planCode, billingCycle }) => {
      const res = await api.post("/institution/billing/checkout", {
        planCode,
        billingCycle,
      });
      return res.data?.data;
    },
  });
}

// 18. Verify Razorpay Payment Mutation
export function useVerifyPaymentMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const res = await api.post("/institution/billing/verify", payload);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-billing-status"] });
      qc.invalidateQueries({ queryKey: ["tenant-billing-history"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
      qc.invalidateQueries({ queryKey: ["tenant-profile"] });
    },
  });
}

// 19. Staff & Counselor List Query
export function useTenantStaffQuery(params = {}) {
  return useQuery({
    queryKey: ["tenant-staff", params],
    queryFn: async () => {
      const res = await api.get("/institution/staff", { params });
      return res.data?.data || [];
    },
  });
}

// 20. Create Staff Member Mutation
export function useCreateStaffMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data) => {
      const res = await api.post("/institution/staff", data);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-staff"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 21. Update Staff Member Mutation
export function useUpdateStaffMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ memberId, data }) => {
      const res = await api.put(`/institution/staff/${memberId}`, data);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-staff"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 22. Delete Staff Member Mutation
export function useDeleteStaffMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (memberId) => {
      const res = await api.delete(`/institution/staff/${memberId}`);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-staff"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 23. Toggle Staff Member Status Mutation
export function useToggleStaffStatusMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (memberId) => {
      const res = await api.patch(`/institution/staff/${memberId}/status`);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-staff"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 24. Custom Institution Tests Query
export function useTenantTestsQuery(search = "") {
  return useQuery({
    queryKey: ["tenant-tests", search],
    queryFn: async () => {
      const res = await api.get("/institution/tests", { params: { search } });
      const payload = res.data?.data;
      if (Array.isArray(payload)) return payload;
      if (Array.isArray(payload?.data)) return payload.data;
      if (Array.isArray(payload?.items)) return payload.items;
      return [];
    },
  });
}

// 25. Single Test Query
export function useTenantTestDetailQuery(testId) {
  return useQuery({
    queryKey: ["tenant-test", testId],
    queryFn: async () => {
      if (!testId) return null;
      const res = await api.get(`/institution/tests/${testId}`);
      return res.data?.data;
    },
    enabled: !!testId,
  });
}

// 26. Create Custom Test Mutation
export function useCreateTenantTestMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data) => {
      const res = await api.post("/institution/tests", data);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-tests"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 27. Update Test Mutation
export function useUpdateTenantTestMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ testId, data }) => {
      const res = await api.put(`/institution/tests/${testId}`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: ["tenant-tests"] });
      qc.invalidateQueries({ queryKey: ["tenant-test", variables.testId] });
    },
  });
}

// 28. Delete Test Mutation
export function useDeleteTenantTestMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (testId) => {
      const res = await api.delete(`/institution/tests/${testId}`);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-tests"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
    },
  });
}

// 29. Regenerate Share Link Mutation
export function useRegenerateTenantTestLinkMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const testId = typeof payload === "string" ? payload : payload.testId;
      const body = typeof payload === "object" ? payload : {};
      const res = await api.post(`/institution/tests/${testId}/regenerate-link`, body);
      return res.data;
    },
    onSuccess: (_, payload) => {
      const testId = typeof payload === "string" ? payload : payload?.testId;
      qc.invalidateQueries({ queryKey: ["tenant-tests"] });
      if (testId) qc.invalidateQueries({ queryKey: ["tenant-test", testId] });
    },
  });
}

// 29a. Update Per-Institution Invite Passcode Mutation
export function useUpdateTenantTestPasscodeMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ testId, passcode }) => {
      const res = await api.patch(`/institution/tests/${testId}/invite-passcode`, { passcode });
      return res.data;
    },
    onSuccess: (_, { testId }) => {
      qc.invalidateQueries({ queryKey: ["tenant-tests"] });
      if (testId) qc.invalidateQueries({ queryKey: ["tenant-test", testId] });
    },
  });
}

// 29b. Fetch Full Attempt Evaluation Details (Answer Sheet & Performance Stats)
export function useTenantAttemptDetailQuery(attemptId) {
  return useQuery({
    queryKey: ["tenant-attempt-detail", attemptId],
    queryFn: async () => {
      const res = await api.get(`/institution/attempts/${attemptId}`);
      return res.data;
    },
    enabled: Boolean(attemptId),
  });
}

// 29c. Institution Report Templates (Custom + Global)
export function useTenantReportTemplatesQuery() {
  return useQuery({
    queryKey: ["tenant-report-templates"],
    queryFn: async () => {
      const res = await api.get("/institution/report-templates");
      return res.data?.data || [];
    },
  });
}

export function useCreateTenantReportTemplateMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload) => {
      const res = await api.post("/institution/report-templates", payload);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-report-templates"] });
    },
  });
}

export function useUpdateTenantReportTemplateMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...payload }) => {
      const res = await api.put(`/institution/report-templates/${id}`, payload);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-report-templates"] });
    },
  });
}

export function useDeleteTenantReportTemplateMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (templateId) => {
      const res = await api.delete(`/institution/report-templates/${templateId}`);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-report-templates"] });
      qc.invalidateQueries({ queryKey: ["tenant-tests"] });
    },
  });
}

// 29b. Dynamic Student Quota Top-Up Packs Query
export function useQuotaTopUpPacksQuery() {
  return useQuery({
    queryKey: ["quota-topup-packs"],
    queryFn: async () => {
      const res = await api.get("/institution/billing/quota-topup/packs");
      return res.data?.data || [];
    },
  });
}

// 30. Quota Top-Up Checkout Mutation
export function useQuotaTopUpCheckoutMutation() {
  return useMutation({
    mutationFn: async ({ packId, seats }) => {
      const res = await api.post("/institution/billing/quota-topup/checkout", {
        packId,
        seats,
      });
      return res.data;
    },
  });
}

// 31. Verify Quota Top-Up Mutation
export function useVerifyQuotaTopUpMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data) => {
      const res = await api.post("/institution/billing/quota-topup/verify", data);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-billing-status"] });
      qc.invalidateQueries({ queryKey: ["tenant-dashboard"] });
      qc.invalidateQueries({ queryKey: ["tenant-billing-history"] });
    },
  });
}

// 32. Question Listing for Tenant Test
export function useTenantTestQuestionsQuery(testId) {
  return useQuery({
    queryKey: ["tenant-test-questions", testId],
    queryFn: async () => {
      if (!testId) return [];
      const res = await api.get(`/institution/tests/${testId}/questions`);
      const payload = res.data?.data !== undefined ? res.data.data : res.data;
      return Array.isArray(payload) ? payload : [];
    },
    enabled: !!testId,
  });
}

// 33. Create Single Question Mutation
export function useCreateTenantQuestionMutation(testId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data) => {
      const res = await api.post(`/institution/tests/${testId}/questions`, data);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-test-questions", testId] });
      qc.invalidateQueries({ queryKey: ["tenant-tests"] });
      qc.invalidateQueries({ queryKey: ["tenant-test", testId] });
    },
  });
}

// 34. Update Question Mutation
export function useUpdateTenantQuestionMutation(testId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ questionId, data }) => {
      const res = await api.put(`/institution/tests/${testId}/questions/${questionId}`, data);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-test-questions", testId] });
      qc.invalidateQueries({ queryKey: ["tenant-tests"] });
      qc.invalidateQueries({ queryKey: ["tenant-test", testId] });
    },
  });
}

// 35. Delete Question Mutation
export function useDeleteTenantQuestionMutation(testId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (questionId) => {
      const res = await api.delete(`/institution/tests/${testId}/questions/${questionId}`);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-test-questions", testId] });
      qc.invalidateQueries({ queryKey: ["tenant-tests"] });
      qc.invalidateQueries({ queryKey: ["tenant-test", testId] });
    },
  });
}

// 36. Bulk Upload Questions Mutation
export function useBulkUploadTenantQuestionsMutation(testId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (rows) => {
      const res = await api.post(`/institution/tests/${testId}/questions/bulk-upload`, { rows });
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-test-questions", testId] });
      qc.invalidateQueries({ queryKey: ["tenant-tests"] });
      qc.invalidateQueries({ queryKey: ["tenant-test", testId] });
    },
  });
}

// 37. Assessment Groups Query for Scoring Alignment
export function useTenantAssessmentGroupsQuery() {
  return useQuery({
    queryKey: ["tenant-assessment-groups"],
    queryFn: async () => {
      const res = await api.get("/institution/tests/assessment-groups");
      return res.data?.data || [];
    },
  });
}

// 38. Single Question Detail Query
export function useTenantTestQuestionDetailQuery(testId, questionId) {
  return useQuery({
    queryKey: ["tenant-test-question", testId, questionId],
    queryFn: async () => {
      const res = await api.get(`/institution/tests/${testId}/questions/${questionId}`);
      return res.data?.data;
    },
    enabled: !!testId && !!questionId,
  });
}




