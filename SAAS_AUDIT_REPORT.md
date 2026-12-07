# KYP5 Platform — Full-Stack SaaS Audit & Review Report

**Scope:** `backend/src`, `backend/prisma/schema.prisma`, `dashboard/src`, and `kyp5-institution-portal/src`  
**Audit Focus:** Security vulnerabilities, multi-tenant isolation, functional bugs, missing SaaS capabilities, UX/error handling, and production reliability.

---

## 1. Executive Summary

Your platform already has strong B2B SaaS foundations—multi-tenant `Institution` workspaces, `InstitutionSubscription` plans + seat quotas, quota top-ups, live Socket.IO support desk, BullMQ/Puppeteer PDF report generation, and separate Admin + Institution + Student portals.

However, before onboarding paying B2B institutions in production, there are **critical security holes** (payment verification bypasses, unauthenticated JWT refresh/invoice/Socket.IO endpoints, cross-tenant IDORs, missing staff RBAC), **functional UI/data bugs** (permission module-name mismatches, hardcoded dashboard charts, broken top-up Razorpay script loading), and **missing SaaS essentials** (webhooks, subscription expiry enforcement, rate limiting, database-persisted audit logs, and automated tests).

| Area | Current State | Top Priority Risks |
|---|---|---|
| **Backend Security & Payments** | **Critical Gaps** | Payment signature bypasses, hardcoded live Razorpay secrets, unauthenticated JWT refresh, IDORs on invoices/tickets/students |
| **Multi-Tenancy & RBAC** | **Partial** | `COUNSELOR`/`STAFF` can hit admin billing & staff endpoints; no `currentPeriodEnd` expiry enforcement |
| **Admin Dashboard (`dashboard`)** | **Good UI, Broken Wiring** | Hyphen vs. underscore permission mismatches, broken institution filter in `Students.tsx`, disabled Audit Logs UI |
| **Institution Portal (`kyp5-institution-portal`)** | **Feature-Rich, Needs Guardrails** | False-success counseling modal, hardcoded dashboard charts, missing role UI guards, no seat check in `StudentRoster` |
| **Reliability & Ops** | **Needs Hardening** | Multiple `PrismaClient` instances, blocking 25s report poll loop, unapplied rate limiter, 0 automated tests |

---

## 2. P0 — Critical Security Vulnerabilities (Fix Before Production)

### 2.1 Payment Signature Verification Bypass & Mock Fallbacks
- **Free Paid Tests (`backend/src/routes/student/tests/index.ts:626-634`):** In `POST /api/student/tests/:id/verify-payment`, `else if (process.env.NODE_ENV === "development" || !rzpSignature)` marks the payment verified whenever `rzpSignature` is omitted—even in production.
- **Free Quota Top-Ups (`backend/src/controllers/billing.controller.ts:1047-1057`):** `verifyQuotaTopUpPayment` only verifies HMAC `if (signature && paymentId && !orderId.startsWith("order_topup_"))`. Omitting `signature` or `paymentId` bypasses verification in production and increments `seatLimit`.
- **Silent Mock Order Fallbacks (`billing.controller.ts:286-292, 376-378, 793-799, 954-960` & `student/tests/index.ts:554-560`):** Failed `razorpay.orders.create()` calls silently generate `order_dev_*` / `order_topup_*` / `order_test_*` IDs instead of returning an error.
- **Fix:** Strictly require valid HMAC-SHA256 Razorpay signatures in all non-test environments (`NODE_ENV !== "test"`), reject missing signatures with `400/403`, and never fall back to mock orders in production.

### 2.2 Hardcoded Live Razorpay Keys & Secrets in Source Code
- **Backend:** `backend/src/controllers/billing.controller.ts:16-17, 325, 367, 824, 1004, 1046` and `backend/src/routes/student/tests/index.ts:537-538, 623` hardcode live Razorpay key IDs and secrets as fallbacks.
- **Frontend:** `kyp5-institution-portal/src/pages/SubscriptionBilling.jsx:289` hardcodes `"rzp_live_Rc1ddOAyZ8Oj9P"`.
- **Fix:** Remove all hardcoded live keys/secrets immediately, rotate the exposed Razorpay secret, and read strictly from validated `env` variables.

