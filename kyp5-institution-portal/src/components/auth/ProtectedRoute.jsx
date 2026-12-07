import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useTenantAuth } from "../../contexts/TenantAuthContext";

export function ProtectedRoute({ children, allowedRoles }) {
  const { isAuthenticated, initializing, user } = useTenantAuth();
  const location = useLocation();

  if (initializing) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (Array.isArray(allowedRoles) && allowedRoles.length > 0) {
    const userRole = typeof user?.role === "string" ? user.role : user?.role?.name;
    if (userRole !== "SUPER_ADMIN" && !allowedRoles.includes(userRole)) {
      return <Navigate to="/" replace />;
    }
  }

  return children;
}

export function GuestRoute({ children }) {
  const { isAuthenticated } = useTenantAuth();

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  return children;
}
