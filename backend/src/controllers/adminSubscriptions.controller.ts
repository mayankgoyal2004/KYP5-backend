import { Request, Response } from "express";
import {
  PrismaClient,
  SubscriptionTier,
  SubscriptionStatus,
  PaymentOrderStatus,
  PaymentGateway,
} from "@prisma/client";
import { formatInvoice, generateInvoiceHtml } from "../utils/invoiceFormatter.js";
import { ensureDefaultQuotaPacks } from "./billing.controller.js";
import { syncUnlinkedIndividualPackages, activateIndividualPackageFromOrder } from "../lib/individualPackages.js";

const prisma = new PrismaClient();

/**
 * 1. GET /api/admin/subscriptions
 * Fetch comprehensive list of institution subscriptions, quotas, and KPI metrics.
 */
export const getAdminSubscriptions = async (req: Request, res: Response): Promise<void> => {
  try {
    const { search, plan, status, expiringSoon } = req.query;

    const institutions = await prisma.institution.findMany({
      where: {
        ...(search && {
          OR: [
            { name: { contains: String(search), mode: "insensitive" } },
            { referralCode: { contains: String(search), mode: "insensitive" } },
            { email: { contains: String(search), mode: "insensitive" } },
          ],
        }),
      },
      include: {
        subscription: {
          include: {
            plan: true,
          },
        },
        invoices: {
          orderBy: { issuedAt: "desc" },
          take: 5,
        },
        _count: {
          select: {
            users: { where: { isDeleted: false, isActive: true, role: { name: "STUDENT" } } },
            invoices: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const now = new Date();


    let totalActive = 0;
    let totalSuspended = 0;
    let totalPastDueOrExpired = 0;
    let totalExpiringSoon = 0;
    let totalCapacity = 0;
    let totalStudentsEnrolled = 0;
    let estimatedMRR = 0;

    const formattedList = institutions.map((inst) => {
      const sub = inst.subscription;
      const actualStudents = inst._count.users;
      totalStudentsEnrolled += actualStudents;

      let daysRemaining = 0;
      let isExpiring = false;
      let isExpired = false;

      if (sub?.currentPeriodEnd) {
        const periodEnd = new Date(sub.currentPeriodEnd);
        const diffTime = periodEnd.getTime() - now.getTime();
        daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        isExpiring = daysRemaining >= 0 && daysRemaining <= 30;
        isExpired = daysRemaining < 0;
      }

      if (sub) {
        totalCapacity += sub.seatLimit;
        if (sub.status === SubscriptionStatus.ACTIVE) {
          totalActive++;
          if (sub.plan) {
            estimatedMRR += sub.billingCycle === "ANNUAL" ? sub.plan.priceAnnual / 12 : sub.plan.priceMonthly;
          }
          if (isExpiring) {
            totalExpiringSoon++;
          }
        } else if (sub.status === SubscriptionStatus.SUSPENDED) {
          totalSuspended++;
        } else if (sub.status === SubscriptionStatus.EXPIRED || sub.status === SubscriptionStatus.PAST_DUE) {
          totalPastDueOrExpired++;
        }
      }

      return {
        id: inst.id,
        name: inst.name,
        email: inst.email,
        phone1: inst.phone1,
        logoUrl: inst.logoUrl,
        referralCode: inst.referralCode,
        isActive: inst.isActive,
        createdAt: inst.createdAt,
        studentCount: actualStudents,
        invoicesCount: inst._count.invoices,
        recentInvoices: inst.invoices,
        subscription: sub
          ? {
              id: sub.id,
              planId: sub.planId,
              planCode: sub.plan?.code,
              planName: sub.plan?.name || "Standard Plan",
              status: sub.status,
              billingCycle: sub.billingCycle,
              usedSeats: actualStudents,
              seatLimit: sub.seatLimit,
              currentPeriodStart: sub.currentPeriodStart,
              currentPeriodEnd: sub.currentPeriodEnd,
              daysRemaining,
              isExpiringSoon: isExpiring,
              isExpired,
              plan: sub.plan,
            }
          : null,
      };
    });

    // Apply filters
    let filtered = formattedList;
    if (plan && plan !== "ALL") {
      filtered = filtered.filter((item) => item.subscription?.planCode === plan);
    }
    if (status && status !== "ALL") {
      filtered = filtered.filter((item) => item.subscription?.status === status);
    }
    if (expiringSoon === "true") {
      filtered = filtered.filter((item) => item.subscription?.isExpiringSoon || item.subscription?.isExpired);
    }

    res.status(200).json({
      success: true,
      data: {
        summary: {
          totalInstitutions: institutions.length,
          activeSubscriptions: totalActive,
          expiringSoonCount: totalExpiringSoon,
          suspendedCount: totalSuspended,
          pastDueOrExpiredCount: totalPastDueOrExpired,
          totalCapacity,
          totalStudentsEnrolled,
          estimatedMRR: Math.round(estimatedMRR),
        },
        subscriptions: filtered,
      },
    });
  } catch (error: any) {
    console.error("Error fetching admin subscriptions:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to load subscriptions" });
  }
};

/**
 * 2. POST /api/admin/subscriptions/:institutionId/upgrade
 * Upgrade, assign, or change an institution's subscription plan.
 */
export const upgradeInstitutionSubscription = async (req: Request, res: Response): Promise<void> => {
  try {
    const institutionId = String(req.params.institutionId);
    const {
      planCode,
      billingCycle = "ANNUAL",
      customSeatLimit,
      validityMonths = 12,
      customPrice,
      generateInvoice = true,
      notes,
    } = req.body;

    const institution = await prisma.institution.findUnique({
      where: { id: institutionId },
      include: { subscription: true },
    });

    if (!institution) {
      res.status(404).json({ success: false, message: "Institution not found" });
      return;
    }

    const plan = await prisma.subscriptionPlan.findUnique({
      where: { code: planCode as SubscriptionTier },
    });

    if (!plan) {
      res.status(400).json({ success: false, message: "Invalid subscription plan selected" });
      return;
    }

    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setMonth(periodEnd.getMonth() + Number(validityMonths));

    const seatLimit = Number(customSeatLimit) || plan.maxStudents || 100;

    const { subscription, createdInvoice, createdOrder } = await prisma.$transaction(async (tx) => {
      const sub = await tx.institutionSubscription.upsert({
        where: { institutionId },
        create: {
          institutionId,
          planId: plan.id,
          status: SubscriptionStatus.ACTIVE,
          billingCycle,
          baseSeatLimit: seatLimit,
          seatLimit,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
        },
        update: {
          planId: plan.id,
          status: SubscriptionStatus.ACTIVE,
          billingCycle,
          baseSeatLimit: seatLimit,
          seatLimit,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
        },
        include: { plan: true },
      });

      let inv = null;
      let po = null;
      if (generateInvoice) {
        const invoiceAmount =
          customPrice !== undefined && customPrice !== null && customPrice !== ""
            ? Number(customPrice)
            : billingCycle === "ANNUAL"
            ? plan.priceAnnual
            : plan.priceMonthly;

        const randomSuffix = Math.floor(100000 + Math.random() * 900000);
        const manualOrderId = `ORD-ADMIN-${Date.now().toString().slice(-6)}-${randomSuffix}`;
        const manualPaymentId = `PAY-ADMIN-${Date.now().toString().slice(-6)}-${randomSuffix}`;
        const meta = {
          type: "SUBSCRIPTION",
          planCode: plan.code,
          planId: plan.id,
          planName: plan.name,
          billingCycle,
          maxStudents: seatLimit,
          assignedByAdmin: true,
          ...(notes && { adminNotes: notes }),
        };

        po = await tx.paymentOrder.create({
          data: {
            orderId: manualOrderId,
            institutionId,
            amount: invoiceAmount,
            currency: "INR",
            gateway: PaymentGateway.MANUAL,
            status: PaymentOrderStatus.PAID,
            paymentId: manualPaymentId,
            metadata: meta,
          },
        });

        inv = await tx.invoice.create({
          data: {
            invoiceNumber: `INV-KYP-${randomSuffix}`,
            institutionId,
            subscriptionId: sub.id,
            paymentOrderId: po.id,
            orderId: manualOrderId,
            paymentId: manualPaymentId,
            type: "SUBSCRIPTION",
            description: `${plan.name} (${billingCycle}) - Admin Assigned`,
            metadata: meta,
            amount: invoiceAmount,
            currency: "INR",
            status: "PAID",
            paidAt: now,
          },
        });
      }

      return { subscription: sub, createdInvoice: inv, createdOrder: po };
    });

    res.status(200).json({
      success: true,
      message: `Subscription successfully updated to ${plan.name}`,
      data: {
        subscription,
        invoice: createdInvoice,
        paymentOrder: createdOrder,
      },
    });
  } catch (error: any) {
    console.error("Error upgrading institution subscription:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to upgrade subscription" });
  }
};

/**
 * 3. POST /api/admin/subscriptions/:institutionId/suspend
 * Suspend or reactivate an institution's subscription.
 */
export const toggleSuspendSubscription = async (req: Request, res: Response): Promise<void> => {
  try {
    const institutionId = String(req.params.institutionId);
    const { suspend = true, reason } = req.body;

    const subscription = await prisma.institutionSubscription.findUnique({
      where: { institutionId },
    });

    if (!subscription) {
      res.status(404).json({ success: false, message: "Subscription not found for this institution" });
      return;
    }

    const updated = await prisma.institutionSubscription.update({
      where: { institutionId },
      data: {
        status: suspend ? SubscriptionStatus.SUSPENDED : SubscriptionStatus.ACTIVE,
      },
      include: { plan: true },
    });

    res.status(200).json({
      success: true,
      message: suspend
        ? "Institution subscription has been suspended"
        : "Institution subscription has been reactivated",
      data: updated,
    });
  } catch (error: any) {
    console.error("Error toggling subscription suspension:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to update subscription status" });
  }
};

/**
 * 4. POST /api/admin/subscriptions/:institutionId/extend
 * Extend the expiration date of an institution subscription.
 */
export const extendSubscriptionValidity = async (req: Request, res: Response): Promise<void> => {
  try {
    const institutionId = String(req.params.institutionId);
    const { days = 30 } = req.body;

    const subscription = await prisma.institutionSubscription.findUnique({
      where: { institutionId },
    });

    if (!subscription) {
      res.status(404).json({ success: false, message: "Subscription not found" });
      return;
    }

    const now = new Date();
    let currentEnd = new Date(subscription.currentPeriodEnd);

    // If already expired in the past, extend from now
    if (currentEnd < now) {
      currentEnd = new Date(now);
    }

    currentEnd.setDate(currentEnd.getDate() + Number(days));

    const updated = await prisma.institutionSubscription.update({
      where: { institutionId },
      data: {
        currentPeriodEnd: currentEnd,
        status: SubscriptionStatus.ACTIVE,
      },
      include: { plan: true },
    });

    res.status(200).json({
      success: true,
      message: `Subscription extended by ${days} days until ${currentEnd.toLocaleDateString()}`,
      data: updated,
    });
  } catch (error: any) {
    console.error("Error extending subscription validity:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to extend subscription" });
  }
};

/**
 * 5. POST /api/admin/subscriptions/:institutionId/quota
 * Adjust student seat quota for an institution subscription.
 */
export const updateSubscriptionSeatQuota = async (req: Request, res: Response): Promise<void> => {
  try {
    const institutionId = String(req.params.institutionId);
    const { seatLimit } = req.body;

    if (!seatLimit || Number(seatLimit) < 1) {
      res.status(400).json({ success: false, message: "Valid seat limit quota is required" });
      return;
    }

    const updated = await prisma.institutionSubscription.update({
      where: { institutionId },
      data: {
        seatLimit: Number(seatLimit),
      },
      include: { plan: true },
    });

    res.status(200).json({
      success: true,
      message: `Seat limit updated to ${seatLimit} students`,
      data: updated,
    });
  } catch (error: any) {
    console.error("Error updating subscription seat quota:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to update seat quota" });
  }
};

