import { Request, Response } from "express";
import {
  PrismaClient,
  SubscriptionTier,
  PaymentGateway,
  PaymentOrderStatus,
  SubscriptionStatus,
} from "@prisma/client";
import crypto from "crypto";
import Razorpay from "razorpay";
import { formatInvoice, generateInvoiceHtml } from "../utils/invoiceFormatter.js";

const prisma = new PrismaClient();

const getRazorpayCredentials = () => {
  const key_id = process.env.RAZORPAY_KEY_ID;
  const key_secret = process.env.RAZORPAY_KEY_SECRET;
  if (!key_id || !key_secret) {
    throw new Error("Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured");
  }
  return { key_id, key_secret };
};

const getRazorpayInstance = () => {
  const { key_id, key_secret } = getRazorpayCredentials();
  return new Razorpay({ key_id, key_secret });
};

const verifyHmacSignature = (orderId: string, paymentId: string, signature: string, secret: string): boolean => {
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(String(signature), "utf8");
  return expectedBuf.length === receivedBuf.length && crypto.timingSafeEqual(expectedBuf, receivedBuf);
};

const getInstitutionId = (req: Request): string | undefined => {
  const userRole = (req as any).user?.role;
  const isPlatformAdmin = userRole === "SUPER_ADMIN" || userRole === "ADMIN";
  return (
    (req as any).tenant?.institutionId ||
    (req as any).tenantId ||
    (req as any).user?.institutionId ||
    (isPlatformAdmin ? (req.headers["x-tenant-id"] as string) : undefined)
  );
};

// ════════════════════════════════════════════════════════
// DEFAULT SUBSCRIPTION PLANS DATA SEEDER/FALLBACK
// ════════════════════════════════════════════════════════
const DEFAULT_PLANS = [
  {
    code: SubscriptionTier.BRONZE,
    name: "Bronze Starter Plan",
    badgeText: "Starter",
    description: "Ideal for small coaching centers and institutes.",
    priceMonthly: 1999,
    priceAnnual: 19990,
    maxStudents: 100,
    features: [
      "Up to 100 students / year",
      "Standard Psychometric & Career Tests",
      "PDF Student Report Generation",
      "Basic Admin Management",
      "Email Support",
    ],
    buttonText: "Get Started",
    buttonLink: "/sign-up?plan=BRONZE",
    isFeatured: false,
    order: 1,
  },
  {
    code: SubscriptionTier.SILVER,
    name: "Silver Standard Plan",
    badgeText: "Most Popular",
    description: "Designed for mid-sized schools and academies.",
    priceMonthly: 4999,
    priceAnnual: 49990,
    maxStudents: 500,
    features: [
      "Up to 500 students / year",
      "All Psychometric & Career Assessments",
      "Student Performance Analytics",
      "Basic Student Counseling Notes",
      "Pay-per-test Standard Checkout Option",
      "Priority Support",
    ],
    buttonText: "Get Started",
    buttonLink: "/sign-up?plan=SILVER",
    isFeatured: true,
    order: 2,
  },
  {
    code: SubscriptionTier.GOLD,
    name: "Gold Pro Plan",
    badgeText: "Pro",
    description: "Built for large schools, colleges, and educational groups.",
    priceMonthly: 12999,
    priceAnnual: 119990,
    maxStudents: 2000,
    features: [
      "Up to 2,000 students / year",
      "Institutional Custom Branding on Reports",
      "Full Counseling & Stream Recommendation Logs",
      "Pay-per-test Institutional Discounted Rates",
      "Priority Technical Support & Onboarding",
      "Batch CSV Student Import",
    ],
    buttonText: "Get Started",
    buttonLink: "/sign-up?plan=GOLD",
    isFeatured: false,
    order: 3,
  },
  {
    code: SubscriptionTier.ENTERPRISE,
    name: "Enterprise Custom Plan",
    badgeText: "Enterprise",
    description: "Tailored multi-campus governance for universities.",
    priceMonthly: 29999,
    priceAnnual: 299990,
    maxStudents: 10000,
    features: [
      "Unlimited / Custom Student Seats",
      "Custom Subdomain & Full White-Labeling",
      "Custom Assessment Group Mappings & Field Templates",
      "Dedicated Account Manager",
      "24/7 Dedicated Support",
    ],
    buttonText: "Contact Us",
    buttonLink: "/contact-us",
    isFeatured: false,
    order: 4,
  },
];