### 2.3 Forged JWT Refresh Vulnerability
- **`backend/src/routes/student/auth/index.ts:584-591`:** `POST /api/student/auth/refresh` falls back to `jwt.decode(token)` (which does **not** verify the cryptographic signature) if `verifyAccessToken` throws, and accepts `decodedUnverified.id` if `exp` is within 14 days. An attacker can craft an unsigned token with any user `id` and obtain a valid 7-day `accessToken`.
- **Fix:** Always verify the JWT signature using `jwt.verify(token, secret, { ignoreExpiration: true })` before inspecting `exp` or `id` (or use a proper opaque/database-backed refresh token).

### 2.4 Unauthenticated Invoice Print Endpoints (PII & Financial Exposure)
- **`backend/src/routes/institutionPortal/index.ts:71` & `billing.controller.ts:711-754`:** `GET /api/institution/billing/invoices/:id/print` is mounted **before** `router.use(authenticate, resolveTenantContext)` and does not check `institutionId` ownership.
- **`backend/src/routes/admin/index.ts:45`:** `GET /api/admin/subscriptions/invoices/:id/print` is mounted **before** `router.use(authenticate, requireActiveUser, adminOnly)`.
- **Frontend Leak (`kyp5-institution-portal/src/pages/SubscriptionBilling.jsx:1042` & `backend/src/middleware/auth.ts:30-32`):** Passing JWTs in `?token=` query strings logs bearer tokens in Morgan access logs and browser history.
- **Fix:** Move both print routes behind `authenticate` + tenant/admin checks, enforce `invoice.institutionId === req.tenant.institutionId`, and fetch printable HTML via an authenticated `axios` blob/request instead of `?token=`.

### 2.5 Unauthenticated Socket.IO Rooms & Cross-Tenant Event Hijacking
- **`backend/src/lib/socket.ts:23-95` & `dashboard/src/pages/support/LiveSupportCenterPage.tsx:137-202`:** Socket.IO has no `io.use(...)` JWT auth middleware. Any unauthenticated client can emit `register` with `{ role: "SUPER_ADMIN" }` or `{ institutionId: "..." }` and `join_ticket` for any `ticketId`, reading live support messages and resetting unread counters in PostgreSQL.
- **Fix:** Require and verify the JWT in `io.use(...)` handshake middleware, derive `role` and `institutionId` from the verified token, and verify `ticket.institutionId` before joining a ticket room.

### 2.6 Cross-Tenant IDORs & Privilege Escalation
- **Support Ticket IDOR (`backend/src/controllers/support.controller.ts:436-477`):** `sendInstitutionMessage` accepts `ticketId` without verifying `ticket.institutionId === req.tenant.institutionId`.
- **Counseling Student IDOR (`backend/src/controllers/institutionPortal.controller.ts:258-277`):** `createTenantCounselingLog` does not verify `student.institutionId === req.tenant.institutionId`.
- **`x-tenant-id` Header Fallback (`backend/src/controllers/billing.controller.ts:21-28`):** `getInstitutionId(req)` accepts `req.headers["x-tenant-id"]` even for non-Super Admin users if `req.tenant` / `req.user.institutionId` is missing.
- **Role Escalation (`institutionPortal.controller.ts:673-674, 792-793`):** `createTenantStaff` and `updateTenantStaff` do not enforce caller role, allowing any `STAFF` or `COUNSELOR` to create or promote an `INSTITUTION_OWNER`.
- **Password Change Bypass (`institutionPortal.controller.ts:463-481` & `InstitutionProfile.jsx:148-157`):** `updateTenantProfile` allows updating `newPassword` without requiring/verifying `currentPassword`.
- **Free Enterprise Registration (`backend/src/routes/public/institution/index.ts:15-177`):** `POST /api/public/institution/register` lacks Zod/password validation and immediately sets `InstitutionSubscription.status = "ACTIVE"` for any `planCode` (including `ENTERPRISE`) without payment.

### 2.7 Static `/reports` Exposure, Wildcard CORS & Missing `requireActiveUser`
- **`backend/src/app.ts:46-53`:** `/reports` is served publicly via `express.static("public/reports")`, bypassing the student report restriction (`backend/src/routes/student/reports/index.ts:99-106`). Serve PDFs only through authenticated/authorized download endpoints.
- **`backend/src/app.ts:28-33`:** `cors({ origin: "*", credentials: true })` and `helmet({ contentSecurityPolicy: false })` should be restricted to explicit allowed frontend origins.
- **`backend/src/routes/institutionPortal/index.ts:74`:** Mount `requireActiveUser` alongside `authenticate, resolveTenantContext` so deactivated staff accounts are blocked immediately.
- **`backend/src/routes/admin/results/index.ts:78-79`:** `GET /api/admin/results/test-sample/download` lacks `requirePermission` and mutates DB records on a `GET` route.