/**
 * 6. GET /api/admin/subscriptions/invoices/all
 * Fetch all invoices and transactions across institutions.
 */
export const getAdminInvoices = async (req: Request, res: Response): Promise<void> => {
  try {
    const { search, status } = req.query;

    const invoices = await prisma.invoice.findMany({
      where: {
        ...(status && status !== "ALL" && { status: String(status) }),
        ...(search && {
          OR: [
            { invoiceNumber: { contains: String(search), mode: "insensitive" } },
            { institution: { name: { contains: String(search), mode: "insensitive" } } },
            { institution: { referralCode: { contains: String(search), mode: "insensitive" } } },
          ],
        }),
      },
      include: {
        paymentOrder: true,
        institution: {
          select: {
            id: true,
            name: true,
            email: true,
            phone1: true,
            logoUrl: true,
            referralCode: true,
            subscription: {
              include: { plan: true },
            },
          },
        },
      },
      orderBy: { issuedAt: "desc" },
    });

    const enrichedInvoices = invoices.map((inv) =>
      formatInvoice(inv, inv.institution, inv.institution?.subscription, inv.paymentOrder)
    );

    res.status(200).json({ success: true, data: enrichedInvoices });
  } catch (error: any) {
    console.error("Error fetching admin invoices:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to fetch invoices" });
  }
};