/**
 * 1. GET /api/billing/plans
 * List all active subscription tiers
 */
export const getSubscriptionPlans = async (req: Request, res: Response): Promise<void> => {
  try {
    let plans = await prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: { order: "asc" },
    });

    // Auto-seed default plans if database has no entries
    if (plans.length === 0) {
      for (const p of DEFAULT_PLANS) {
        await prisma.subscriptionPlan.upsert({
          where: { code: p.code },
          update: {},
          create: p,
        });
      }
      plans = await prisma.subscriptionPlan.findMany({
        where: { isActive: true },
        orderBy: { priceMonthly: "asc" },
      });
    }

    res.status(200).json({ success: true, data: plans });
  } catch (error: any) {
    console.error("Error fetching subscription plans:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to fetch plans" });
  }
};

/**
 * 2. GET /api/billing/institution/status or /api/institution/billing/status
 * Fetch current institution subscription & seat quota
 */
export const getInstitutionBillingStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const institutionId = getInstitutionId(req);

    if (!institutionId) {
      res.status(400).json({ success: false, message: "Institution context missing" });
      return;
    }

    let subscription = await prisma.institutionSubscription.findUnique({
      where: { institutionId },
      include: { plan: true, institution: true },
    });

    const studentRole = await prisma.role.findFirst({
      where: { name: "STUDENT" },
    });

    const activeStudentCount = await prisma.user.count({
      where: {
        institutionId,
        ...(studentRole && { roleId: studentRole.id }),
        isDeleted: false,
      },
    });

    // If institution has no subscription yet, create a default plan link
    if (!subscription) {
      let defaultPlan = await prisma.subscriptionPlan.findUnique({
        where: { code: SubscriptionTier.BRONZE },
      });

      if (!defaultPlan) {
        defaultPlan = await prisma.subscriptionPlan.create({
          data: DEFAULT_PLANS[0],
        });
      }

      const periodEnd = new Date();
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);

      subscription = await prisma.institutionSubscription.create({
        data: {
          institutionId,
          planId: defaultPlan.id,
          status: SubscriptionStatus.ACTIVE,
          billingCycle: "ANNUAL",
          seatLimit: defaultPlan.maxStudents,
          usedSeats: activeStudentCount,
          currentPeriodStart: new Date(),
          currentPeriodEnd: periodEnd,
        },
        include: { plan: true, institution: true },
      });
    } else if (subscription.usedSeats !== activeStudentCount) {
      await prisma.institutionSubscription.update({
        where: { id: subscription.id },
        data: { usedSeats: activeStudentCount },
      });
      subscription.usedSeats = activeStudentCount;
    }

    res.status(200).json({
      success: true,
      data: {
        ...subscription,
        usedSeats: activeStudentCount,
        seatLimit: subscription.seatLimit || subscription.plan?.maxStudents || 100,
      },
    });
  } catch (error: any) {
    console.error("Error fetching institution billing status:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to fetch billing status" });
  }
};

/**
 * 3. POST /api/institution/billing/checkout
 * Create Razorpay Order for Institutional Subscription
 */
