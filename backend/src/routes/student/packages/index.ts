import { Router, Request, Response } from "express";
import crypto from "crypto";
import Razorpay from "razorpay";
import { PaymentGateway, PaymentOrderStatus } from "@prisma/client";
import prisma from "../../../lib/prisma.js";
import catchAsync from "../../../utils/catchAsync.js";
import ApiResponse from "../../../utils/ApiResponse.js";
import { ApiError } from "../../../utils/ApiError.js";
import { getActiveUserPackage, syncUnlinkedIndividualPackages } from "../../../lib/individualPackages.js";

const router = Router();

// GET /api/student/packages/my
router.get(
  "/my",
  catchAsync(async (req: Request, res: Response) => {
    const userId = req.user!.id;
    await syncUnlinkedIndividualPackages(userId);

    const [activePackage, subscriptions, counselingRequests] = await Promise.all([
      getActiveUserPackage(userId),
      prisma.userPackageSubscription.findMany({
        where: { userId },
        include: { package: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.counselingRequest.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    res.json(
      ApiResponse.success({
        activePackage,
        subscriptions,
        counselingRequests,
      })
    );
  })
);

// POST /api/student/packages/:packageId/checkout
router.post(
  "/:packageId/checkout",
  catchAsync(async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const packageId = String(req.params.packageId);

    const pkg = await prisma.individualPackage.findFirst({
      where: { id: packageId, isActive: true, isDeleted: false },
    });

    if (!pkg) {
      throw ApiError.notFound("Individual package not found or inactive");
    }

    // If free promotional package, activate immediately
    if (pkg.price <= 0) {
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + (pkg.validityDays || 365));

      const sub = await prisma.userPackageSubscription.create({
        data: {
          userId,
          packageId: pkg.id,
          status: "ACTIVE",
          totalTests: pkg.testLimit,
          usedTests: 0,
          unlockedTestIds: [],
          includesCounseling: pkg.includesCounseling,
          counselingSessions: pkg.counselingSessions,
          usedCounseling: 0,
          expiresAt,
        },
        include: { package: true },
      });

      res.json(
        ApiResponse.success({
          isFree: true,
          subscription: sub,
        })
      );
      return;
    }

    const key_id = process.env.RAZORPAY_KEY_ID;
    const key_secret = process.env.RAZORPAY_KEY_SECRET;
    if (!key_id || !key_secret) {
      throw ApiError.internal("Payment gateway is not configured on the server");
    }

    const amountInPaise = Math.round(pkg.price * 100);
    const receipt = `rcpt_pkg_${Date.now().toString().slice(-8)}`;

    let razorpayOrder: any;
    try {
      const razorpay = new Razorpay({ key_id, key_secret });
      razorpayOrder = await razorpay.orders.create({
        amount: amountInPaise,
        currency: "INR",
        receipt,
        notes: {
          type: "INDIVIDUAL_PACKAGE",
          packageId: pkg.id,
          packageCode: pkg.code,
          userId,
        },
      });
    } catch (err: any) {
      console.error("Razorpay package order error:", err);
      if (process.env.NODE_ENV === "test") {
        razorpayOrder = {
          id: `order_pkg_test_${Date.now()}`,
          amount: amountInPaise,
          currency: "INR",
        };
      } else {
        throw ApiError.internal("Payment gateway unavailable. Unable to create package checkout.");
      }
    }

    const order = await prisma.paymentOrder.create({
      data: {
        orderId: razorpayOrder.id,
        userId,
        amount: pkg.price,
        currency: "INR",
        gateway: PaymentGateway.RAZORPAY,
        status: PaymentOrderStatus.PENDING,
        metadata: {
          type: "INDIVIDUAL_PACKAGE",
          packageId: pkg.id,
          packageCode: pkg.code,
          packageName: pkg.name,
          receipt,
        },
      },
    });

    res.json(
      ApiResponse.success({
        isFree: false,
        orderId: order.orderId,
        amount: razorpayOrder.amount,
        currency: order.currency,
        packageName: pkg.name,
        price: pkg.price,
        key: key_id,
      })
    );
  })
);

// POST /api/student/packages/:packageId/verify
router.post(
  "/:packageId/verify",
  catchAsync(async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const packageId = String(req.params.packageId);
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
      throw ApiError.badRequest("Order ID is required");
    }

    const order = await prisma.paymentOrder.findFirst({
      where: { orderId: rzpOrderId, userId },
    });

    if (!order) {
      throw ApiError.notFound("Payment order not found");
    }

    const key_secret = process.env.RAZORPAY_KEY_SECRET;
    if (!key_secret) {
      throw ApiError.internal("Payment gateway is not configured on the server");
    }

    let isVerified = false;
    if (rzpSignature && rzpPaymentId) {
      const expectedSignature = crypto
        .createHmac("sha256", key_secret)
        .update(`${rzpOrderId}|${rzpPaymentId}`)
        .digest("hex");
      const expectedBuf = Buffer.from(expectedSignature, "utf8");
      const receivedBuf = Buffer.from(String(rzpSignature), "utf8");
      isVerified =
        expectedBuf.length === receivedBuf.length &&
        crypto.timingSafeEqual(expectedBuf, receivedBuf);
    } else if (process.env.NODE_ENV === "test") {
      isVerified = true;
    }

    if (!isVerified) {
      await prisma.paymentOrder.update({
        where: { id: order.id },
        data: { status: PaymentOrderStatus.FAILED },
      });
      throw ApiError.forbidden("Payment signature verification failed");
    }

    const pkg = await prisma.individualPackage.findUnique({ where: { id: packageId } });
    if (!pkg) {
      throw ApiError.notFound("Package not found");
    }

    const subscription = await prisma.$transaction(async (tx) => {
      await tx.paymentOrder.update({
        where: { id: order.id },
        data: {
          status: PaymentOrderStatus.PAID,
          paymentId: rzpPaymentId || order.paymentId,
          signature: rzpSignature || order.signature,
        },
      });

      const existingSub = await tx.userPackageSubscription.findUnique({
        where: { paymentOrderId: order.id },
        include: { package: true },
      });
      if (existingSub) return existingSub;

      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + (pkg.validityDays || 365));

      return tx.userPackageSubscription.create({
        data: {
          userId,
          packageId: pkg.id,
          paymentOrderId: order.id,
          status: "ACTIVE",
          totalTests: pkg.testLimit,
          usedTests: 0,
          unlockedTestIds: [],
          includesCounseling: pkg.includesCounseling,
          counselingSessions: pkg.counselingSessions,
          usedCounseling: 0,
          expiresAt,
        },
        include: { package: true },
      });
    });

    res.json(
      ApiResponse.success(
        { subscription },
        `Package "${pkg.name}" activated successfully!`
      )
    );
  })
);