---

## 3. P1 — Functional Bugs & Data Mismatches

### 3.1 Backend Bugs
1. **Seat Quota Race Condition (`backend/src/controllers/examInvite.controller.ts:364-410`):** `usedSeats >= seatLimit` is checked without row-level locking (`SELECT ... FOR UPDATE`), allowing concurrent signups/starts to exceed `seatLimit`.
2. **Non-Unique Random Invoice Numbers (`billing.controller.ts:466` & `adminSubscriptions.controller.ts:270, 583`):** 6-digit `Math.random()` invoice numbers can collide against `@unique` (`schema.prisma:1052`). Use a monotonic sequence or UUID/timestamp suffix.
3. **Non-Atomic Redis Answer Sync (`backend/src/lib/examRedis.ts:243-259`):** `flushRedisAnswersToDb` increments `timeTakenSeconds` and then deletes `exam:answers:${attemptId}`; retries or concurrent saves can double-count time or drop answers.
4. **Blocking Report Polling Loop (`backend/src/lib/report/reportQueue.ts:191-233`):** `getOrEnqueueReport` blocks HTTP requests in a `while (attempts < 50)` loop (up to 25s). Return `202 Accepted` / status polling instead.
5. **Re-compiling `reportTemplate.html` on Every PDF (`backend/src/lib/report/reportGenerator.ts:291-299`):** `compiledTemplate` is declared at module scope (`line 13`) but re-read and re-compiled on every request.

### 3.2 Admin Dashboard (`dashboard/src`) Bugs
1. **Systemic Permission Module Name Mismatch (Hyphen vs. Underscore):**
   - `App.tsx:312-405`, `Sidebar.tsx:218-237`, `Header.tsx:123-126` use `"assessment-groups"`, `"assessment-sub-groups"`, `"assessment-option-scores"`, `"report-templates"`.
   - Page `<PermissionGate>` components use `"assessment_groups"` (`AssessmentGroupsList.tsx:79,164,169`), `"assessment_sub_groups"` (`AssessmentSubGroupsList.tsx:79,167,172`), `"assessment_option_scores"` (`OptionScoresList.tsx:77,145,150`), and `"report_templates"` (`ReportTemplatesList.tsx:79,159,164`).
   - Non-`SUPER_ADMIN` users get blocked or lose Create/Edit/Delete buttons.
2. **Broken Institution Filter (`dashboard/src/pages/students/Students.tsx:150-160`):** `fetchInstitutions()` expects `res.data.data.items` instead of `res.data.data.data` (or array), causing `items.map is not a function`.
3. **Broken Permission Comparison Matrix (`dashboard/src/pages/admin/Permissions.tsx:114-128, 396-464`):** Only the active role tab is fetched, so every other role column shows `XCircle` (denied).
4. **Socket.IO Reconnects on Every Ticket Click (`LiveSupportCenterPage.tsx:137-202`):** `selectedTicketId` is in the `useEffect` dependency array, tearing down the socket on every ticket switch.
5. **Broken Default `queryFn` (`dashboard/src/lib/queryClient.ts:10-57`):** Uses raw `fetch` without `API_BASE_URL` or Bearer token.
6. **Minor UI Bugs:**
   - `Dashboard.tsx:74-86`: Clock/date computed once at module load; `DashboardSkeleton` renders 6 cards in a 5-column grid (`L93-95`); invalid class `dark:text-rose-455` (`L171`).
   - `InstitutionSubscriptionsPage.tsx:289`: `invoicePlanCode` defaults to `"STARTER"` instead of `"BRONZE" | "SILVER" | "GOLD" | "ENTERPRISE"`.
   - `PermissionGate.tsx:32`: Checks `"SYSTEM_ADMIN"` instead of `"SUPER_ADMIN"`.
   - `MainLayout.tsx:21-31`: Fixed `ml-[280px]` / `ml-20` breaks mobile/tablet layouts (no responsive drawer).

