import prisma from "./prisma.js";

export const DEFAULT_INDIVIDUAL_PACKAGES = [
  {
    code: "STARTER_2",
    name: "Starter 2-Test Pack",
    badgeText: "Starter",
    description: "Ideal for students wanting to explore 2 core psychometric or stream assessments.",
    price: 799,
    originalPrice: 998,
    validityDays: 180,
    testLimit: 2,
    includesCounseling: false,
    counselingSessions: 0,
    features: [
      "Unlock any 2 Paid Psychometric Tests",
      "Instant Automated PDF Career Reports",
      "Stream & Aptitude Score Breakdown",
      "180 Days Validity",
    ],
    isFeatured: false,
    order: 1,
    isActive: true,
  },
  {
    code: "CAREER_PRO",
    name: "Career Pro Pack",
    badgeText: "Most Popular",
    description: "5 assessments plus 1 dedicated 1-on-1 career counseling session.",
    price: 1799,
    originalPrice: 2495,
    validityDays: 365,
    testLimit: 5,
    includesCounseling: true,
    counselingSessions: 1,
    features: [
      "Unlock any 5 Paid Psychometric Tests",
      "1 Dedicated 1-on-1 Career Counseling Session",
      "Instant Personalized PDF Career Reports",
      "365 Days Validity",
      "Priority Email Support",
    ],
    isFeatured: true,
    order: 2,
    isActive: true,
  },
  {
    code: "PREMIUM_MENTOR",
    name: "Complete Mentorship",
    badgeText: "Upgraded",
    description: "Unlimited assessments with 3 expert counseling sessions and roadmap review.",
    price: 2999,
    originalPrice: 4499,
    validityDays: 365,
    testLimit: -1,
    includesCounseling: true,
    counselingSessions: 3,
    features: [
      "Unlimited Paid Psychometric Assessments",
      "3 Dedicated 1-on-1 Career Counseling Sessions",
      "Detailed Stream & Career Roadmap Review",
      "365 Days Validity",
      "Priority Counselor Scheduling",
    ],
    isFeatured: false,
    order: 3,
    isActive: true,
  },
];

export async function ensureDefaultIndividualPackages(): Promise<void> {
  const count = await prisma.individualPackage.count({ where: { isDeleted: false } });
  if (count > 0) return;

  for (const pkg of DEFAULT_INDIVIDUAL_PACKAGES) {
    await prisma.individualPackage.upsert({
      where: { code: pkg.code },
      update: {},
      create: pkg,
    });
  }
}

export async function getActiveUserPackage(userId: string) {
  const now = new Date();
  const subs = await prisma.userPackageSubscription.findMany({
    where: {
      userId,
      status: "ACTIVE",
      expiresAt: { gt: now },
    },
    include: {
      package: true,
    },
    orderBy: { createdAt: "desc" },
  });

  // Prefer a subscription that still has remaining tests or counseling
  return (
    subs.find((s) => s.totalTests === -1 || s.usedTests < s.totalTests) ||
    subs.find((s) => s.includesCounseling && s.usedCounseling < s.counselingSessions) ||
    subs[0] ||
    null
  );
}

/**
 * Activate a UserPackageSubscription for a PAID PaymentOrder whose metadata.type === "INDIVIDUAL_PACKAGE".
 */
export async function activateIndividualPackageFromOrder(order: {
  id: string;
  userId: string | null;
  status: string;
  metadata: any;
}) {
  if (order.status !== "PAID" || !order.userId) return null;
  const meta = (order.metadata as any) || {};
  if (meta.type !== "INDIVIDUAL_PACKAGE" || !meta.packageId) return null;

  const existing = await prisma.userPackageSubscription.findUnique({
    where: { paymentOrderId: order.id },
  });
  if (existing) return existing;

  const pkg = await prisma.individualPackage.findUnique({
    where: { id: String(meta.packageId) },
  });
  if (!pkg) return null;

  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + (pkg.validityDays || 365));

  return prisma.userPackageSubscription.create({
    data: {
      userId: order.userId,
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
  });
}

/**
 * Sync any PAID individual-package PaymentOrders that don't yet have a UserPackageSubscription.
 */
export async function syncUnlinkedIndividualPackages(userId?: string): Promise<void> {
  const paidOrders = await prisma.paymentOrder.findMany({
    where: {
      status: "PAID",
      ...(userId ? { userId } : {}),
    },
    select: { id: true, userId: true, status: true, metadata: true },
  });

  for (const order of paidOrders) {
    const meta = (order.metadata as any) || {};
    if (meta.type === "INDIVIDUAL_PACKAGE" && meta.packageId && order.userId) {
      await activateIndividualPackageFromOrder(order);
    }
  }
}