/**
 * 7. POST /api/admin/subscriptions/invoices/manual
 * Record a manual invoice / offline payment with optional plan assignment.
 */
export const createAdminManualInvoice = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      institutionId,
      amount,
      currency = "INR",
      status = "PAID",
      paidAt,
      planCode,
      billingCycle = "ANNUAL",
      customSeatLimit,
      applySubscriptionUpgrade = false,
      notes,
    } = req.body;

    if (!institutionId || !amount) {
      res.status(400).json({ success: false, message: "Institution ID and Amount are required" });
      return;
    }

    const institution = await prisma.institution.findUnique({
      where: { id: String(institutionId) },
      include: {
        subscription: {
          include: { plan: true },
        },
      },
    });

    if (!institution) {
      res.status(404).json({ success: false, message: "Institution not found" });
      return;
    }

    let activeSubscription = institution.subscription;

    if (applySubscriptionUpgrade && planCode) {
      const plan = await prisma.subscriptionPlan.findUnique({
        where: { code: planCode as SubscriptionTier },
      });

      if (plan) {
        const now = new Date();
        const periodEnd = new Date(now);
        if (billingCycle === "ANNUAL") {
          periodEnd.setFullYear(periodEnd.getFullYear() + 1);
        } else {
          periodEnd.setMonth(periodEnd.getMonth() + 1);
        }

        const seatLimit = Number(customSeatLimit) || plan.maxStudents || 100;

        activeSubscription = await prisma.institutionSubscription.upsert({
          where: { institutionId: String(institutionId) },
          create: {
            institutionId: String(institutionId),
            planId: plan.id,
            status: SubscriptionStatus.ACTIVE,
            billingCycle,
            seatLimit,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
          },
          update: {
            planId: plan.id,
            status: SubscriptionStatus.ACTIVE,
            billingCycle,
            seatLimit,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
          },
          include: { plan: true },
        });
      }
    }

    const randomSuffix = Math.floor(100000 + Math.random() * 900000);
    const manualOrderId = `ORD-MANUAL-${Date.now().toString().slice(-6)}-${randomSuffix}`;
    const manualPaymentId =
      status === "PAID" ? `PAY-MANUAL-${Date.now().toString().slice(-6)}-${randomSuffix}` : null;
    const invoiceMeta = {
      type: applySubscriptionUpgrade && planCode ? "SUBSCRIPTION" : "MANUAL",
      planCode: planCode || activeSubscription?.plan?.code,
      planName: activeSubscription?.plan?.name,
      billingCycle,
      ...(notes && { adminNotes: notes }),
      createdByAdmin: true,
    };

    const invoice = await prisma.$transaction(async (tx) => {
      const po = await tx.paymentOrder.create({
        data: {
          orderId: manualOrderId,
          institutionId: String(institutionId),
          amount: Number(amount),
          currency,
          gateway: PaymentGateway.MANUAL,
          status: status === "PAID" ? PaymentOrderStatus.PAID : PaymentOrderStatus.PENDING,
          paymentId: manualPaymentId,
          metadata: invoiceMeta,
        },
      });

      return tx.invoice.create({
        data: {
          invoiceNumber: `INV-KYP-${randomSuffix}`,
          institutionId: String(institutionId),
          subscriptionId: activeSubscription?.id || null,
          paymentOrderId: po.id,
          orderId: manualOrderId,
          paymentId: manualPaymentId,
          type: invoiceMeta.type,
          description: notes || `${activeSubscription?.plan?.name || "Manual"} Invoice`,
          metadata: invoiceMeta,
          amount: Number(amount),
          currency,
          status,
          paidAt: status === "PAID" ? (paidAt ? new Date(paidAt) : new Date()) : null,
        },
        include: {
          institution: true,
          paymentOrder: true,
        },
      });
    });

    const enriched = formatInvoice(invoice, institution, activeSubscription, invoice.paymentOrder);

    res.status(201).json({
      success: true,
      message: "Invoice recorded successfully",
      data: enriched,
    });
  } catch (error: any) {
    console.error("Error creating manual invoice:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to create invoice" });
  }
};

/**
 * 7b. GET /api/admin/subscriptions/invoices/:id
 * Fetch single enriched invoice
 */
export const getAdminInvoiceById = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);

    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        paymentOrder: true,
        institution: {
          include: {
            subscription: {
              include: { plan: true },
            },
          },
        },
      },
    });

    if (!invoice) {
      res.status(404).json({ success: false, message: "Invoice not found" });
      return;
    }

    const matchingOrder =
      invoice.paymentOrder ||
      (invoice.orderId
        ? await prisma.paymentOrder.findUnique({ where: { orderId: invoice.orderId } })
        : null);

    const enriched = formatInvoice(
      invoice,
      invoice.institution,
      invoice.institution.subscription,
      matchingOrder
    );

    res.status(200).json({ success: true, data: enriched });
  } catch (error: any) {
    console.error("Error fetching admin invoice by ID:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to fetch invoice" });
  }
};