### 3.3 Institution Portal (`kyp5-institution-portal/src`) Bugs
1. **False-Success Optimistic Update (`StudentCounseling.jsx:90-108`):** On API failure, `handleCreateCounseling` shows `alert(...)`, closes the modal, and inserts a fake local `l_${Date.now()}` log that vanishes on reload. Also bypasses `useTenantCounselingQuery` / `useCreateCounselingMutation`.
2. **Wrong Seat Quota Path (`InstitutionTests.jsx:87-90`):** Reads `dashboardData?.stats?.seatQuota` instead of `dashboardData?.subscription`, so the Quota KPI card always displays `0 / 100`.
3. **Quota Top-Up Skips Razorpay Script Load (`SubscriptionBilling.jsx:437-462`):** Unlike `handleRazorpayUpgrade`, `handleTopUpQuota` does not load `checkout.js` dynamically and falls back to `pay_mock_${Date.now()}`.
4. **Hardcoded `ACTIVE` Badge (`SubscriptionBilling.jsx:516-518`):** Always shows `ACTIVE` regardless of `billingStatus?.status`.
5. **Hardcoded Dashboard Charts & KPI Subtexts (`TenantDashboard.jsx:62-96, 147, 156`):** `enrollmentChartData`, `streamDistributionData`, `"+12 this month"`, and `"84% completion rate"` are static mock values.
6. **Hardcoded Pricing Plans (`SubscriptionBilling.jsx:197-264`):** `useTenantSaaSPlansQuery` exists in `useTenantData.js` but is unused; UI hardcodes plan prices/limits.
7. **`rememberMe` Does Nothing (`TenantLogin.jsx:31, 278-292` & `TenantAuthContext.jsx:64-66`):** Always persists to `localStorage`.
8. **Double-Toggle Checkbox Bug (`InstitutionTestForm.jsx:477-491`):** `<label onClick={...}>` wrapping `<input type="checkbox">` can double-fire `handleToggleGroup`.
9. **Naive CSV Parser (`StudentRoster.jsx:305-332, 1208`):** Says "CSV or Excel", accepts only `.csv/.txt`, and splits on `","` (breaks quoted commas).
10. **External QR API Leak (`InstitutionTests.jsx:745`):** Sends private `shareUrl`s to `api.qrserver.com` instead of rendering QR locally (`qrcode.react` / `qrcode`).
11. **`StudentRoster.jsx:813`:** Reads `testAttempts?.[0]` without filtering `status === "COMPLETED"` and uses `window.alert()` instead of `toast.error()`.

---

## 4. P2 — Missing SaaS Capabilities & Architecture Gaps

### 4.1 Backend & Platform Infrastructure
1. **Razorpay Webhooks:** `WebhookEvent` exists in `schema.prisma:1076-1087`, but no webhook endpoint/signature verification exists for asynchronous `payment.captured`, `payment.failed`, `refund.created`, or `subscription.charged` events.
2. **Subscription Expiry Enforcement & Cron:** `currentPeriodEnd` is stored on `InstitutionSubscription`, but never enforced in `tenantContext.ts`, `entitlement.ts`, or `examInvite.controller.ts`, and no scheduled job transitions expired plans to `EXPIRED`.
3. **Institution Staff RBAC Enforcement:** `InstitutionMembershipRole` (`INSTITUTION_OWNER`, `INSTITUTION_ADMIN`, `COUNSELOR`, `TEACHER`, `STAFF`) is resolved in `req.tenant.role`, yet zero institution routes enforce role permissions.
4. **Rate Limiting Never Mounted:** `globalLimiter` and `authLimiter` in `backend/src/middleware/rateLimiter.ts` are unused in `app.ts` or auth routes.
5. **Database-Persisted Audit Logs:** `auditLog.ts` only writes to Winston; there is no `AuditLog` table in Prisma, even though `dashboard/src/hooks/useAuditLogs.ts` and `auditLogsApi` already exist.
6. **B2B Transactional Emails:** Missing automated emails for institution onboarding, staff invitations/onboarding links, payment receipts/GST invoices, and seat-quota / expiry alerts.
7. **Automated Testing & Pagination:** Zero unit/integration tests (`backend/package.json` has no `test` script); multiple admin subscription/support/student queries lack `take`/`skip` pagination.