// POST /api/student/packages/counseling-request
router.post(
  "/counseling-request",
  catchAsync(async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const { preferredTopic, notes, preferredDate } = req.body;

    if (!preferredTopic || !String(preferredTopic).trim()) {
      throw ApiError.badRequest("Please provide a topic for your counseling session");
    }

    const now = new Date();
    const subs = await prisma.userPackageSubscription.findMany({
      where: {
        userId,
        status: "ACTIVE",
        expiresAt: { gt: now },
        includesCounseling: true,
      },
      orderBy: { createdAt: "desc" },
    });

    const eligibleSub = subs.find((s) => s.usedCounseling < s.counselingSessions);
    if (!eligibleSub) {
      throw ApiError.forbidden(
        "Your current plan does not have remaining counseling sessions. Please upgrade your package."
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { institutionId: true },
    });

    const requestRecord = await prisma.$transaction(async (tx) => {
      await tx.userPackageSubscription.update({
        where: { id: eligibleSub.id },
        data: { usedCounseling: { increment: 1 } },
      });

      return tx.counselingRequest.create({
        data: {
          userId,
          subscriptionId: eligibleSub.id,
          institutionId: user?.institutionId || null,
          preferredTopic: String(preferredTopic).trim(),
          notes: notes ? String(notes).trim() : null,
          preferredDate: preferredDate ? new Date(preferredDate) : null,
          status: "SCHEDULED",
        },
      });
    });

    res.status(201).json(
      ApiResponse.success(
        requestRecord,
        "Counseling session requested successfully! Our counselor will reach out soon."
      )
    );
  })
);

export default router;