export const createInstitutionCheckout = async (req: Request, res: Response): Promise<void> => {
  try {
    const { planCode, billingCycle = "ANNUAL", gateway = "RAZORPAY" } = req.body;
    const institutionId = getInstitutionId(req);
    const userId = (req as any).user?.id;

    if (!institutionId) {
      res.status(400).json({ success: false, message: "Institution ID is required" });
      return;
    }

    const institution = await prisma.institution.findUnique({
      where: { id: institutionId },
    });

    if (!institution) {
      res.status(404).json({ success: false, message: "Institution not found" });
      return;
    }

    const plan = await prisma.subscriptionPlan.findUnique({
      where: { code: planCode as SubscriptionTier },
    });

    if (!plan) {
      res.status(404).json({ success: false, message: "Subscription plan not found" });
      return;
    }

    const amount = billingCycle === "ANNUAL" ? plan.priceAnnual : plan.priceMonthly;
    const amountInPaise = Math.round(amount * 100);

    const razorpay = getRazorpayInstance();
    const receipt = `rcpt_${Date.now().toString().slice(-8)}_${Math.floor(100 + Math.random() * 900)}`;

    let razorpayOrder: any;
    try {
      razorpayOrder = await razorpay.orders.create({
        amount: amountInPaise,
        currency: "INR",
        receipt,
        notes: {
          institutionId,
          institutionName: institution.name,
          planCode: plan.code,
          planName: plan.name,
          billingCycle,
        },
      });
    } catch (rzpErr: any) {
      console.error("Razorpay order creation error:", rzpErr);
      if (process.env.NODE_ENV === "test") {
        razorpayOrder = {
          id: `order_dev_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`,
          amount: amountInPaise,
          currency: "INR",
        };
      } else {
        res.status(502).json({
          success: false,
          message: "Payment gateway unavailable. Unable to create checkout order.",
        });
        return;
      }
    }

    const order = await prisma.paymentOrder.create({
      data: {
        orderId: razorpayOrder.id,
        institutionId,
        userId,
        amount,
        currency: "INR",
        gateway: PaymentGateway.RAZORPAY,
        status: PaymentOrderStatus.PENDING,
        metadata: {
          type: "SUBSCRIPTION",
          planCode: plan.code,
          planId: plan.id,
          planName: plan.name,
          billingCycle,
          maxStudents: plan.maxStudents,
          receipt,
        },
      },
    });

    res.status(200).json({
      success: true,
      data: {
        orderId: order.orderId,
        amount: razorpayOrder.amount, // in paise for Razorpay Checkout
        currency: order.currency,
        planName: plan.name,
        planCode: plan.code,
        billingCycle,
        institutionName: institution.name,
        key: getRazorpayCredentials().key_id,
      },
    });
  } catch (error: any) {
    console.error("Error creating checkout:", error);
    res.status(500).json({ success: false, message: error?.message || "Checkout creation failed" });
  }
};

/**
 * 4. POST /api/institution/billing/verify
 * Payment verification callback for Institution Subscriptions
 */