### 4.2 Admin Dashboard (`dashboard`) Missing SaaS Features
1. **Audit Log Viewer Page:** Re-enable `/audit-logs` route + UI using the existing `useAuditLogs.ts` hooks.
2. **Executive SaaS Analytics on `Dashboard.tsx`:** Add MRR/ARR trends, active vs. suspended/expiring institutions, seat utilization, and open support tickets to the main dashboard.
3. **Tax (GST/CGST/SGST) & Invoice Settings UI:** `useSettings.ts` lacks settings for invoice prefixes, GSTIN, tax rates, and payment gateway keys.
4. **Structured Plan Entitlement Matrix (`PricingPlansPage.tsx`):** Replace free-text `features: string[]` with structured feature flags/limits enforced by `requireEntitlement`.
5. **System Health & Queue Monitoring:** Add Super Admin visibility into DB/Redis health, BullMQ `ReportJob` queue status/failures, and Socket.IO connections.
6. **Bulk Actions & Exports:** Add multi-select bulk activate/suspend and CSV export in `InstitutionsPage.tsx`, `Students.tsx`, `User.tsx`, and `Results.tsx`.
7. **Global Error/Retry States & Cleanup:** Add `isError` + Retry UI across list/detail pages, fix `Sidebar.tsx` vs `App.tsx` vs `Header.tsx` mismatches (`/help-center`, duplicate subscription routes, mobile `MainLayout` drawer).

### 4.3 Institution Portal (`kyp5-institution-portal`) Missing SaaS Features
1. **Role-Based Route, Sidebar & Action Guards:** Enforce `user?.role` in `ProtectedRoute.jsx`, `Sidebar.jsx`, and admin pages (`/staff`, `/billing`, `/profile`, `/tests/new`, `/report-templates`). Also wait for `initializing` in `ProtectedRoute`.
2. **Seat Quota Enforcement in `StudentRoster.jsx`:** Block/warn on single student creation and bulk CSV import when `availableSeats <= 0` or `rows.length > availableSeats`, with a direct CTA to `/billing`.
3. **Self-Service Registration & Forgot Password:** `TenantAuthContext.jsx` implements `register()`, but `/register` is missing from `App.jsx` and `TenantLogin.jsx`; "Forgot password?" only shows `alert(...)`.
4. **Staff Invite Emails:** Replace manual password creation in `StaffManagement.jsx` with email invites / set-password links.
5. **CSV/Excel Exports:** Add roster, attempt results, and counseling log exports in `StudentRoster.jsx` and `StudentCounseling.jsx`.
6. **Global Plan Expiry & Quota Warnings:** Add a persistent banner in `MainLayout.jsx` when subscription is expiring soon, expired, or ≥90% seat capacity.
7. **Error Fallbacks (`isError`):** Add error + retry states across all portal pages instead of silently rendering empty states on API failure.

---

## 5. Prioritized Action Roadmap

1. **Week 1 — Security & Billing Hardening (P0)**
   - Remove payment signature bypasses, mock order fallbacks, and hardcoded live Razorpay keys; implement Razorpay webhook handler.
   - Fix `POST /api/student/auth/refresh` signature verification.
   - Lock down invoice print routes, static `/reports`, Socket.IO JWT auth, CORS origins, and cross-tenant IDORs (`support`, `counseling`, `x-tenant-id`, `updateTenantProfile` password check).
   - Mount `rateLimiter.ts` on auth/public routes and `requireActiveUser` on `institutionPortal`.
2. **Week 2 — Multi-Tenant RBAC & Subscription Lifecycle (P0/P1)**
   - Enforce `InstitutionMembershipRole` across backend `institutionPortal` routes and frontend `ProtectedRoute` / `Sidebar` / pages.
   - Enforce `currentPeriodEnd` expiry checks + scheduled status transition to `EXPIRED`.
   - Fix permission module naming mismatch in `dashboard` (`assessment-groups` vs `assessment_groups`, etc.) and `Students.tsx` institution filter.
   - Add row locking on `usedSeats` increments and unique `invoiceNumber` generation.
3. **Week 3 — Core Functional & UX Fixes (P1)**
   - Replace hardcoded mock charts/subtexts in `TenantDashboard.jsx` and hardcoded pricing plans in `SubscriptionBilling.jsx` with live API data.
   - Fix `handleTopUpQuota` Razorpay loader, `StudentCounseling.jsx` false-success catch block, `InstitutionTests.jsx` quota path, and `StudentRoster.jsx` seat limits + `toast`.
   - Fix `LiveSupportCenterPage.tsx` Socket.IO reconnect loop and `Permissions.tsx` comparison matrix.
   - Add `isError` + Retry states across both portals and mobile drawer responsiveness in `dashboard/MainLayout.tsx`.
4. **Week 4 — SaaS Polish, Observability & Testing (P2)**
   - Persist `AuditLog` to PostgreSQL and enable `/audit-logs` in `dashboard`.
   - Add automated integration tests (auth, tenant isolation, payment verification, seat quota, scoring engine).
   - Add SaaS MRR/churn analytics, GST/invoice settings, BullMQ/Redis health panel, and CSV/Excel exports.