/**
 * 7c. DELETE /api/admin/subscriptions/invoices/:id
 * Delete or void an invoice
 */
export const deleteAdminInvoice = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);

    const invoice = await prisma.invoice.findUnique({
      where: { id },
    });

    if (!invoice) {
      res.status(404).json({ success: false, message: "Invoice not found" });
      return;
    }

    await prisma.invoice.delete({
      where: { id },
    });

    res.status(200).json({
      success: true,
      message: `Invoice ${invoice.invoiceNumber} deleted successfully`,
    });
  } catch (error: any) {
    console.error("Error deleting invoice:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to delete invoice" });
  }
};

/**
 * 7d. GET /api/admin/subscriptions/invoices/:id/print
 * Render printable HTML invoice
 */
export const getAdminInvoicePrintHtml = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);

    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        paymentOrder: true,
        institution: {
          include: {
            subscription: {
              include: { plan: true },
            },
          },
        },
      },
    });

    if (!invoice) {
      res.status(404).send("Invoice not found");
      return;
    }

    const matchingOrder =
      invoice.paymentOrder ||
      (invoice.orderId
        ? await prisma.paymentOrder.findUnique({ where: { orderId: invoice.orderId } })
        : null);

    const enriched = formatInvoice(
      invoice,
      invoice.institution,
      invoice.institution.subscription,
      matchingOrder
    );

    const html = generateInvoiceHtml(enriched);
    res.setHeader("Content-Type", "text/html");
    res.send(html);
  } catch (error: any) {
    console.error("Error generating invoice slip:", error);
    res.status(500).send("Failed to generate invoice slip");
  }
};

/**
 * 8. PATCH /api/admin/subscriptions/invoices/:id/status
 * Update invoice status (e.g. mark as PAID).
 */
export const updateAdminInvoiceStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const { status, paidAt } = req.body;

    const invoice = await prisma.invoice.update({
      where: { id },
      data: {
        ...(status && { status }),
        ...(status === "PAID" && { paidAt: paidAt ? new Date(paidAt) : new Date() }),
      },
      include: { institution: true },
    });

    res.status(200).json({
      success: true,
      message: `Invoice marked as ${status}`,
      data: invoice,
    });
  } catch (error: any) {
    console.error("Error updating invoice status:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to update invoice" });
  }
};

/**
 * Helper to ensure every QuotaTopUpOrder has a synchronized PaymentOrder record
 */
async function syncUnlinkedQuotaTopUps() {
  const unlinkedTopUps = await prisma.quotaTopUpOrder.findMany({
    where: { paymentOrderId: null },
  });
  for (const topUp of unlinkedTopUps) {
    const existingPo = await prisma.paymentOrder.findUnique({ where: { orderId: topUp.orderId } });
    const po = existingPo
      ? existingPo
      : await prisma.paymentOrder.create({
          data: {
            orderId: topUp.orderId,
            institutionId: topUp.institutionId,
            amount: topUp.amount,
            currency: topUp.currency,
            gateway: PaymentGateway.RAZORPAY,
            status: topUp.status,
            paymentId: topUp.paymentId,
            signature: topUp.signature,
            createdAt: topUp.createdAt,
            metadata: {
              type: "QUOTA_TOPUP",
              seatsPurchased: topUp.seatsPurchased,
              ratePerSeat: Math.round((topUp.amount / (topUp.seatsPurchased || 1)) * 100) / 100,
              planName: `Student Quota Top-Up (+${topUp.seatsPurchased} Seats)`,
              billingCycle: "ONE_TIME_TOPUP",
              quotaTopUpOrderId: topUp.id,
            },
          },
        });
    await prisma.quotaTopUpOrder.update({
      where: { id: topUp.id },
      data: { paymentOrderId: po.id },
    });
  }
}

/**
 * 9. GET /api/admin/subscriptions/orders
 * List all payment orders / checkout transactions with search and status filters
 */