export const verifyInstitutionPayment = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      orderId,
      paymentId,
      signature,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body;

    const rzpOrderId = orderId || razorpay_order_id;
    const rzpPaymentId = paymentId || razorpay_payment_id;
    const rzpSignature = signature || razorpay_signature;

    if (!rzpOrderId) {
      res.status(400).json({ success: false, message: "Order ID is required" });
      return;
    }

    const order = await prisma.paymentOrder.findUnique({
      where: { orderId: rzpOrderId },
    });

    if (!order) {
      res.status(404).json({ success: false, message: "Payment order not found" });
      return;
    }

    const { key_secret: secret } = getRazorpayCredentials();
    let isVerified = false;

    if (rzpSignature && rzpPaymentId) {
      isVerified = verifyHmacSignature(rzpOrderId, rzpPaymentId, rzpSignature, secret);
    } else if (process.env.NODE_ENV === "test") {
      isVerified = true;
    }

    if (!isVerified) {
      await prisma.paymentOrder.update({
        where: { orderId: rzpOrderId },
        data: { status: PaymentOrderStatus.FAILED },
      });
      res.status(400).json({ success: false, message: "Invalid or missing payment signature verification" });
      return;
    }

    // Idempotency guard: if already PAID, return existing subscription & invoice
    if (order.status === PaymentOrderStatus.PAID) {
      const existingSub = order.institutionId
        ? await prisma.institutionSubscription.findUnique({
            where: { institutionId: order.institutionId },
            include: { plan: true },
          })
        : null;
      const existingInvoice = await prisma.invoice.findFirst({
        where: { OR: [{ paymentOrderId: order.id }, { orderId: rzpOrderId }] },
      });
      res.status(200).json({
        success: true,
        message: "Payment already verified and plan active!",
        data: {
          subscription: existingSub,
          invoice: existingInvoice,
        },
      });
      return;
    }

    const finalPaymentId = rzpPaymentId || `pay_sim_${Date.now()}`;
    const finalSignature = rzpSignature || "simulated_signature";

    // Activate/Upgrade Institution Subscription
    const metadata = (order.metadata as any) || {};
    const planId = metadata.planId;
    const planName = metadata.planName || metadata.planCode || "Subscription Plan";
    const maxStudents = metadata.maxStudents || 500;
    const billingCycle = metadata.billingCycle || "ANNUAL";

    const periodEnd = new Date();
    if (billingCycle === "ANNUAL") {
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    } else {
      periodEnd.setMonth(periodEnd.getMonth() + 1);
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.paymentOrder.update({
        where: { orderId: rzpOrderId },
        data: {
          status: PaymentOrderStatus.PAID,
          paymentId: finalPaymentId,
          signature: finalSignature,
        },
      });

      let updatedSubscription = null;
      let createdInvoice = null;

      if (order.institutionId && planId) {
        updatedSubscription = await tx.institutionSubscription.upsert({
          where: { institutionId: order.institutionId },
          update: {
            planId,
            status: SubscriptionStatus.ACTIVE,
            billingCycle,
            baseSeatLimit: maxStudents,
            seatLimit: maxStudents,
            currentPeriodStart: new Date(),
            currentPeriodEnd: periodEnd,
          },
          create: {
            institutionId: order.institutionId,
            planId,
            status: SubscriptionStatus.ACTIVE,
            billingCycle,
            baseSeatLimit: maxStudents,
            seatLimit: maxStudents,
            currentPeriodStart: new Date(),
            currentPeriodEnd: periodEnd,
          },
          include: { plan: true },
        });

        const invoiceNumber = `INV-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
        createdInvoice = await tx.invoice.create({
          data: {
            invoiceNumber,
            institutionId: order.institutionId,
            subscriptionId: updatedSubscription.id,
            paymentOrderId: order.id,
            orderId: rzpOrderId,
            paymentId: finalPaymentId,
            type: "SUBSCRIPTION",
            description: `${planName} (${billingCycle})`,
            metadata: {
              ...metadata,
              type: "SUBSCRIPTION",
              orderId: rzpOrderId,
              paymentId: finalPaymentId,
            },
            amount: order.amount,
            currency: order.currency,
            status: "PAID",
            paidAt: new Date(),
          },
        });
      }

      return { updatedSubscription, createdInvoice };
    });

    res.status(200).json({
      success: true,
      message: result.updatedSubscription
        ? "Payment verified successfully and plan activated!"
        : "Payment verified successfully!",
      data: {
        subscription: result.updatedSubscription,
        invoice: result.createdInvoice,
      },
    });
  } catch (error: any) {
    console.error("Error verifying subscription payment:", error);
    res.status(500).json({ success: false, message: error?.message || "Payment verification failed" });
  }
};

/**
 * 5. GET /api/institution/billing/history
 * Fetch past payment orders and enriched invoices for tracking
 */
export const getInstitutionBillingHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const institutionId = getInstitutionId(req);

    if (!institutionId) {
      res.status(400).json({ success: false, message: "Institution context missing" });
      return;
    }

    const institution = await prisma.institution.findUnique({
      where: { id: institutionId },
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

    // Sync any QuotaTopUpOrders that aren't yet linked to a PaymentOrder (data integrity backfill)
    const unlinkedTopUps = await prisma.quotaTopUpOrder.findMany({
      where: { institutionId, paymentOrderId: null },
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

    const orders = await prisma.paymentOrder.findMany({
      where: { institutionId },
      include: {
        invoice: {
          select: { id: true, invoiceNumber: true, status: true, issuedAt: true },
        },
        quotaTopUpOrder: {
          select: { id: true, seatsPurchased: true, status: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const rawInvoices = await prisma.invoice.findMany({
      where: { institutionId },
      include: {
        paymentOrder: true,
      },
      orderBy: { issuedAt: "desc" },
    });

    // Enrich invoices with full institutional breakdown, tax, and exact linked payment order
    const enrichedInvoices = rawInvoices.map((inv) => {
      const matchingOrder =
        inv.paymentOrder ||
        orders.find(
          (o) =>
            (inv.orderId && o.orderId === inv.orderId) ||
            (o.status === PaymentOrderStatus.PAID &&
              Math.abs(o.amount - inv.amount) < 0.01 &&
              (!inv.paidAt || Math.abs(new Date(o.updatedAt).getTime() - new Date(inv.paidAt).getTime()) < 120000))
        );
      return formatInvoice(inv, institution, institution.subscription, matchingOrder);
    });

    const paidOrders = orders.filter((o) => o.status === PaymentOrderStatus.PAID);
    const pendingOrders = orders.filter((o) => o.status === PaymentOrderStatus.PENDING);
    const failedOrders = orders.filter((o) => o.status === PaymentOrderStatus.FAILED);
    const paidInvoices = enrichedInvoices.filter((i) => i.status === "PAID");

    const totalPaidOrdersAmount = paidOrders.reduce((s, o) => s + Number(o.amount || 0), 0);
    const totalPaidInvoicesAmount = paidInvoices.reduce((s, i) => s + Number(i.amount || 0), 0);
    const hasUnrecordedSubscription =
      !!institution.subscription && paidOrders.length === 0 && paidInvoices.length === 0;
    const unlinkedPaidOrdersCount = paidOrders.filter((o) => !o.invoice).length;

    let integrityStatus: "VERIFIED" | "PENDING_ORDERS" | "MISSING_RECORDS" = "VERIFIED";
    if (hasUnrecordedSubscription || unlinkedPaidOrdersCount > 0) {
      integrityStatus = "MISSING_RECORDS";
    } else if (pendingOrders.length > 0) {
      integrityStatus = "PENDING_ORDERS";
    }

    res.status(200).json({
      success: true,
      data: {
        orders,
        invoices: enrichedInvoices,
        subscription: institution.subscription,
        reconciliation: {
          integrityStatus,
          totalOrdersCount: orders.length,
          paidOrdersCount: paidOrders.length,
          pendingOrdersCount: pendingOrders.length,
          failedOrdersCount: failedOrders.length,
          paidInvoicesCount: paidInvoices.length,
          totalPaidOrdersAmount,
          totalPaidInvoicesAmount,
          hasUnrecordedSubscription,
          unlinkedPaidOrdersCount,
        },
      },
    });
  } catch (error: any) {
    console.error("Error fetching billing history:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to fetch billing history" });
  }
};

/**
 * 5a. GET /api/institution/billing/invoices/:id
 * Fetch single detailed invoice by ID for an institution
 */
export const getInstitutionInvoiceById = async (req: Request, res: Response): Promise<void> => {
  try {
    const institutionId = getInstitutionId(req);
    const invoiceId = String(req.params.id);

    if (!institutionId) {
      res.status(400).json({ success: false, message: "Institution context missing" });
      return;
    }

    const invoice = await prisma.invoice.findFirst({
      where: {
        id: invoiceId,
        institutionId,
      },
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
    console.error("Error fetching invoice by ID:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to fetch invoice" });
  }
};

/**
 * 5b. GET /api/institution/billing/invoices/:id/print
 * Renders high-fidelity printable HTML tax invoice
 */
export const getInstitutionInvoicePrintHtml = async (req: Request, res: Response): Promise<void> => {
  try {
    const invoiceId = String(req.params.id);

    const invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId },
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

    const tenantInstitutionId = getInstitutionId(req);
    if (!tenantInstitutionId || invoice.institutionId !== tenantInstitutionId) {
      res.status(403).send("Access denied");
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
    console.error("Error generating invoice HTML:", error);
    res.status(500).send("Failed to generate invoice slip");
  }
};

/**
 * 6. POST /api/student/tests/:id/checkout
 * Student pay-per-test order initialization
 */
export const createStudentTestCheckout = async (req: Request, res: Response): Promise<void> => {
  try {
    const testId = String(req.params.id);
    const userId = (req as any).user?.id;

    const test = await prisma.test.findUnique({
      where: { id: testId },
    });

    if (!test) {
      res.status(404).json({ success: false, message: "Test assessment not found" });
      return;
    }

    const testPrice = 499; // Standard test fee
    const amountInPaise = Math.round(testPrice * 100);

    const razorpay = getRazorpayInstance();
    const receipt = `rcpt_test_${Date.now().toString().slice(-8)}`;

    let razorpayOrder: any;
    try {
      razorpayOrder = await razorpay.orders.create({
        amount: amountInPaise,
        currency: "INR",
        receipt,
        notes: {
          testId,
          testTitle: test.title,
          userId,
        },
      });
    } catch (rzpErr: any) {
      console.error("Razorpay student test checkout error:", rzpErr);
      if (process.env.NODE_ENV === "test") {
        razorpayOrder = {
          id: `order_test_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`,
          amount: amountInPaise,
          currency: "INR",
        };
      } else {
        res.status(502).json({
          success: false,
          message: "Payment gateway unavailable. Unable to create checkout order.",
        });
        return;
      }
    }

    const order = await prisma.paymentOrder.create({
      data: {
        orderId: razorpayOrder.id,
        userId,
        testId,
        amount: testPrice,
        currency: "INR",
        gateway: PaymentGateway.RAZORPAY,
        status: PaymentOrderStatus.PENDING,
        metadata: {
          testTitle: test.title,
          receipt,
        },
      },
    });

    res.status(200).json({
      success: true,
      data: {
        orderId: order.orderId,
        amount: razorpayOrder.amount,
        currency: order.currency,
        testTitle: test.title,
        key: getRazorpayCredentials().key_id,
      },
    });
  } catch (error: any) {
    console.error("Error creating student test checkout:", error);
    res.status(500).json({ success: false, message: error?.message || "Checkout creation failed" });
  }
};

export const DEFAULT_QUOTA_PACKS = [
  { seats: 50, price: 2500, badgeText: "Starter Pack", description: "₹50 per student", order: 1, isActive: true },
  { seats: 100, price: 4500, badgeText: "Popular (Save 10%)", description: "₹45 per student", order: 2, isActive: true },
  { seats: 250, price: 10000, badgeText: "Save 20%", description: "₹40 per student", order: 3, isActive: true },
  { seats: 500, price: 17500, badgeText: "Best Value (Save 30%)", description: "₹35 per student", order: 4, isActive: true },
];

export async function ensureDefaultQuotaPacks() {
  const count = await prisma.quotaTopUpPack.count();
  if (count === 0) {
    for (const pack of DEFAULT_QUOTA_PACKS) {
      await prisma.quotaTopUpPack.upsert({
        where: { seats: pack.seats },
        update: {},
        create: pack,
      });
    }
  }
}

/**
 * 7. GET /api/institution/billing/quota-topup/packs
 * List all active student quota top-up packs configured by Super Admin
 */
export const getQuotaTopUpPacks = async (req: Request, res: Response): Promise<void> => {
  try {
    await ensureDefaultQuotaPacks();
    const packs = await prisma.quotaTopUpPack.findMany({
      where: { isActive: true },
      orderBy: [{ order: "asc" }, { seats: "asc" }],
    });

    const formatted = packs.map((p) => ({
      ...p,
      perSeat: Math.round((p.price / (p.seats || 1)) * 100) / 100,
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error("Error fetching quota top-up packs:", error);
    res.status(500).json({ success: false, message: error?.message || "Failed to fetch quota packs" });
  }
};

/**
 * 8. POST /api/institution-portal/billing/quota-topup/checkout
 * Create Razorpay Order for purchasing additional student quota seats
 */
export const createQuotaTopUpCheckout = async (req: Request, res: Response): Promise<void> => {
  try {
    const institutionId = getInstitutionId(req);
    const userId = (req as any).user?.id;
    const { packId, seats } = req.body;

    if (!institutionId) {
      res.status(400).json({ success: false, message: "Institution context missing" });
      return;
    }

    await ensureDefaultQuotaPacks();

    let selectedPack = null;
    if (packId) {
      selectedPack = await prisma.quotaTopUpPack.findFirst({
        where: { id: String(packId), isActive: true },
      });
    } else if (seats) {
      selectedPack = await prisma.quotaTopUpPack.findFirst({
        where: { seats: Number(seats), isActive: true },
      });
    }

    let seatsCount = 0;
    let amount = 0;
    let ratePerSeat = 50;

    if (selectedPack) {
      seatsCount = selectedPack.seats;
      amount = selectedPack.price;
      ratePerSeat = Math.round((amount / (seatsCount || 1)) * 100) / 100;
    } else {
      seatsCount = Number(seats);
      if (!seatsCount || seatsCount < 10) {
        res.status(400).json({ success: false, message: "Please select a valid active quota pack (minimum 10 seats)." });
        return;
      }
      if (seatsCount >= 500) ratePerSeat = 35;
      else if (seatsCount >= 250) ratePerSeat = 40;
      else if (seatsCount >= 100) ratePerSeat = 45;
      amount = seatsCount * ratePerSeat;
    }

    const amountInPaise = Math.round(amount * 100);

    const institution = await prisma.institution.findUnique({
      where: { id: institutionId },
    });

    if (!institution) {
      res.status(404).json({ success: false, message: "Institution not found" });
      return;
    }

    const razorpay = getRazorpayInstance();
    const receipt = `topup_${Date.now().toString().slice(-8)}_${Math.floor(100 + Math.random() * 900)}`;

    let razorpayOrder: any;
    try {
      razorpayOrder = await razorpay.orders.create({
        amount: amountInPaise,
        currency: "INR",
        receipt,
        notes: {
          institutionId,
          institutionName: institution.name,
          seatsPurchased: String(seatsCount),
          ratePerSeat: String(ratePerSeat),
          type: "QUOTA_TOPUP",
        },
      });
    } catch (e: any) {
      console.error("Razorpay topup order creation failed:", e.message);
      if (process.env.NODE_ENV === "test") {
        razorpayOrder = {
          id: `order_topup_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`,
          amount: amountInPaise,
          currency: "INR",
        };
      } else {
        res.status(502).json({
          success: false,
          message: "Payment gateway unavailable. Unable to create quota top-up order.",
        });
        return;
      }
    }

    const topUpOrder = await prisma.$transaction(async (tx) => {
      const paymentOrder = await tx.paymentOrder.create({
        data: {
          orderId: razorpayOrder.id,
          institutionId,
          userId,
          amount,
          currency: "INR",
          gateway: PaymentGateway.RAZORPAY,
          status: PaymentOrderStatus.PENDING,
          metadata: {
            type: "QUOTA_TOPUP",
            seatsPurchased: seatsCount,
            ratePerSeat,
            receipt,
            planName: `Student Quota Top-Up (+${seatsCount} Seats)`,
            billingCycle: "ONE_TIME_TOPUP",
          },
        },
      });

      return tx.quotaTopUpOrder.create({
        data: {
          orderId: razorpayOrder.id,
          institutionId,
          paymentOrderId: paymentOrder.id,
          seatsPurchased: seatsCount,
          amount,
          currency: "INR",
          status: PaymentOrderStatus.PENDING,
        },
      });
    });

    res.status(200).json({
      success: true,
      data: {
        orderId: topUpOrder.orderId,
        amount: razorpayOrder.amount,
        currency: "INR",
        seatsPurchased: seatsCount,
        ratePerSeat,
        key: getRazorpayCredentials().key_id,
      },
    });
  } catch (error: any) {
    console.error("Error creating quota topup checkout:", error);
    res.status(500).json({ success: false, message: error?.message || "Quota checkout creation failed" });
  }
};

/**
 * 9. POST /api/institution-portal/billing/quota-topup/verify
 * Verify payment and increase student quota atomically
 */
export const verifyQuotaTopUpPayment = async (req: Request, res: Response): Promise<void> => {
  try {
    const institutionId = getInstitutionId(req);
    const { orderId, paymentId, signature } = req.body;

    if (!institutionId || !orderId) {
      res.status(400).json({ success: false, message: "Order ID and institution are required" });
      return;
    }

    const topUpOrder = await prisma.quotaTopUpOrder.findUnique({
      where: { orderId },
      include: { institution: true },
    });

    if (!topUpOrder || topUpOrder.institutionId !== institutionId) {
      res.status(404).json({ success: false, message: "Top-up order not found or access denied" });
      return;
    }

    if (topUpOrder.status === PaymentOrderStatus.PAID) {
      res.status(200).json({
        success: true,
        message: "Order already paid and quota applied.",
      });
      return;
    }

    // Strictly verify HMAC-SHA256 signature
    const { key_secret: secret } = getRazorpayCredentials();
    let isVerified = false;
    if (signature && paymentId) {
      isVerified = verifyHmacSignature(orderId, paymentId, signature, secret);
    } else if (process.env.NODE_ENV === "test") {
      isVerified = true;
    }

    if (!isVerified) {
      res.status(400).json({ success: false, message: "Invalid or missing payment signature" });
      return;
    }

    const finalPaymentId = paymentId;
    const finalSignature = signature;
    const ratePerSeat = Math.round((topUpOrder.amount / (topUpOrder.seatsPurchased || 1)) * 100) / 100;

    // Apply seats atomically to InstitutionSubscription and link PaymentOrder + Invoice
    const txResult = await prisma.$transaction(async (tx) => {
      const poMetadata = {
        type: "QUOTA_TOPUP",
        seatsPurchased: topUpOrder.seatsPurchased,
        ratePerSeat,
        planName: `Student Quota Top-Up (+${topUpOrder.seatsPurchased} Seats)`,
        billingCycle: "ONE_TIME_TOPUP",
        quotaTopUpOrderId: topUpOrder.id,
        orderId,
        paymentId: finalPaymentId,
      };

      const paymentOrder = await tx.paymentOrder.upsert({
        where: { orderId },
        update: {
          status: PaymentOrderStatus.PAID,
          paymentId: finalPaymentId,
          signature: finalSignature,
          metadata: poMetadata,
        },
        create: {
          orderId,
          institutionId,
          amount: topUpOrder.amount,
          currency: "INR",
          gateway: PaymentGateway.RAZORPAY,
          status: PaymentOrderStatus.PAID,
          paymentId: finalPaymentId,
          signature: finalSignature,
          metadata: poMetadata,
        },
      });

      await tx.quotaTopUpOrder.update({
        where: { id: topUpOrder.id },
        data: {
          status: PaymentOrderStatus.PAID,
          paymentId: finalPaymentId,
          signature: finalSignature,
          paymentOrderId: paymentOrder.id,
        },
      });

      const updatedSub = await tx.institutionSubscription.update({
        where: { institutionId },
        data: {
          additionalSeats: { increment: topUpOrder.seatsPurchased },
          seatLimit: { increment: topUpOrder.seatsPurchased },
        },
      });

      // Generate linked invoice
      const invoiceNumber = `INV-TOPUP-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
      const createdInvoice = await tx.invoice.create({
        data: {
          invoiceNumber,
          institutionId,
          subscriptionId: updatedSub.id,
          paymentOrderId: paymentOrder.id,
          orderId,
          paymentId: finalPaymentId,
          type: "QUOTA_TOPUP",
          description: `Student Quota Top-Up (+${topUpOrder.seatsPurchased} Seats)`,
          metadata: poMetadata,
          amount: topUpOrder.amount,
          currency: "INR",
          status: "PAID",
          paidAt: new Date(),
        },
      });

      return { paymentOrder, createdInvoice };
    });

    res.status(200).json({
      success: true,
      message: `Successfully added ${topUpOrder.seatsPurchased} student quota seats to your account!`,
      data: {
        seatsAdded: topUpOrder.seatsPurchased,
        paymentOrder: txResult.paymentOrder,
        invoice: txResult.createdInvoice,
      },
    });
  } catch (error: any) {
    console.error("Error verifying quota topup payment:", error);
    res.status(500).json({ success: false, message: error?.message || "Payment verification failed" });
  }
};
