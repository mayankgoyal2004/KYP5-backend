import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { queryClient } from "./lib/queryClient";
import { TenantAuthProvider } from "./contexts/TenantAuthContext";
import { ProtectedRoute, GuestRoute } from "./components/auth/ProtectedRoute";
import { MainLayout } from "./components/layout/MainLayout";

import TenantDashboard from "./pages/TenantDashboard";
import StudentRoster from "./pages/StudentRoster";
import StudentCounseling from "./pages/StudentCounseling";
import StaffManagement from "./pages/StaffManagement";
import SubscriptionBilling from "./pages/SubscriptionBilling";
import InstitutionProfile from "./pages/InstitutionProfile";
import InstitutionSupportPage from "./pages/InstitutionSupportPage";
import InstitutionTests from "./pages/InstitutionTests";
import InstitutionTestForm from "./pages/InstitutionTestForm";
import InstitutionTestQuestions from "./pages/InstitutionTestQuestions";
import InstitutionQuestionForm from "./pages/InstitutionQuestionForm";
import ReportTemplates from "./pages/ReportTemplates";
import TenantLogin from "./pages/TenantLogin";
import { Toaster } from "./components/ui/sonner";

function AppRouter() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <GuestRoute>
            <TenantLogin />
          </GuestRoute>
        }
      />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <MainLayout title="Dashboard Overview">
              <TenantDashboard />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/students"
        element={
          <ProtectedRoute>
            <MainLayout title="Student Directory">
              <StudentRoster />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/tests"
        element={
          <ProtectedRoute>
            <MainLayout title="Custom Tests & Assessments">
              <InstitutionTests />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/tests/new"
        element={
          <ProtectedRoute allowedRoles={["INSTITUTION_OWNER", "INSTITUTION_ADMIN"]}>
            <MainLayout title="Create Assessment">
              <InstitutionTestForm />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/tests/:testId/edit"
        element={
          <ProtectedRoute allowedRoles={["INSTITUTION_OWNER", "INSTITUTION_ADMIN"]}>
            <MainLayout title="Edit Assessment">
              <InstitutionTestForm />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/tests/:testId/questions"
        element={
          <ProtectedRoute>
            <MainLayout title="Question Bank & Scoring">
              <InstitutionTestQuestions />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/tests/:testId/questions/new"
        element={
          <ProtectedRoute>
            <MainLayout title="New Assessment Question">
              <InstitutionQuestionForm />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/tests/:testId/questions/:questionId/edit"
        element={
          <ProtectedRoute>
            <MainLayout title="Edit Assessment Question">
              <InstitutionQuestionForm />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/report-templates"
        element={
          <ProtectedRoute allowedRoles={["INSTITUTION_OWNER", "INSTITUTION_ADMIN"]}>
            <MainLayout title="Report Templates">
              <ReportTemplates />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/counseling"
        element={
          <ProtectedRoute>
            <MainLayout title="Student Counseling">
              <StudentCounseling />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/staff"
        element={
          <ProtectedRoute allowedRoles={["INSTITUTION_OWNER", "INSTITUTION_ADMIN"]}>
            <MainLayout title="Staff & Counselors">
              <StaffManagement />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/billing"
        element={
          <ProtectedRoute allowedRoles={["INSTITUTION_OWNER", "INSTITUTION_ADMIN"]}>
            <MainLayout title="Subscription & Billing">
              <SubscriptionBilling />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute allowedRoles={["INSTITUTION_OWNER", "INSTITUTION_ADMIN"]}>
            <MainLayout title="Institution Profile & Branding">
              <InstitutionProfile />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route
        path="/support"
        element={
          <ProtectedRoute>
            <MainLayout title="Priority Live Support Desk">
              <InstitutionSupportPage />
            </MainLayout>
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

import { SettingsProvider } from "./contexts/SettingsContext";

export default function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <QueryClientProvider client={queryClient}>
        <SettingsProvider>
          <TenantAuthProvider>
            <BrowserRouter>
              <AppRouter />
            </BrowserRouter>
            <Toaster />
          </TenantAuthProvider>
        </SettingsProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