export const getAdminPaymentOrders = async (req: Request, res: Response): Promise<void> => {
  try {
    await syncUnlinkedQuotaTopUps();
    await syncUnlinkedIndividualPackages();
    const { search, status, gateway } = req.query;

    const orders = await prisma.paymentOrder.findMany({
      where: {
        ...(status && status !== "ALL" && { status: status as PaymentOrderStatus }),
        ...(gateway && gateway !== "ALL" && { gateway: gateway as PaymentGateway }),
        ...(search && {
          OR: [
            { orderId: { contains: String(search), mode: "insensitive" } },
            { paymentId: { contains: String(search), mode: "insensitive" } },
            { institution: { name: { contains: String(search), mode: "insensitive" } } },
            { institution: { referralCode: { contains: String(search), mode: "insensitive" } } },
          ],
        }),
      },
      include: {
        invoice: {
          select: { id: true, invoiceNumber: true, status: true, issuedAt: true },
        },
        quotaTopUpOrder: {
          select: { id: true, seatsPurchased: true, status: true },
        },
        institution: {
          select: {
            id: true,
            name: true,
            email: true,
            referralCode: true,
            subscription: {
              include: { plan: true },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const userIds = Array.from(new Set(orders.map((o) => o.userId).filter((v): v is string => Boolean(v))));
    const users =
      userIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, name: true, email: true, phone: true },
          })
        : [];
    const userMap = new Map(users.map((u) => [u.id, u]));
    const enrichedOrders = orders.map((o) => ({
      ...o,
      user: o.userId ? userMap.get(o.userId) || null : null,
    }));

    res.status(200).json({ success: true, data: enrichedOrders });
  } catch (error: any) {
    console.error("Error fetching admin payment orders:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to fetch payment orders" });
  }
};

/**
 * 10. PATCH /api/admin/subscriptions/orders/:id/status
 * Manually update payment order status and automatically activate subscription or quota top-up if marked PAID
 */
export const updateAdminPaymentOrderStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const {
      status,
      paymentId,
      amount,
      notes,
      applySubscriptionUpgrade = true,
    } = req.body;

    // Find the order
    const order = await prisma.paymentOrder.findFirst({
      where: {
        OR: [{ id }, { orderId: id }],
      },
      include: {
        institution: true,
        invoice: true,
        quotaTopUpOrder: true,
      },
    });

    if (!order) {
      res.status(404).json({ success: false, message: "Payment order not found" });
      return;
    }

    const newStatus = (status as PaymentOrderStatus) || order.status;
    const finalPaymentId =
      paymentId !== undefined
        ? paymentId
        : order.paymentId || (newStatus === "PAID" ? `pay_manual_${Date.now()}` : null);

    const currentMetadata = (order.metadata as any) || {};
    const updatedMetadata = {
      ...currentMetadata,
      ...(notes && { adminNotes: notes }),
      updatedByAdminAt: new Date().toISOString(),
    };

    const updatedOrder = await prisma.paymentOrder.update({
      where: { id: order.id },
      data: {
        status: newStatus,
        ...(finalPaymentId !== undefined && { paymentId: finalPaymentId }),
        ...(amount !== undefined && { amount: Number(amount) }),
        metadata: updatedMetadata,
      },
      include: {
        invoice: true,
        quotaTopUpOrder: true,
        institution: {
          include: {
            subscription: {
              include: { plan: true },
            },
          },
        },
      },
    });

    let updatedSubscription = null;
    let createdInvoice = order.invoice || null;

    const isQuotaTopUp = currentMetadata.type === "QUOTA_TOPUP" || !!order.quotaTopUpOrder;
    const isIndividualPackage = currentMetadata.type === "INDIVIDUAL_PACKAGE";

    // Handle Individual Package Orders marked PAID
    if (isIndividualPackage && newStatus === PaymentOrderStatus.PAID) {
      updatedSubscription = await activateIndividualPackageFromOrder({
        id: updatedOrder.id,
        userId: updatedOrder.userId,
        status: newStatus,
        metadata: updatedMetadata,
      });
    }

    // Handle Quota Top-Up Orders marked PAID
    if (isQuotaTopUp && newStatus === PaymentOrderStatus.PAID && order.institutionId) {
      const seatsPurchased = Number(
        order.quotaTopUpOrder?.seatsPurchased || currentMetadata.seatsPurchased || 0
      );

      if (order.quotaTopUpOrder && order.quotaTopUpOrder.status !== PaymentOrderStatus.PAID) {
        await prisma.quotaTopUpOrder.update({
          where: { id: order.quotaTopUpOrder.id },
          data: {
            status: PaymentOrderStatus.PAID,
            paymentId: finalPaymentId,
          },
        });

        if (applySubscriptionUpgrade && seatsPurchased > 0) {
          updatedSubscription = await prisma.institutionSubscription.update({
            where: { institutionId: order.institutionId },
            data: {
              additionalSeats: { increment: seatsPurchased },
              seatLimit: { increment: seatsPurchased },
            },
            include: { plan: true },
          });
        }
      }

      if (!createdInvoice) {
        const invoiceNumber = `INV-TOPUP-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
        createdInvoice = await prisma.invoice.create({
          data: {
            invoiceNumber,
            institutionId: order.institutionId,
            subscriptionId: updatedSubscription?.id || updatedOrder.institution?.subscription?.id || null,
            paymentOrderId: updatedOrder.id,
            orderId: updatedOrder.orderId,
            paymentId: finalPaymentId,
            type: "QUOTA_TOPUP",
            description: `Student Quota Top-Up (+${seatsPurchased} Seats)`,
            metadata: updatedMetadata,
            amount: updatedOrder.amount,
            currency: updatedOrder.currency,
            status: "PAID",
            paidAt: new Date(),
          },
        });
      }
    } else if (newStatus === PaymentOrderStatus.PAID && applySubscriptionUpgrade && order.institutionId) {
      // Handle Subscription Plan Orders marked PAID
      const planCode = currentMetadata.planCode;
      const planId = currentMetadata.planId;
      const billingCycle = currentMetadata.billingCycle || "ANNUAL";

      let plan = null;
      if (planId) {
        plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
      } else if (planCode) {
        plan = await prisma.subscriptionPlan.findUnique({ where: { code: planCode as SubscriptionTier } });
      }

      if (plan) {
        const periodEnd = new Date();
        if (billingCycle === "ANNUAL") {
          periodEnd.setFullYear(periodEnd.getFullYear() + 1);
        } else {
          periodEnd.setMonth(periodEnd.getMonth() + 1);
        }

        const seatLimit = currentMetadata.maxStudents || plan.maxStudents || 100;

        updatedSubscription = await prisma.institutionSubscription.upsert({
          where: { institutionId: order.institutionId },
          update: {
            planId: plan.id,
            status: SubscriptionStatus.ACTIVE,
            billingCycle,
            baseSeatLimit: seatLimit,
            seatLimit,
            currentPeriodStart: new Date(),
            currentPeriodEnd: periodEnd,
          },
          create: {
            institutionId: order.institutionId,
            planId: plan.id,
            status: SubscriptionStatus.ACTIVE,
            billingCycle,
            baseSeatLimit: seatLimit,
            seatLimit,
            currentPeriodStart: new Date(),
            currentPeriodEnd: periodEnd,
          },
          include: { plan: true },
        });

        if (!createdInvoice) {
          const randomSuffix = Math.floor(100000 + Math.random() * 900000);
          createdInvoice = await prisma.invoice.create({
            data: {
              invoiceNumber: `INV-KYP-${randomSuffix}`,
              institutionId: order.institutionId,
              subscriptionId: updatedSubscription.id,
              paymentOrderId: updatedOrder.id,
              orderId: updatedOrder.orderId,
              paymentId: finalPaymentId,
              type: "SUBSCRIPTION",
              description: `${plan.name} (${billingCycle})`,
              metadata: updatedMetadata,
              amount: updatedOrder.amount,
              currency: updatedOrder.currency,
              status: "PAID",
              paidAt: new Date(),
            },
          });
        }
      }
    }

    res.status(200).json({
      success: true,
      message: `Payment order updated to ${newStatus}${updatedSubscription ? " and subscription/quota updated" : ""}`,
      data: {
        order: updatedOrder,
        subscription: updatedSubscription,
        invoice: createdInvoice,
      },
    });
  } catch (error: any) {
    console.error("Error updating admin payment order:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to update payment order" });
  }
};

/**
 * 11. GET /api/admin/subscriptions/reconciliation-report
 * Comprehensive Payment Integrity, Data Consistency & Transparency Audit Report
 */
export const getAdminReconciliationReport = async (req: Request, res: Response): Promise<void> => {
  try {
    await syncUnlinkedQuotaTopUps();

    const [institutions, orders, invoices, quotaTopUps] = await Promise.all([
      prisma.institution.findMany({
        include: {
          subscription: { include: { plan: true } },
          invoices: true,
          paymentOrders: true,
          quotaTopUpOrders: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.paymentOrder.findMany({
        include: { invoice: true, institution: { select: { id: true, name: true, referralCode: true } } },
        orderBy: { createdAt: "desc" },
      }),
      prisma.invoice.findMany({
        include: { paymentOrder: true, institution: { select: { id: true, name: true, referralCode: true } } },
        orderBy: { issuedAt: "desc" },
      }),
      prisma.quotaTopUpOrder.findMany({
        include: { institution: { select: { id: true, name: true, referralCode: true } } },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const paidOrders = orders.filter((o) => o.status === PaymentOrderStatus.PAID);
    const pendingOrders = orders.filter((o) => o.status === PaymentOrderStatus.PENDING);
    const failedOrders = orders.filter((o) => o.status === PaymentOrderStatus.FAILED);
    const paidInvoices = invoices.filter((i) => i.status === "PAID");

    const totalPaidOrdersAmount = paidOrders.reduce((s, o) => s + Number(o.amount || 0), 0);
    const totalPaidInvoicesAmount = paidInvoices.reduce((s, i) => s + Number(i.amount || 0), 0);

    // 1. Active subscriptions with zero payment/invoice records
    const unrecordedSubscriptions = institutions
      .filter((inst) => inst.subscription && inst.invoices.length === 0 && inst.paymentOrders.length === 0)
      .map((inst) => ({
        institutionId: inst.id,
        institutionName: inst.name,
        referralCode: inst.referralCode,
        planCode: inst.subscription?.plan?.code,
        planName: inst.subscription?.plan?.name,
        billingCycle: inst.subscription?.billingCycle,
        seatLimit: inst.subscription?.seatLimit,
        expectedAmount:
          inst.subscription?.billingCycle === "ANNUAL"
            ? inst.subscription?.plan?.priceAnnual || 0
            : inst.subscription?.plan?.priceMonthly || 0,
        status: inst.subscription?.status,
        currentPeriodStart: inst.subscription?.currentPeriodStart,
        currentPeriodEnd: inst.subscription?.currentPeriodEnd,
      }));

    // 2. Paid orders missing a linked Invoice
    const paidOrdersWithoutInvoice = paidOrders
      .filter((o) => o.institutionId && !o.invoice)
      .map((o) => ({
        id: o.id,
        orderId: o.orderId,
        paymentId: o.paymentId,
        institutionId: o.institutionId,
        institutionName: o.institution?.name || "Unknown",
        amount: o.amount,
        gateway: o.gateway,
        createdAt: o.createdAt,
      }));

    // 3. Invoices missing a linked PaymentOrder
    const invoicesWithoutOrder = invoices
      .filter((i) => !i.paymentOrderId)
      .map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        institutionId: i.institutionId,
        institutionName: i.institution?.name || "Unknown",
        amount: i.amount,
        status: i.status,
        issuedAt: i.issuedAt,
      }));

    // 4. Pending orders awaiting completion/verification
    const pendingTopUpsAndOrders = pendingOrders.map((o) => ({
      id: o.id,
      orderId: o.orderId,
      institutionId: o.institutionId,
      institutionName: o.institution?.name || "Student / Direct",
      type: (o.metadata as any)?.type || "SUBSCRIPTION",
      description: (o.metadata as any)?.planName || (o.metadata as any)?.testTitle || "Checkout Order",
      amount: o.amount,
      createdAt: o.createdAt,
    }));

    const issuesCount =
      unrecordedSubscriptions.length + paidOrdersWithoutInvoice.length + invoicesWithoutOrder.length;

    res.status(200).json({
      success: true,
      data: {
        generatedAt: new Date().toISOString(),
        integrityStatus: issuesCount === 0 ? "HEALTHY" : "NEEDS_RECONCILIATION",
        issuesCount,
        summary: {
          totalInstitutions: institutions.length,
          totalOrders: orders.length,
          paidOrdersCount: paidOrders.length,
          pendingOrdersCount: pendingOrders.length,
          failedOrdersCount: failedOrders.length,
          totalInvoices: invoices.length,
          paidInvoicesCount: paidInvoices.length,
          totalQuotaTopUps: quotaTopUps.length,
          totalPaidOrdersAmount,
          totalPaidInvoicesAmount,
          ledgerVariance: Math.round((totalPaidOrdersAmount - totalPaidInvoicesAmount) * 100) / 100,
        },
        anomalies: {
          unrecordedSubscriptions,
          paidOrdersWithoutInvoice,
          invoicesWithoutOrder,
          pendingTopUpsAndOrders,
        },
      },
    });
  } catch (error: any) {
    console.error("Error generating reconciliation report:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to generate reconciliation report" });
  }
};

/**
 * 12. POST /api/admin/subscriptions/reconcile
 * Automatically repair missing PaymentOrder <-> Invoice links and backfill baseline records for unrecorded active subscriptions
 */
export const reconcileSubscriptionsAndPayments = async (req: Request, res: Response): Promise<void> => {
  try {
    const { includeUnrecordedSubscriptions = true } = req.body || {};
    let syncedTopUps = 0;
    let linkedInvoices = 0;
    let createdInvoicesForPaidOrders = 0;
    let recordedBaselineSubscriptions = 0;

    // 1. Sync unlinked QuotaTopUpOrders
    const unlinkedTopUps = await prisma.quotaTopUpOrder.findMany({
      where: { paymentOrderId: null },
    });
    for (const topUp of unlinkedTopUps) {
      const existingPo = await prisma.paymentOrder.findUnique({ where: { orderId: topUp.orderId } });
      const po = existingPo
        ? existingPo
        : await prisma.paymentOrder.create({
            data: {
              orderId: topUp.orderId,
              institutionId: topUp.institutionId,
              amount: topUp.amount,
              currency: topUp.currency,
              gateway: PaymentGateway.RAZORPAY,
              status: topUp.status,
              paymentId: topUp.paymentId,
              signature: topUp.signature,
              createdAt: topUp.createdAt,
              metadata: {
                type: "QUOTA_TOPUP",
                seatsPurchased: topUp.seatsPurchased,
                ratePerSeat: Math.round((topUp.amount / (topUp.seatsPurchased || 1)) * 100) / 100,
                planName: `Student Quota Top-Up (+${topUp.seatsPurchased} Seats)`,
                billingCycle: "ONE_TIME_TOPUP",
                quotaTopUpOrderId: topUp.id,
              },
            },
          });
      await prisma.quotaTopUpOrder.update({
        where: { id: topUp.id },
        data: { paymentOrderId: po.id },
      });
      syncedTopUps++;
    }

    // 2. Link orphaned Invoices (missing paymentOrderId) to a matching PaymentOrder or create a MANUAL PaymentOrder
    const unlinkedInvoices = await prisma.invoice.findMany({
      where: { paymentOrderId: null },
      include: { institution: { include: { subscription: { include: { plan: true } } } } },
    });
    for (const inv of unlinkedInvoices) {
      const existingPo = inv.orderId
        ? await prisma.paymentOrder.findUnique({ where: { orderId: inv.orderId } })
        : null;

      if (existingPo) {
        await prisma.invoice.update({
          where: { id: inv.id },
          data: {
            paymentOrderId: existingPo.id,
            orderId: existingPo.orderId,
            paymentId: existingPo.paymentId || inv.paymentId,
          },
        });
      } else {
        const suffix = Math.floor(100000 + Math.random() * 900000);
        const orderId = inv.orderId || `ORD-SYNC-${Date.now().toString().slice(-6)}-${suffix}`;
        const paymentId =
          inv.paymentId || (inv.status === "PAID" ? `PAY-SYNC-${Date.now().toString().slice(-6)}-${suffix}` : null);
        const po = await prisma.paymentOrder.create({
          data: {
            orderId,
            institutionId: inv.institutionId,
            amount: inv.amount,
            currency: inv.currency,
            gateway: PaymentGateway.MANUAL,
            status: inv.status === "PAID" ? PaymentOrderStatus.PAID : PaymentOrderStatus.PENDING,
            paymentId,
            createdAt: inv.issuedAt,
            metadata: {
              type: inv.type || "SUBSCRIPTION",
              planName: inv.institution?.subscription?.plan?.name || "Subscription Plan",
              planCode: inv.institution?.subscription?.plan?.code,
              billingCycle: inv.institution?.subscription?.billingCycle || "ANNUAL",
              reconciledFromInvoice: inv.invoiceNumber,
            },
          },
        });
        await prisma.invoice.update({
          where: { id: inv.id },
          data: {
            paymentOrderId: po.id,
            orderId,
            paymentId,
          },
        });
      }
      linkedInvoices++;
    }

    // 3. Create missing Invoices for PAID institutional PaymentOrders
    const paidOrdersWithoutInv = await prisma.paymentOrder.findMany({
      where: {
        institutionId: { not: null },
        status: PaymentOrderStatus.PAID,
        invoice: null,
      },
      include: { institution: { include: { subscription: { include: { plan: true } } } } },
    });
    for (const po of paidOrdersWithoutInv) {
      if (!po.institutionId) continue;
      const meta = (po.metadata as any) || {};
      const isTopUp = meta.type === "QUOTA_TOPUP";
      const suffix = Math.floor(100000 + Math.random() * 900000);
      await prisma.invoice.create({
        data: {
          invoiceNumber: isTopUp ? `INV-TOPUP-SYNC-${suffix}` : `INV-SYNC-${suffix}`,
          institutionId: po.institutionId,
          subscriptionId: po.institution?.subscription?.id || null,
          paymentOrderId: po.id,
          orderId: po.orderId,
          paymentId: po.paymentId,
          type: meta.type || "SUBSCRIPTION",
          description: meta.planName || "Reconciled Payment Invoice",
          metadata: meta,
          amount: po.amount,
          currency: po.currency,
          status: "PAID",
          paidAt: po.updatedAt || po.createdAt,
        },
      });
      createdInvoicesForPaidOrders++;
    }

    // 4. Record baseline PaymentOrder + Invoice for active subscriptions with zero records
    if (includeUnrecordedSubscriptions) {
      const unrecordedInsts = await prisma.institution.findMany({
        where: {
          subscription: { isNot: null },
          invoices: { none: {} },
          paymentOrders: { none: {} },
        },
        include: { subscription: { include: { plan: true } } },
      });

      for (const inst of unrecordedInsts) {
        const sub = inst.subscription;
        if (!sub) continue;
        const plan = sub.plan;
        const amount =
          sub.billingCycle === "ANNUAL" ? plan?.priceAnnual || 0 : plan?.priceMonthly || 0;
        const suffix = Math.floor(100000 + Math.random() * 900000);
        const orderId = `ORD-BASE-${Date.now().toString().slice(-6)}-${suffix}`;
        const paymentId = `PAY-BASE-${Date.now().toString().slice(-6)}-${suffix}`;
        const meta = {
          type: "SUBSCRIPTION",
          planCode: plan?.code,
          planId: sub.planId,
          planName: plan?.name || "Standard Plan",
          billingCycle: sub.billingCycle,
          maxStudents: sub.seatLimit,
          reconciledBaseline: true,
        };

        await prisma.$transaction(async (tx) => {
          const po = await tx.paymentOrder.create({
            data: {
              orderId,
              institutionId: inst.id,
              amount,
              currency: "INR",
              gateway: PaymentGateway.MANUAL,
              status: PaymentOrderStatus.PAID,
              paymentId,
              createdAt: sub.currentPeriodStart || sub.createdAt,
              metadata: meta,
            },
          });

          await tx.invoice.create({
            data: {
              invoiceNumber: `INV-KYP-${suffix}`,
              institutionId: inst.id,
              subscriptionId: sub.id,
              paymentOrderId: po.id,
              orderId,
              paymentId,
              type: "SUBSCRIPTION",
              description: `${plan?.name || "Subscription"} (${sub.billingCycle}) - Reconciled Baseline`,
              metadata: meta,
              amount,
              currency: "INR",
              status: "PAID",
              issuedAt: sub.currentPeriodStart || sub.createdAt,
              paidAt: sub.currentPeriodStart || sub.createdAt,
            },
          });
        });

        recordedBaselineSubscriptions++;
      }
    }

    res.status(200).json({
      success: true,
      message: "Reconciliation completed successfully.",
      data: {
        syncedTopUps,
        linkedInvoices,
        createdInvoicesForPaidOrders,
        recordedBaselineSubscriptions,
      },
    });
  } catch (error: any) {
    console.error("Error reconciling subscriptions and payments:", error);
    res.status(500).json({ success: false, message: error?.message || "Reconciliation failed" });
  }
};

/**
 * 13. GET /api/admin/subscriptions/quota-packs
 * List all configured Student Quota Top-Up Packs (active & inactive)
 */
export const getAdminQuotaPacks = async (req: Request, res: Response): Promise<void> => {
  try {
    await ensureDefaultQuotaPacks();
    const packs = await prisma.quotaTopUpPack.findMany({
      orderBy: [{ order: "asc" }, { seats: "asc" }],
    });

    res.status(200).json({
      success: true,
      data: packs.map((p) => ({
        ...p,
        perSeat: Math.round((p.price / (p.seats || 1)) * 100) / 100,
      })),
    });
  } catch (error: any) {
    console.error("Error fetching admin quota packs:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to fetch quota packs" });
  }
};

/**
 * 14. POST /api/admin/subscriptions/quota-packs
 * Create a new Student Quota Top-Up Pack
 */
export const createAdminQuotaPack = async (req: Request, res: Response): Promise<void> => {
  try {
    const { seats, price, badgeText, description, order = 0, isActive = true } = req.body;
    const seatsNum = Number(seats);
    const priceNum = Number(price);

    if (!seatsNum || seatsNum < 1 || !priceNum || priceNum <= 0) {
      res.status(400).json({ success: false, message: "Valid positive seats count and price are required." });
      return;
    }

    const existing = await prisma.quotaTopUpPack.findUnique({ where: { seats: seatsNum } });
    if (existing) {
      res.status(409).json({ success: false, message: `A quota pack for ${seatsNum} seats already exists.` });
      return;
    }

    const pack = await prisma.quotaTopUpPack.create({
      data: {
        seats: seatsNum,
        price: priceNum,
        badgeText: badgeText ? String(badgeText).trim() : null,
        description: description ? String(description).trim() : null,
        order: Number(order) || 0,
        isActive: Boolean(isActive),
      },
    });

    res.status(201).json({
      success: true,
      message: `Quota pack (+${pack.seats} seats) created successfully.`,
      data: { ...pack, perSeat: Math.round((pack.price / pack.seats) * 100) / 100 },
    });
  } catch (error: any) {
    console.error("Error creating quota pack:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to create quota pack" });
  }
};

/**
 * 15. PUT /api/admin/subscriptions/quota-packs/:id
 * Update an existing Student Quota Top-Up Pack
 */
export const updateAdminQuotaPack = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const { seats, price, badgeText, description, order, isActive } = req.body;

    const existing = await prisma.quotaTopUpPack.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ success: false, message: "Quota pack not found" });
      return;
    }

    const seatsNum = seats !== undefined ? Number(seats) : existing.seats;
    const priceNum = price !== undefined ? Number(price) : existing.price;

    if (seatsNum < 1 || priceNum <= 0) {
      res.status(400).json({ success: false, message: "Seats and price must be positive values." });
      return;
    }

    if (seatsNum !== existing.seats) {
      const conflict = await prisma.quotaTopUpPack.findUnique({ where: { seats: seatsNum } });
      if (conflict && conflict.id !== id) {
        res.status(409).json({ success: false, message: `Another quota pack for ${seatsNum} seats already exists.` });
        return;
      }
    }

    const updated = await prisma.quotaTopUpPack.update({
      where: { id },
      data: {
        seats: seatsNum,
        price: priceNum,
        ...(badgeText !== undefined && { badgeText: badgeText ? String(badgeText).trim() : null }),
        ...(description !== undefined && { description: description ? String(description).trim() : null }),
        ...(order !== undefined && { order: Number(order) || 0 }),
        ...(isActive !== undefined && { isActive: Boolean(isActive) }),
      },
    });

    res.status(200).json({
      success: true,
      message: `Quota pack (+${updated.seats} seats) updated successfully.`,
      data: { ...updated, perSeat: Math.round((updated.price / updated.seats) * 100) / 100 },
    });
  } catch (error: any) {
    console.error("Error updating quota pack:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to update quota pack" });
  }
};

/**
 * 16. DELETE /api/admin/subscriptions/quota-packs/:id
 * Delete a Student Quota Top-Up Pack
 */
export const deleteAdminQuotaPack = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    await prisma.quotaTopUpPack.delete({ where: { id } });
    res.status(200).json({ success: true, message: "Quota pack deleted successfully." });
  } catch (error: any) {
    console.error("Error deleting quota pack:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to delete quota pack" });
  }
};

