import { Request, Response, NextFunction } from "express";
import prisma from "../lib/prisma.js";

export interface TenantContext {
  institutionId: string;
  role: string;
  membershipId: string;
}

export interface TenantRequest extends Request {
  tenant?: TenantContext;
  user?: any;
}

/**
 * Tenant Context Middleware (Production Standard)
 * Resolves active InstitutionMembership from authenticated user token and enforces tenant context.
 */
export const resolveTenantContext = async (
  req: TenantRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = req.user?.id;

    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required to access tenant workspace" });
      return;
    }

    // 1. Check if user is Super Admin (bypass explicit membership check if needed)
    if (req.user?.role === "SUPER_ADMIN" && req.headers["x-tenant-id"]) {
      const explicitInstId = req.headers["x-tenant-id"] as string;
      req.tenant = {
        institutionId: explicitInstId,
        role: "INSTITUTION_OWNER",
        membershipId: "superadmin_override",
      };
      return next();
    }

    // 2. Query InstitutionMembership table for active tenant membership
    const membership = await prisma.institutionMembership.findFirst({
      where: {
        userId,
        status: "ACTIVE",
      },
      include: {
        institution: {
          include: {
            subscription: {
              select: { status: true },
            },
          },
        },
      },
    });

    let resolvedInstitutionId: string | undefined = membership?.institutionId;
    let resolvedInstitution: any = membership?.institution || null;
    const resolvedRole = membership?.role || "INSTITUTION_ADMIN";
    const resolvedMembershipId = membership?.id || "legacy_user_link";

    if (!resolvedInstitutionId && req.user?.institutionId) {
      resolvedInstitutionId = String(req.user.institutionId);
      resolvedInstitution = await prisma.institution.findUnique({
        where: { id: resolvedInstitutionId },
        include: {
          subscription: {
            select: { status: true },
          },
        },
      });
    }

    if (!resolvedInstitutionId || !resolvedInstitution) {
      res.status(403).json({
        success: false,
        message: "Access Denied: You do not belong to an active Institution tenant workspace",
      });
      return;
    }

    if (!resolvedInstitution.isActive) {
      res.status(403).json({
        success: false,
        code: "ACCOUNT_DEACTIVATED",
        message: "Your institution workspace has been deactivated. Please contact the platform administrator.",
      });
      return;
    }

    if (resolvedInstitution.subscription?.status === "SUSPENDED") {
      res.status(403).json({
        success: false,
        code: "ACCOUNT_SUSPENDED",
        message: "Your institution account has been suspended. Please contact the platform administrator.",
      });
      return;
    }

    // Populate req.tenant
    req.tenant = {
      institutionId: resolvedInstitutionId,
      role: resolvedRole,
      membershipId: resolvedMembershipId,
    };

    next();
  } catch (error: any) {
    console.error("Tenant resolution error:", error);
    res.status(500).json({ success: false, message: "Failed to resolve tenant context" });
  }
};

/**
 * Restrict a tenant route to specific institution membership roles.
 */
export const requireTenantRole = (...allowedRoles: string[]) => {
  return (req: TenantRequest, res: Response, next: NextFunction): void => {
    const role = req.tenant?.role;
    if (!role || !allowedRoles.includes(role)) {
      res.status(403).json({
        success: false,
        message: "Access denied: Insufficient institution role permissions",
      });
      return;
    }
    next();
  };
};
