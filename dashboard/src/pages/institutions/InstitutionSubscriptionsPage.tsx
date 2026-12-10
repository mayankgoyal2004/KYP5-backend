import { useState, useEffect } from "react";
import { MainLayout } from "@/components/layout/MainLayout";
import { QuotaTopUpPacksSection } from "@/components/pricing/QuotaTopUpPacksSection";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Building2,
  CreditCard,
  Users,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Clock,
  Sparkles,
  ArrowUpRight,
  TrendingUp,
  RefreshCw,
  Search,
  MoreVertical,
  Calendar,
  DollarSign,
  FileText,
  Plus,
  CheckCircle2,
  XCircle,
  PauseCircle,
  PlayCircle,
  HelpCircle,
  Edit3,
  Copy,
  Check,
  ExternalLink,
  Printer,
  Trash2,
  Eye,
} from "lucide-react";
import { format } from "date-fns";
import api from "@/lib/api";
import { TokenStorage } from "@/lib/auth";
import { toast } from "sonner";

const openAdminInvoicePrintSlip = async (invoiceId?: string) => {
  if (!invoiceId) return;
  try {
    const res = await api.get(`/admin/subscriptions/invoices/${invoiceId}/print`, {
      responseType: "text",
    });
    const blobUrl = URL.createObjectURL(new Blob([res.data], { type: "text/html" }));
    window.open(blobUrl, "_blank");
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } catch (err: any) {
    toast.error(err?.response?.data?.message || "Failed to load printable invoice");
  }
};

interface Plan {
  id: string;
  code: "BRONZE" | "SILVER" | "GOLD" | "ENTERPRISE";
  name: string;
  priceMonthly: number;
  priceAnnual: number;
  maxStudents: number;
}

interface SubscriptionData {
  id: string;
  planId: string;
  planCode: "BRONZE" | "SILVER" | "GOLD" | "ENTERPRISE";
  planName: string;
  status: "ACTIVE" | "PAST_DUE" | "CANCELLED" | "EXPIRED" | "SUSPENDED";
  billingCycle: "MONTHLY" | "ANNUAL";
  usedSeats: number;
  seatLimit: number;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  daysRemaining: number;
  isExpiringSoon: boolean;
  isExpired: boolean;
  plan?: Plan;
}

interface InstitutionRow {
  id: string;
  name: string;
  email: string | null;
  phone1: string | null;
  logoUrl: string | null;
  referralCode: string;
  isActive: boolean;
  studentCount: number;
  invoicesCount: number;
  subscription: SubscriptionData | null;
}

interface SummaryData {
  totalInstitutions: number;
  activeSubscriptions: number;
  expiringSoonCount: number;
  suspendedCount: number;
  pastDueOrExpiredCount: number;
  totalCapacity: number;
  totalStudentsEnrolled: number;
  estimatedMRR: number;
}

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  institutionId: string;
  amount: number;
  currency: string;
  status: string;
  issuedAt: string;
  paidAt: string | null;
  institution: {
    id: string;
    name: string;
    email: string | null;
    phone1?: string | null;
    referralCode: string;
    logoUrl?: string | null;
  };
  subscription?: {
    id?: string;
    planId?: string;
    planCode?: string;
    planName?: string;
    billingCycle?: string;
    seatLimit?: number;
    currentPeriodStart?: string;
    currentPeriodEnd?: string;
    plan?: any;
  } | null;
  financialBreakdown?: {
    total: number;
    subtotal: number;
    taxRate: number;
    taxAmount: number;
    cgst: number;
    sgst: number;
    currency: string;
  };
  paymentDetails?: {
    gateway?: string;
    orderId?: string | null;
    paymentId?: string | null;
    status?: string | null;
  } | null;
  lineItems?: Array<{
    id: string;
    title: string;
    description: string;
    period?: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }>;
}

interface PaymentOrderRow {
  id: string;
  orderId: string;
  institutionId: string | null;
  userId?: string | null;
  user?: {
    id: string;
    name: string;
    email: string;
    phone?: string | null;
  } | null;
  amount: number;
  currency: string;
  gateway: string;
  status: "PENDING" | "PAID" | "FAILED" | "REFUNDED";
  paymentId: string | null;
  signature: string | null;
  metadata: any;
  createdAt: string;
  updatedAt: string;
  invoice?: {
    id: string;
    invoiceNumber: string;
    status: string;
  } | null;
  quotaTopUpOrder?: {
    id: string;
    seatsPurchased: number;
    status: string;
  } | null;
  institution: {
    id: string;
    name: string;
    email: string | null;
    phone1: string | null;
    referralCode: string;
    subscription?: {
      plan?: { code: string; name: string };
      billingCycle: string;
      seatLimit: number;
      status: string;
    } | null;
  };
}

export default function InstitutionSubscriptionsPage() {
  const [activeTab, setActiveTab] = useState("all-subscriptions");
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<SummaryData>({
    totalInstitutions: 0,
    activeSubscriptions: 0,
    expiringSoonCount: 0,
    suspendedCount: 0,
    pastDueOrExpiredCount: 0,
    totalCapacity: 0,
    totalStudentsEnrolled: 0,
    estimatedMRR: 0,
  });
  const [subscriptions, setSubscriptions] = useState<InstitutionRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  
  // Payment Orders
  const [paymentOrders, setPaymentOrders] = useState<PaymentOrderRow[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [transactionsSubTab, setTransactionsSubTab] = useState<"orders" | "invoices" | "reconciliation">("orders");
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [reconciliationReport, setReconciliationReport] = useState<any>(null);
  const [reconciliationLoading, setReconciliationLoading] = useState(false);
  const [isReconciling, setIsReconciling] = useState(false);

  // Edit Payment Order Modal
  const [editOrderModalOpen, setEditOrderModalOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<PaymentOrderRow | null>(null);
  const [orderNewStatus, setOrderNewStatus] = useState<string>("PAID");
  const [orderPaymentId, setOrderPaymentId] = useState<string>("");
  const [orderAdminNote, setOrderAdminNote] = useState<string>("");
  const [orderApplyUpgrade, setOrderApplyUpgrade] = useState<boolean>(true);
  const [isUpdatingOrder, setIsUpdatingOrder] = useState(false);

  // Filters
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Modals state
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [selectedInst, setSelectedInst] = useState<InstitutionRow | null>(null);
  const [upgradePlanCode, setUpgradePlanCode] = useState<string>("SILVER");
  const [upgradeCycle, setUpgradeCycle] = useState<string>("ANNUAL");
  const [customSeats, setCustomSeats] = useState<string>("");
  const [validityMonths, setValidityMonths] = useState<string>("12");
  const [customPrice, setCustomPrice] = useState<string>("");
  const [generateInvoice, setGenerateInvoice] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Quota Modal
  const [quotaModalOpen, setQuotaModalOpen] = useState(false);
  const [newQuota, setNewQuota] = useState<string>("");

  // Suspend / Reactivate Confirmation Modal
  const [suspendModalOpen, setSuspendModalOpen] = useState(false);
  const [suspendTargetInst, setSuspendTargetInst] = useState<InstitutionRow | null>(null);
  const [isSuspending, setIsSuspending] = useState(false);

  // Extend Modal
  const [extendModalOpen, setExtendModalOpen] = useState(false);
  const [extendDays, setExtendDays] = useState<string>("30");

  // Manual Invoice Modal
  const [manualInvoiceOpen, setManualInvoiceOpen] = useState(false);
  const [invoiceInstId, setInvoiceInstId] = useState<string>("");
  const [invoiceAmount, setInvoiceAmount] = useState<string>("");
  const [invoiceStatus, setInvoiceStatus] = useState<string>("PAID");
  const [invoicePlanCode, setInvoicePlanCode] = useState<string>("STARTER");
  const [invoiceCycle, setInvoiceCycle] = useState<string>("ANNUAL");
  const [invoiceApplyUpgrade, setInvoiceApplyUpgrade] = useState<boolean>(true);

  // View Invoice Slip Modal
  const [invoiceSlip, setInvoiceSlip] = useState<InvoiceRow | null>(null);

  useEffect(() => {
    fetchSubscriptions();
    if (activeTab === "invoices") {
      fetchPaymentOrders();
      fetchInvoices();
      fetchReconciliationReport();
    }
  }, [search, planFilter, statusFilter, activeTab]);

  const fetchSubscriptions = async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (search) params.search = search;
      if (planFilter !== "ALL") params.plan = planFilter;
      if (statusFilter !== "ALL") params.status = statusFilter;
      if (activeTab === "renewals") params.expiringSoon = "true";

      const res = await api.get("/admin/subscriptions", { params });
      if (res.data?.success) {
        setSummary(res.data.data.summary);
        setSubscriptions(res.data.data.subscriptions);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to load subscriptions");
    } finally {
      setLoading(false);
    }
  };

  const fetchPaymentOrders = async () => {
    setOrdersLoading(true);
    try {
      const res = await api.get("/admin/subscriptions/orders", {
        params: { search: search || undefined },
      });
      if (res.data?.success) {
        setPaymentOrders(res.data.data);
      }
    } catch (err: any) {
      toast.error("Failed to load payment orders");
    } finally {
      setOrdersLoading(false);
    }
  };

  const fetchInvoices = async () => {
    setInvoicesLoading(true);
    try {
      const res = await api.get("/admin/subscriptions/invoices/all", {
        params: { search: search || undefined },
      });
      if (res.data?.success) {
        setInvoices(res.data.data);
      }
    } catch (err: any) {
      toast.error("Failed to load invoices");
    } finally {
      setInvoicesLoading(false);
    }
  };

  const fetchReconciliationReport = async () => {
    setReconciliationLoading(true);
    try {
      const res = await api.get("/admin/subscriptions/reconciliation-report");
      if (res.data?.success) {
        setReconciliationReport(res.data.data);
      }
    } catch (err: any) {
      console.error("Failed to load reconciliation report:", err);
    } finally {
      setReconciliationLoading(false);
    }
  };

  const handleReconcileAll = async () => {
    setIsReconciling(true);
    try {
      const res = await api.post("/admin/subscriptions/reconcile", {
        includeUnrecordedSubscriptions: true,
      });
      if (res.data?.success) {
        const d = res.data.data;
        toast.success(
          `Reconciliation complete! Synced ${d.syncedTopUps} top-ups, linked ${d.linkedInvoices} invoices, created ${d.createdInvoicesForPaidOrders} missing invoices, and recorded ${d.recordedBaselineSubscriptions} baseline subscriptions.`
        );
        fetchPaymentOrders();
        fetchInvoices();
        fetchSubscriptions();
        fetchReconciliationReport();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Reconciliation failed");
    } finally {
      setIsReconciling(false);
    }
  };

  const handleExportAuditReport = () => {
    const rows = [
      ["Type", "Order ID", "Payment ID", "Invoice #", "Institution", "Gateway", "Amount (INR)", "Status", "Date"],
      ...paymentOrders.map((o) => [
        o.metadata?.type || "SUBSCRIPTION",
        o.orderId || "",
        o.paymentId || "",
        o.invoice?.invoiceNumber || "",
        o.institution?.name || "",
        o.gateway || "",
        o.amount || 0,
        o.status || "",
        o.createdAt ? new Date(o.createdAt).toISOString() : "",
      ]),
    ];
    const csv = rows
      .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `superadmin-payment-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Audit ledger CSV exported!");
  };

  const handleCopyOrderId = (orderId: string) => {
    navigator.clipboard.writeText(orderId);
    setCopiedOrderId(orderId);
    toast.success("Order ID copied to clipboard");
    setTimeout(() => setCopiedOrderId(null), 2000);
  };

  const openEditOrderModal = (order: PaymentOrderRow) => {
    setSelectedOrder(order);
    setOrderNewStatus(order.status);
    setOrderPaymentId(order.paymentId || "");
    setOrderAdminNote(order.metadata?.adminNote || "");
    setOrderApplyUpgrade(true);
    setEditOrderModalOpen(true);
  };

  const handleUpdateOrderStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    setIsUpdatingOrder(true);
    try {
      const res = await api.patch(`/admin/subscriptions/orders/${selectedOrder.id}/status`, {
        status: orderNewStatus,
        paymentId: orderPaymentId || undefined,
        adminNote: orderAdminNote || undefined,
        applyUpgrade: orderApplyUpgrade,
      });

      if (res.data?.success) {
        toast.success(res.data.message || "Payment order status updated!");
        setEditOrderModalOpen(false);
        fetchPaymentOrders();
        fetchInvoices();
        fetchSubscriptions();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to update payment order");
    } finally {
      setIsUpdatingOrder(false);
    }
  };

  const handleQuickMarkOrderPaid = async (order: PaymentOrderRow) => {
    try {
      const res = await api.patch(`/admin/subscriptions/orders/${order.id}/status`, {
        status: "PAID",
        paymentId: order.paymentId || `MANUAL_ADMIN_${Date.now()}`,
        adminNote: "Marked as PAID directly by admin",
        applyUpgrade: true,
      });

      if (res.data?.success) {
        toast.success(`Order ${order.orderId} marked as PAID & Plan activated!`);
        fetchPaymentOrders();
        fetchInvoices();
        fetchSubscriptions();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to mark order as paid");
    }
  };

  const openUpgradeModal = (inst: InstitutionRow) => {
    setSelectedInst(inst);
    setUpgradePlanCode(inst.subscription?.planCode || "SILVER");
    setUpgradeCycle(inst.subscription?.billingCycle || "ANNUAL");
    setCustomSeats(inst.subscription?.seatLimit?.toString() || "");
    setValidityMonths("12");
    setCustomPrice("");
    setGenerateInvoice(true);
    setUpgradeModalOpen(true);
  };

  const handleUpgradeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInst) return;
    setIsSubmitting(true);
    try {
      const res = await api.post(`/admin/subscriptions/${selectedInst.id}/upgrade`, {
        planCode: upgradePlanCode,
        billingCycle: upgradeCycle,
        customSeatLimit: customSeats ? Number(customSeats) : undefined,
        validityMonths: Number(validityMonths) || 12,
        customPrice: customPrice ? Number(customPrice) : undefined,
        generateInvoice,
      });

      if (res.data?.success) {
        toast.success(res.data.message || "Subscription upgraded successfully!");
        setUpgradeModalOpen(false);
        fetchSubscriptions();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to upgrade subscription");
    } finally {
      setIsSubmitting(false);
    }
  };

  const openSuspendModal = (inst: InstitutionRow) => {
    setSuspendTargetInst(inst);
    setSuspendModalOpen(true);
  };

  const confirmToggleSuspend = async () => {
    if (!suspendTargetInst) return;
    const isCurrentlySuspended = suspendTargetInst.subscription?.status === "SUSPENDED";
    setIsSuspending(true);
    try {
      const res = await api.post(`/admin/subscriptions/${suspendTargetInst.id}/suspend`, {
        suspend: !isCurrentlySuspended,
      });
      if (res.data?.success) {
        toast.success(res.data.message);
        setSuspendModalOpen(false);
        setSuspendTargetInst(null);
        fetchSubscriptions();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Action failed");
    } finally {
      setIsSuspending(false);
    }
  };

  const handleExtendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInst) return;
    setIsSubmitting(true);
    try {
      const res = await api.post(`/admin/subscriptions/${selectedInst.id}/extend`, {
        days: Number(extendDays),
      });
      if (res.data?.success) {
        toast.success(res.data.message);
        setExtendModalOpen(false);
        fetchSubscriptions();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to extend validity");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuotaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInst) return;
    setIsSubmitting(true);
    try {
      const res = await api.post(`/admin/subscriptions/${selectedInst.id}/quota`, {
        seatLimit: Number(newQuota),
      });
      if (res.data?.success) {
        toast.success(res.data.message);
        setQuotaModalOpen(false);
        fetchSubscriptions();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to update quota");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleManualInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceInstId || !invoiceAmount) {
      toast.error("Please fill in institution and amount");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await api.post("/admin/subscriptions/invoices/manual", {
        institutionId: invoiceInstId,
        amount: Number(invoiceAmount),
        status: invoiceStatus,
        planCode: invoicePlanCode,
        billingCycle: invoiceCycle,
        applySubscriptionUpgrade: invoiceApplyUpgrade,
      });
      if (res.data?.success) {
        toast.success("Manual invoice recorded successfully!");
        setManualInvoiceOpen(false);
        setInvoiceInstId("");
        setInvoiceAmount("");
        fetchInvoices();
        fetchSubscriptions();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to create invoice");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteInvoice = async (invoiceId: string, invoiceNumber: string) => {
    if (!confirm(`Are you sure you want to delete / void invoice ${invoiceNumber}?`)) return;
    try {
      const res = await api.delete(`/admin/subscriptions/invoices/${invoiceId}`);
      if (res.data?.success) {
        toast.success(`Invoice ${invoiceNumber} deleted successfully`);
        fetchInvoices();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to delete invoice");
    }
  };

  const handleMarkInvoicePaid = async (invId: string) => {
    try {
      const res = await api.patch(`/admin/subscriptions/invoices/${invId}/status`, {
        status: "PAID",
      });
      if (res.data?.success) {
        toast.success("Invoice marked as PAID");
        fetchInvoices();
      }
    } catch (err: any) {
      toast.error("Failed to update invoice");
    }
  };

  const getPlanBadge = (code?: string) => {
    switch (code) {
      case "BRONZE":
        return <Badge className="bg-amber-700/15 text-amber-700 dark:text-amber-300 border-amber-500/30">Bronze</Badge>;
      case "SILVER":
        return <Badge className="bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-400/30">Silver</Badge>;
      case "GOLD":
        return <Badge className="bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-400/40 flex items-center gap-1"><Sparkles className="h-3 w-3" /> Gold Pro</Badge>;
      case "ENTERPRISE":
        return <Badge className="bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-400/40">Enterprise</Badge>;
      default:
        return <Badge variant="outline">Unassigned</Badge>;
    }
  };

  const getStatusBadge = (sub: SubscriptionData | null) => {
    if (!sub) {
      return <Badge variant="outline" className="text-slate-400">No Active Plan</Badge>;
    }
    if (sub.status === "SUSPENDED") {
      return <Badge variant="destructive" className="flex items-center gap-1"><PauseCircle className="h-3 w-3" /> Suspended</Badge>;
    }
    if (sub.isExpired) {
      return <Badge variant="destructive" className="flex items-center gap-1"><XCircle className="h-3 w-3" /> Expired</Badge>;
    }
    if (sub.isExpiringSoon) {
      return (
        <Badge className="bg-amber-500 text-slate-950 font-bold animate-pulse flex items-center gap-1">
          <Clock className="h-3 w-3" /> Renews in {sub.daysRemaining}d
        </Badge>
      );
    }
    return <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-400/30 flex items-center gap-1"><ShieldCheck className="h-3 w-3" /> Active</Badge>;
  };

  return (
    <MainLayout title="Institution Subscriptions & Quota Management">
      <div className="space-y-6">
        {/* ─── Header ─── */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/50 text-[#145591] dark:text-blue-300 text-xs font-bold mb-1.5 border border-blue-200 dark:border-blue-900">
              <Building2 className="h-3.5 w-3.5" />
              <span>Multi-Tenant Enterprise Governance</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Institution Subscriptions & Quota
            </h1>
            <p className="text-muted-foreground text-sm mt-0.5">
              Oversee school licenses, student capacity, renewals, upgrades, suspensions, and invoices.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                fetchSubscriptions();
                if (activeTab === "invoices") fetchInvoices();
              }}
              className="gap-2"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>
            <Button
              size="sm"
              onClick={() => setManualInvoiceOpen(true)}
              className="bg-[#145591] hover:bg-[#0f3f6c] text-white gap-2 shadow-sm"
            >
              <Plus className="h-4 w-4" />
              <span>Record Offline Payment</span>
            </Button>
          </div>
        </div>

        {/* ─── KPI Metrics ─── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Active Subscriptions */}
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 right-0 w-24 h-24 bg-blue-500/10 rounded-full blur-xl pointer-events-none" />
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Active Schools</span>
                <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#145591] dark:text-blue-400">
                  <Building2 className="h-4 w-4" />
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
                {summary.activeSubscriptions} <span className="text-sm font-normal text-muted-foreground">/ {summary.totalInstitutions}</span>
              </div>
              <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1.5">
                <span className="text-emerald-600 font-semibold">
                  {summary.totalInstitutions > 0 ? Math.round((summary.activeSubscriptions / summary.totalInstitutions) * 100) : 0}%
                </span>
                <span>licensed institutions</span>
              </p>
            </CardContent>
          </Card>

          {/* Card 2: Student Seat Quota */}
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/10 rounded-full blur-xl pointer-events-none" />
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Seat Utilization</span>
                <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                  <Users className="h-4 w-4" />
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
                {summary.totalStudentsEnrolled.toLocaleString()}
                <span className="text-sm font-normal text-muted-foreground"> / {summary.totalCapacity.toLocaleString()}</span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Total enrolled students across all institutions
              </p>
            </CardContent>
          </Card>

          {/* Card 3: Est. MRR */}
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 right-0 w-24 h-24 bg-amber-500/10 rounded-full blur-xl pointer-events-none" />
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Est. Monthly Revenue</span>
                <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
                  <DollarSign className="h-4 w-4" />
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
                ₹{summary.estimatedMRR.toLocaleString()}
              </div>
              <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                <TrendingUp className="h-3 w-3 text-emerald-600" />
                <span>Calculated MRR from active plans</span>
              </p>
            </CardContent>
          </Card>

          {/* Card 4: Action Required */}
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 right-0 w-24 h-24 bg-rose-500/10 rounded-full blur-xl pointer-events-none" />
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Attention Needed</span>
                <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400">
                  <AlertTriangle className="h-4 w-4" />
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="text-2xl font-extrabold text-rose-600 dark:text-rose-400">
                {summary.expiringSoonCount + summary.suspendedCount + summary.pastDueOrExpiredCount}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {summary.expiringSoonCount} near renewal, {summary.suspendedCount} suspended
              </p>
            </CardContent>
          </Card>
        </div>

        {/* ─── Tabs Navigation ─── */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
            <TabsTrigger value="all-subscriptions" className="rounded-lg text-xs font-semibold gap-1.5">
              <Building2 className="h-3.5 w-3.5" />
              <span>All Subscriptions ({summary.totalInstitutions})</span>
            </TabsTrigger>
            <TabsTrigger value="renewals" className="rounded-lg text-xs font-semibold gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              <span>Near Renewal & Overdue ({summary.expiringSoonCount + summary.pastDueOrExpiredCount})</span>
            </TabsTrigger>
            <TabsTrigger value="invoices" className="rounded-lg text-xs font-semibold gap-1.5">
              <FileText className="h-3.5 w-3.5" />
              <span>Invoices & Transactions</span>
            </TabsTrigger>
            <TabsTrigger value="quota-packs" className="rounded-lg text-xs font-semibold gap-1.5">
              <Plus className="h-3.5 w-3.5" />
              <span>Quota Top-Up Packs</span>
            </TabsTrigger>
          </TabsList>

          {/* Search & Filter Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by institution name, code, or email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-xs rounded-xl"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {activeTab !== "invoices" && activeTab !== "quota-packs" && (
                <>
                  <Select value={planFilter} onValueChange={setPlanFilter}>
                    <SelectTrigger className="w-[140px] text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800">
                      <SelectValue placeholder="All Plans" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Plans</SelectItem>
                      <SelectItem value="BRONZE">Bronze</SelectItem>
                      <SelectItem value="SILVER">Silver</SelectItem>
                      <SelectItem value="GOLD">Gold</SelectItem>
                      <SelectItem value="ENTERPRISE">Enterprise</SelectItem>
                    </SelectContent>
                  </Select>

                  <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="w-[140px] text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800">
                      <SelectValue placeholder="All Statuses" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Statuses</SelectItem>
                      <SelectItem value="ACTIVE">Active</SelectItem>
                      <SelectItem value="SUSPENDED">Suspended</SelectItem>
                      <SelectItem value="EXPIRED">Expired</SelectItem>
                      <SelectItem value="PAST_DUE">Past Due</SelectItem>
                    </SelectContent>
                  </Select>
                </>
              )}
            </div>
          </div>

          {/* ─── TAB 1 & 2: Subscriptions Table ─── */}
          <TabsContent value="all-subscriptions" className="space-y-4">
            <SubscriptionTable
              loading={loading}
              subscriptions={subscriptions}
              onUpgrade={openUpgradeModal}
              onExtend={(inst) => {
                setSelectedInst(inst);
                setExtendDays("30");
                setExtendModalOpen(true);
              }}
              onQuota={(inst) => {
                setSelectedInst(inst);
                setNewQuota(inst.subscription?.seatLimit?.toString() || "100");
                setQuotaModalOpen(true);
              }}
              onToggleSuspend={openSuspendModal}
              getPlanBadge={getPlanBadge}
              getStatusBadge={getStatusBadge}
            />
          </TabsContent>

          <TabsContent value="renewals" className="space-y-4">
            <SubscriptionTable
              loading={loading}
              subscriptions={subscriptions}
              onUpgrade={openUpgradeModal}
              onExtend={(inst) => {
                setSelectedInst(inst);
                setExtendDays("30");
                setExtendModalOpen(true);
              }}
              onQuota={(inst) => {
                setSelectedInst(inst);
                setNewQuota(inst.subscription?.seatLimit?.toString() || "100");
                setQuotaModalOpen(true);
              }}
              onToggleSuspend={openSuspendModal}
              getPlanBadge={getPlanBadge}
              getStatusBadge={getStatusBadge}
            />
          </TabsContent>

          {/* ─── TAB 3: Invoices & Online Payment Orders Table ─── */}
          <TabsContent value="invoices" className="space-y-4">
            {/* Sub-tab Switcher */}
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Button
                  variant={transactionsSubTab === "orders" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setTransactionsSubTab("orders")}
                  className={`rounded-xl text-xs font-bold gap-2 ${
                    transactionsSubTab === "orders"
                      ? "bg-[#145591] hover:bg-[#0f3f6c] text-white"
                      : "text-slate-700 dark:text-slate-300"
                  }`}
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  <span>Online Orders & Gateway Transactions</span>
                  <Badge className={`ml-1 font-mono text-[10px] py-0 px-1.5 ${
                    transactionsSubTab === "orders" ? "bg-white/20 text-white" : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                  }`}>
                    {paymentOrders.length}
                  </Badge>
                </Button>
                <Button
                  variant={transactionsSubTab === "invoices" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setTransactionsSubTab("invoices")}
                  className={`rounded-xl text-xs font-bold gap-2 ${
                    transactionsSubTab === "invoices"
                      ? "bg-[#145591] hover:bg-[#0f3f6c] text-white"
                      : "text-slate-700 dark:text-slate-300"
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Official Invoices & Slips</span>
                  <Badge className={`ml-1 font-mono text-[10px] py-0 px-1.5 ${
                    transactionsSubTab === "invoices" ? "bg-white/20 text-white" : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                  }`}>
                    {invoices.length}
                  </Badge>
                </Button>
                <Button
                  variant={transactionsSubTab === "reconciliation" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setTransactionsSubTab("reconciliation")}
                  className={`rounded-xl text-xs font-bold gap-2 ${
                    transactionsSubTab === "reconciliation"
                      ? "bg-[#145591] hover:bg-[#0f3f6c] text-white"
                      : "text-slate-700 dark:text-slate-300"
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Integrity & Audit Report</span>
                  {reconciliationReport?.issuesCount > 0 && (
                    <Badge className="ml-1 font-mono text-[10px] py-0 px-1.5 bg-amber-500 text-white">
                      {reconciliationReport.issuesCount}
                    </Badge>
                  )}
                </Button>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleExportAuditReport}
                  className="rounded-xl text-xs font-bold gap-1.5"
                >
                  <FileText className="h-3.5 w-3.5 text-[#145591]" />
                  <span>Export Audit CSV</span>
                </Button>
              </div>
            </div>

            {transactionsSubTab === "orders" ? (
              /* Payment Orders Table */
              <Card className="border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-bold uppercase tracking-wider">
                      <tr>
                        <th className="py-3.5 px-4">Order / Gateway ID</th>
                        <th className="py-3.5 px-4">Institution</th>
                        <th className="py-3.5 px-4">Plan / Description</th>
                        <th className="py-3.5 px-4">Amount</th>
                        <th className="py-3.5 px-4">Status</th>
                        <th className="py-3.5 px-4">Payment Ref</th>
                        <th className="py-3.5 px-4">Created Date</th>
                        <th className="py-3.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                      {ordersLoading ? (
                        <tr>
                          <td colSpan={8} className="py-12 text-center text-muted-foreground">
                            <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2 text-[#145591]" />
                            <span>Loading payment orders...</span>
                          </td>
                        </tr>
                      ) : paymentOrders.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-12 text-center text-muted-foreground">
                            No payment orders found matching criteria.
                          </td>
                        </tr>
                      ) : (
                        paymentOrders.map((order) => {
                          const meta = order.metadata || {};
                          const isTopUp = meta.type === "QUOTA_TOPUP" || !!order.quotaTopUpOrder;
                          const isIndividualPackage = meta.type === "INDIVIDUAL_PACKAGE";
                          const planName = isIndividualPackage
                            ? meta.packageName || "Individual Student Package"
                            : isTopUp
                            ? meta.planName || `Quota Top-Up (+${order.quotaTopUpOrder?.seatsPurchased || meta.seatsPurchased || 0} Seats)`
                            : meta.planName || (meta.planCode ? `${meta.planCode} PLAN` : meta.testTitle || "Subscription");
                          const cycle = isIndividualPackage
                            ? meta.packageCode || "STUDENT PACKAGE"
                            : isTopUp
                            ? "ONE-TIME QUOTA TOP-UP"
                            : meta.billingCycle
                            ? ` (${meta.billingCycle})`
                            : "";

                          return (
                            <tr key={order.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-1.5 font-mono font-bold text-[#145591] dark:text-blue-400">
                                  <span>{order.orderId}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyOrderId(order.orderId)}
                                    className="text-muted-foreground hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors p-0.5"
                                    title="Copy Order ID"
                                  >
                                    {copiedOrderId === order.orderId ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                </div>
                                <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                                  <Badge variant="outline" className="text-[10px] py-0 px-1 text-slate-500 font-mono">
                                    {order.gateway || "RAZORPAY"}
                                  </Badge>
                                  {isTopUp && (
                                    <Badge className="text-[10px] py-0 px-1.5 bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-400/30">
                                      QUOTA TOP-UP
                                    </Badge>
                                  )}
                                  {isIndividualPackage && (
                                    <Badge className="text-[10px] py-0 px-1.5 bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-400/30">
                                      INDIVIDUAL
                                    </Badge>
                                  )}
                                  {order.invoice?.invoiceNumber && (
                                    <Badge variant="outline" className="text-[10px] py-0 px-1.5 text-emerald-700 dark:text-emerald-300 border-emerald-400/40 font-mono">
                                      {order.invoice.invoiceNumber}
                                    </Badge>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                {order.institution ? (
                                  <>
                                    <div className="font-bold text-slate-900 dark:text-white">
                                      {order.institution.name}
                                    </div>
                                    <div className="text-[11px] text-muted-foreground font-mono">
                                      Ref: {order.institution.referralCode}
                                    </div>
                                  </>
                                ) : order.user ? (
                                  <>
                                    <div className="font-bold text-slate-900 dark:text-white">
                                      {order.user.name}
                                    </div>
                                    <div className="text-[11px] text-muted-foreground">
                                      {order.user.email}
                                    </div>
                                  </>
                                ) : (
                                  <div className="text-xs text-muted-foreground">
                                    {order.userId ? `User: ${order.userId}` : "—"}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  {planName}
                                </div>
                                <div className="text-[11px] text-muted-foreground uppercase">
                                  {cycle || "Custom Plan"}
                                </div>
                              </td>
                              <td className="py-3 px-4 font-bold text-slate-900 dark:text-white text-sm">
                                ₹{order.amount.toLocaleString()} <span className="text-[10px] text-muted-foreground uppercase">{order.currency}</span>
                              </td>
                              <td className="py-3 px-4">
                                {order.status === "PAID" ? (
                                  <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-400/30 font-semibold flex items-center gap-1 w-fit">
                                    <CheckCircle2 className="h-3 w-3" />
                                    <span>Paid</span>
                                  </Badge>
                                ) : order.status === "PENDING" ? (
                                  <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-400/30 font-semibold flex items-center gap-1 w-fit animate-pulse">
                                    <Clock className="h-3 w-3" />
                                    <span>Pending</span>
                                  </Badge>
                                ) : order.status === "FAILED" ? (
                                  <Badge variant="destructive" className="flex items-center gap-1 w-fit">
                                    <XCircle className="h-3 w-3" />
                                    <span>Failed</span>
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="text-slate-600 w-fit">
                                    {order.status}
                                  </Badge>
                                )}
                              </td>
                              <td className="py-3 px-4 text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                                {order.paymentId ? (
                                  <span className="text-slate-900 dark:text-slate-100 font-medium">{order.paymentId}</span>
                                ) : (
                                  <span className="italic text-muted-foreground">Awaiting payment</span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                {order.createdAt ? format(new Date(order.createdAt), "dd MMM yyyy, p") : "-"}
                              </td>
                              <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openEditOrderModal(order)}
                                  className="h-7 text-xs rounded-lg px-2.5 gap-1 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit3 className="h-3 w-3 text-[#145591]" />
                                  <span>Edit Status</span>
                                </Button>
                                {order.status === "PENDING" && (
                                  <Button
                                    size="sm"
                                    onClick={() => handleQuickMarkOrderPaid(order)}
                                    className="h-7 text-xs rounded-lg px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                                  >
                                    Mark Paid
                                  </Button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : transactionsSubTab === "invoices" ? (
              /* Invoices Table */
              <Card className="border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-bold uppercase tracking-wider">
                      <tr>
                        <th className="py-3.5 px-4">Invoice #</th>
                        <th className="py-3.5 px-4">Institution</th>
                        <th className="py-3.5 px-4">Plan & Quota</th>
                        <th className="py-3.5 px-4 text-right">Taxable & GST</th>
                        <th className="py-3.5 px-4 text-right">Grand Total</th>
                        <th className="py-3.5 px-4 text-center">Status</th>
                        <th className="py-3.5 px-4">Issued Date</th>
                        <th className="py-3.5 px-4">Paid Date</th>
                        <th className="py-3.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                      {invoicesLoading ? (
                        <tr>
                          <td colSpan={9} className="py-12 text-center text-muted-foreground">
                            <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2 text-[#145591]" />
                            <span>Loading invoice transactions...</span>
                          </td>
                        </tr>
                      ) : invoices.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-12 text-center text-muted-foreground">
                            No invoices found matching criteria.
                          </td>
                        </tr>
                      ) : (
                        invoices.map((inv) => {
                          const sub = inv.subscription;
                          const breakdown = inv.financialBreakdown;

                          return (
                            <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                              <td className="py-3 px-4 font-mono font-bold text-[#145591] dark:text-blue-400">
                                {inv.invoiceNumber}
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-bold text-slate-900 dark:text-white">
                                  {inv.institution?.name}
                                </div>
                                <div className="text-[11px] text-muted-foreground font-mono">
                                  Ref: {inv.institution?.referralCode}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  {sub?.planName || "B2B SaaS Plan"}
                                </div>
                                <div className="text-[10px] text-muted-foreground">
                                  {sub?.seatLimit ? `${sub.seatLimit} Seats • ` : ""}{sub?.billingCycle || "Annual"}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right text-slate-600 dark:text-slate-400 text-[11px]">
                                {breakdown ? (
                                  <div>
                                    <span>₹{breakdown.subtotal.toLocaleString()}</span>
                                    <span className="block text-[10px] text-muted-foreground">
                                      +₹{breakdown.taxAmount.toLocaleString()} GST
                                    </span>
                                  </div>
                                ) : (
                                  "Standard"
                                )}
                              </td>
                              <td className="py-3 px-4 text-right font-black text-slate-900 dark:text-white text-sm">
                                ₹{inv.amount.toLocaleString()} <span className="text-[10px] text-muted-foreground uppercase">{inv.currency}</span>
                              </td>
                              <td className="py-3 px-4 text-center">
                                {inv.status === "PAID" ? (
                                  <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-400/30 font-semibold">
                                    Paid
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="text-amber-600 border-amber-400/40">
                                    {inv.status}
                                  </Badge>
                                )}
                              </td>
                              <td className="py-3 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                {inv.issuedAt ? format(new Date(inv.issuedAt), "dd MMM yyyy") : "-"}
                              </td>
                              <td className="py-3 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                {inv.paidAt ? format(new Date(inv.paidAt), "dd MMM yyyy") : "-"}
                              </td>
                              <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setInvoiceSlip(inv)}
                                  className="h-7 text-xs rounded-lg px-2 gap-1 border-slate-200 dark:border-slate-800 hover:bg-slate-100"
                                  title="View Official Receipt Slip"
                                >
                                  <Eye className="h-3 w-3 text-[#145591]" />
                                  <span>Slip</span>
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openAdminInvoicePrintSlip(inv.id)}
                                  className="h-7 text-xs rounded-lg px-2 gap-1 border-slate-200 dark:border-slate-800 hover:bg-slate-100 text-slate-600"
                                  title="Print Official Tax Invoice"
                                >
                                  <Printer className="h-3 w-3" />
                                </Button>
                                {inv.status !== "PAID" && (
                                  <Button
                                    size="sm"
                                    onClick={() => handleMarkInvoicePaid(inv.id)}
                                    className="h-7 text-xs rounded-lg px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                                  >
                                    Mark Paid
                                  </Button>
                                )}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleDeleteInvoice(inv.id, inv.invoiceNumber)}
                                  className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg"
                                  title="Delete / Void Invoice"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : (
              /* Integrity & Reconciliation Audit Report */
              <div className="space-y-4">
                <Card className="border-slate-200 dark:border-slate-800 shadow-sm p-5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-5 w-5 text-[#145591]" />
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                          Payment Integrity & Data Reconciliation Report
                        </h3>
                        {reconciliationReport && (
                          <Badge
                            className={
                              reconciliationReport.integrityStatus === "HEALTHY"
                                ? "bg-emerald-500/15 text-emerald-700 border-emerald-400/30"
                                : "bg-amber-500/15 text-amber-700 border-amber-400/30"
                            }
                          >
                            {reconciliationReport.integrityStatus}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        Cross-checks active subscriptions, Razorpay checkout orders, quota top-ups, and official tax invoices for 100% ledger transparency.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={fetchReconciliationReport}
                        disabled={reconciliationLoading}
                        className="rounded-xl text-xs font-bold gap-1.5"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${reconciliationLoading ? "animate-spin" : ""}`} />
                        <span>Refresh Audit</span>
                      </Button>
                      <Button
                        size="sm"
                        onClick={handleReconcileAll}
                        disabled={isReconciling}
                        className="rounded-xl text-xs font-bold gap-1.5 bg-[#145591] hover:bg-[#0f3f6c] text-white"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>{isReconciling ? "Reconciling..." : "Auto-Sync & Reconcile All"}</span>
                      </Button>
                    </div>
                  </div>

                  {reconciliationReport && (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-5">
                      <div className="p-3 rounded-xl border bg-slate-50/70 dark:bg-slate-900/50">
                        <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                          Paid Orders Total
                        </span>
                        <span className="text-lg font-black text-slate-900 dark:text-white">
                          ₹{Number(reconciliationReport.summary?.totalPaidOrdersAmount || 0).toLocaleString()}
                        </span>
                        <span className="text-[11px] text-muted-foreground block">
                          {reconciliationReport.summary?.paidOrdersCount || 0} paid orders
                        </span>
                      </div>
                      <div className="p-3 rounded-xl border bg-slate-50/70 dark:bg-slate-900/50">
                        <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                          Paid Invoices Total
                        </span>
                        <span className="text-lg font-black text-emerald-600">
                          ₹{Number(reconciliationReport.summary?.totalPaidInvoicesAmount || 0).toLocaleString()}
                        </span>
                        <span className="text-[11px] text-muted-foreground block">
                          {reconciliationReport.summary?.paidInvoicesCount || 0} paid invoices
                        </span>
                      </div>
                      <div className="p-3 rounded-xl border bg-slate-50/70 dark:bg-slate-900/50">
                        <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                          Ledger Variance
                        </span>
                        <span
                          className={`text-lg font-black ${
                            reconciliationReport.summary?.ledgerVariance === 0
                              ? "text-emerald-600"
                              : "text-amber-600"
                          }`}
                        >
                          ₹{Number(reconciliationReport.summary?.ledgerVariance || 0).toLocaleString()}
                        </span>
                        <span className="text-[11px] text-muted-foreground block">
                          Orders vs Invoices diff
                        </span>
                      </div>
                      <div className="p-3 rounded-xl border bg-slate-50/70 dark:bg-slate-900/50">
                        <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                          Pending Checkouts
                        </span>
                        <span className="text-lg font-black text-amber-600">
                          {reconciliationReport.summary?.pendingOrdersCount || 0}
                        </span>
                        <span className="text-[11px] text-muted-foreground block">
                          Awaiting payment/verify
                        </span>
                      </div>
                    </div>
                  )}
                </Card>

                {reconciliationReport?.anomalies?.unrecordedSubscriptions?.length > 0 && (
                  <Card className="border-amber-200 dark:border-amber-900/60 shadow-sm overflow-hidden">
                    <CardHeader className="py-3 px-4 bg-amber-50/60 dark:bg-amber-950/30 border-b border-amber-200/60">
                      <CardTitle className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 text-amber-600" />
                        Active Subscriptions Missing Payment / Invoice Records ({reconciliationReport.anomalies.unrecordedSubscriptions.length})
                      </CardTitle>
                    </CardHeader>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 dark:bg-slate-900 border-b text-slate-500 font-bold uppercase">
                          <tr>
                            <th className="py-2.5 px-4">Institution</th>
                            <th className="py-2.5 px-4">Active Plan</th>
                            <th className="py-2.5 px-4">Seat Limit</th>
                            <th className="py-2.5 px-4">Expected Plan Value</th>
                            <th className="py-2.5 px-4">Period</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {reconciliationReport.anomalies.unrecordedSubscriptions.map((u: any) => (
                            <tr key={u.institutionId}>
                              <td className="py-2.5 px-4 font-bold">
                                {u.institutionName} <span className="font-mono text-[10px] text-muted-foreground">({u.referralCode})</span>
                              </td>
                              <td className="py-2.5 px-4">{u.planName} ({u.billingCycle})</td>
                              <td className="py-2.5 px-4">{u.seatLimit} Seats</td>
                              <td className="py-2.5 px-4 font-bold">₹{Number(u.expectedAmount || 0).toLocaleString()}</td>
                              <td className="py-2.5 px-4 text-muted-foreground">
                                {u.currentPeriodEnd ? format(new Date(u.currentPeriodEnd), "MMM dd, yyyy") : "-"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                )}

                {reconciliationReport?.anomalies?.pendingTopUpsAndOrders?.length > 0 && (
                  <Card className="border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                    <CardHeader className="py-3 px-4 bg-slate-50/70 dark:bg-slate-900/50 border-b">
                      <CardTitle className="text-xs font-bold flex items-center gap-2">
                        <Clock className="h-4 w-4 text-amber-600" />
                        Pending Orders & Quota Top-Ups ({reconciliationReport.anomalies.pendingTopUpsAndOrders.length})
                      </CardTitle>
                    </CardHeader>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 dark:bg-slate-900 border-b text-slate-500 font-bold uppercase">
                          <tr>
                            <th className="py-2.5 px-4">Order ID</th>
                            <th className="py-2.5 px-4">Institution</th>
                            <th className="py-2.5 px-4">Description</th>
                            <th className="py-2.5 px-4">Amount</th>
                            <th className="py-2.5 px-4">Created</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {reconciliationReport.anomalies.pendingTopUpsAndOrders.map((p: any) => (
                            <tr key={p.id}>
                              <td className="py-2.5 px-4 font-mono font-bold text-[#145591]">{p.orderId}</td>
                              <td className="py-2.5 px-4 font-semibold">{p.institutionName}</td>
                              <td className="py-2.5 px-4">{p.description}</td>
                              <td className="py-2.5 px-4 font-bold">₹{Number(p.amount || 0).toLocaleString()}</td>
                              <td className="py-2.5 px-4 text-muted-foreground">
                                {p.createdAt ? format(new Date(p.createdAt), "MMM dd, yyyy HH:mm") : "-"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                )}
              </div>
            )}
          </TabsContent>

          {/* ─── TAB 4: Student Quota Top-Up Packs Management ─── */}
          <TabsContent value="quota-packs" className="space-y-4">
            <QuotaTopUpPacksSection />
          </TabsContent>
        </Tabs>
      </div>

      {/* ─── MODAL 0: Edit Payment Order Status ─── */}
      <Dialog open={editOrderModalOpen} onOpenChange={setEditOrderModalOpen}>
        <DialogContent className="sm:max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Edit3 className="h-5 w-5 text-[#145591]" />
              <span>Manage & Edit Payment Order</span>
            </DialogTitle>
            <DialogDescription>
              Update payment status, link transaction reference, or manually activate subscription for this order.
            </DialogDescription>
          </DialogHeader>

          {selectedOrder && (
            <form onSubmit={handleUpdateOrderStatus} className="space-y-4 py-2">
              {/* Order Details Preview Box */}
              <div className="bg-slate-50 dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <div className="flex justify-between items-center pb-2 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-muted-foreground">Order ID:</span>
                  <span className="font-mono font-bold text-[#145591] dark:text-blue-400">{selectedOrder.orderId}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Institution:</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {selectedOrder.institution?.name} ({selectedOrder.institution?.referralCode})
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Target Plan:</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {selectedOrder.metadata?.planCode || "PLAN"} ({selectedOrder.metadata?.billingCycle || "ANNUAL"})
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Order Amount:</span>
                  <span className="font-extrabold text-slate-900 dark:text-white text-sm">
                    ₹{selectedOrder.amount.toLocaleString()} {selectedOrder.currency}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Gateway:</span>
                  <span className="font-mono text-slate-700 dark:text-slate-300">{selectedOrder.gateway || "RAZORPAY"}</span>
                </div>
              </div>

              {/* Status Selection */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Payment Status <span className="text-rose-500">*</span>
                </label>
                <Select value={orderNewStatus} onValueChange={setOrderNewStatus}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PAID">PAID - Payment Verified & Received</SelectItem>
                    <SelectItem value="PENDING">PENDING - Awaiting Payment</SelectItem>
                    <SelectItem value="FAILED">FAILED - Transaction Cancelled / Failed</SelectItem>
                    <SelectItem value="REFUNDED">REFUNDED - Amount Returned</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Payment ID / Reference */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Payment / Transaction ID (Razorpay ID, UTR, Cheque #, etc.)
                </label>
                <Input
                  placeholder="e.g. pay_TcagXXXXXX or UTR-2940294024"
                  value={orderPaymentId}
                  onChange={(e) => setOrderPaymentId(e.target.value)}
                  className="rounded-xl font-mono text-xs"
                />
              </div>

              {/* Admin Note */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Admin Note / Audit Remark (Optional)
                </label>
                <Input
                  placeholder="e.g. Verified via direct bank transfer on Sep 16"
                  value={orderAdminNote}
                  onChange={(e) => setOrderAdminNote(e.target.value)}
                  className="rounded-xl text-xs"
                />
              </div>

              {/* Auto upgrade checkbox if marking PAID */}
              {orderNewStatus === "PAID" && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60">
                  <input
                    type="checkbox"
                    id="applyUpgradeCheckbox"
                    checked={orderApplyUpgrade}
                    onChange={(e) => setOrderApplyUpgrade(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <label htmlFor="applyUpgradeCheckbox" className="text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                    <strong className="block font-bold text-emerald-700 dark:text-emerald-400">
                      Automatically Upgrade Institution Subscription
                    </strong>
                    Immediately activates the requested plan ({selectedOrder.metadata?.planCode || "ENTERPRISE"}), allocates student seat quota, and creates an official invoice receipt.
                  </label>
                </div>
              )}

              <DialogFooter className="pt-2">
                <Button type="button" variant="outline" onClick={() => setEditOrderModalOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isUpdatingOrder}
                  className="bg-[#145591] hover:bg-[#0f3f6c] text-white"
                >
                  {isUpdatingOrder ? "Updating..." : "Save Changes"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ─── MODAL 1: Upgrade / Change Plan ─── */}
      <Dialog open={upgradeModalOpen} onOpenChange={setUpgradeModalOpen}>
        <DialogContent className="sm:max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#145591]" />
              <span>Upgrade / Change Subscription Plan</span>
            </DialogTitle>
            <DialogDescription>
              Assign a new tier, adjust student quota, or configure billing cycles for <strong className="text-slate-900 dark:text-white">{selectedInst?.name}</strong>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleUpgradeSubmit} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Select Subscription Plan Tier
              </label>
              <Select value={upgradePlanCode} onValueChange={setUpgradePlanCode}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue placeholder="Select Plan" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="BRONZE">Bronze Starter (100 Students)</SelectItem>
                  <SelectItem value="SILVER">Silver Standard (500 Students)</SelectItem>
                  <SelectItem value="GOLD">Gold Pro (2,000 Students)</SelectItem>
                  <SelectItem value="ENTERPRISE">Enterprise Custom (10,000 Students)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Billing Cycle
                </label>
                <Select value={upgradeCycle} onValueChange={setUpgradeCycle}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ANNUAL">Annual (1 Year)</SelectItem>
                    <SelectItem value="MONTHLY">Monthly</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Validity Duration (Months)
                </label>
                <Select value={validityMonths} onValueChange={setValidityMonths}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1 Month</SelectItem>
                    <SelectItem value="3">3 Months</SelectItem>
                    <SelectItem value="6">6 Months</SelectItem>
                    <SelectItem value="12">12 Months (1 Year)</SelectItem>
                    <SelectItem value="24">24 Months (2 Years)</SelectItem>
                    <SelectItem value="36">36 Months (3 Years)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Custom Student Seat Quota (Optional)
                </label>
                <Input
                  type="number"
                  placeholder="e.g. 500"
                  value={customSeats}
                  onChange={(e) => setCustomSeats(e.target.value)}
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Custom Invoice Amount ₹ (Optional)
                </label>
                <Input
                  type="number"
                  placeholder="Override default price"
                  value={customPrice}
                  onChange={(e) => setCustomPrice(e.target.value)}
                  className="rounded-xl"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <input
                type="checkbox"
                id="genInv"
                checked={generateInvoice}
                onChange={(e) => setGenerateInvoice(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#145591] focus:ring-[#145591]"
              />
              <label htmlFor="genInv" className="text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                Automatically generate paid invoice record for this upgrade
              </label>
            </div>

            <DialogFooter className="pt-4">
              <Button type="button" variant="outline" onClick={() => setUpgradeModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                className="bg-[#145591] hover:bg-[#0f3f6c] text-white"
              >
                {isSubmitting ? "Applying Upgrade..." : "Confirm & Activate Plan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL 2: Adjust Seat Quota ─── */}
      <Dialog open={quotaModalOpen} onOpenChange={setQuotaModalOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Users className="h-5 w-5 text-[#145591]" />
              <span>Adjust Student Seat Capacity</span>
            </DialogTitle>
            <DialogDescription>
              Modify maximum allowed student registration quota for <strong className="text-slate-900 dark:text-white">{selectedInst?.name}</strong>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleQuotaSubmit} className="space-y-4 py-2">
            <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl border space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Currently Enrolled Students:</span>
                <span className="font-bold">{selectedInst?.studentCount} students</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Current Seat Limit:</span>
                <span className="font-bold">{selectedInst?.subscription?.seatLimit || 100} students</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                New Student Capacity Limit
              </label>
              <Input
                type="number"
                min="1"
                required
                value={newQuota}
                onChange={(e) => setNewQuota(e.target.value)}
                placeholder="e.g. 500"
                className="rounded-xl"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setQuotaModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="bg-[#145591] hover:bg-[#0f3f6c] text-white">
                {isSubmitting ? "Saving..." : "Save Quota Limit"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL 3: Extend Validity ─── */}
      <Dialog open={extendModalOpen} onOpenChange={setExtendModalOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Clock className="h-5 w-5 text-[#145591]" />
              <span>Extend Subscription Validity</span>
            </DialogTitle>
            <DialogDescription>
              Grant extra validity days or grace period for <strong className="text-slate-900 dark:text-white">{selectedInst?.name}</strong>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleExtendSubmit} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Extension Duration
              </label>
              <Select value={extendDays} onValueChange={setExtendDays}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7">+7 Days (Grace Period)</SelectItem>
                  <SelectItem value="15">+15 Days</SelectItem>
                  <SelectItem value="30">+30 Days (1 Month)</SelectItem>
                  <SelectItem value="60">+60 Days (2 Months)</SelectItem>
                  <SelectItem value="90">+90 Days (Quarterly)</SelectItem>
                  <SelectItem value="180">+180 Days (Half Year)</SelectItem>
                  <SelectItem value="365">+365 Days (1 Full Year)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setExtendModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="bg-[#145591] hover:bg-[#0f3f6c] text-white">
                {isSubmitting ? "Extending..." : "Apply Extension"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL 4: Record Offline Invoice ─── */}
      <Dialog open={manualInvoiceOpen} onOpenChange={setManualInvoiceOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-[#145591]" />
              <span>Record Offline Payment / Invoice</span>
            </DialogTitle>
            <DialogDescription>
              Record a payment received via Bank Wire, Cheque, UPI, or Cash.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleManualInvoiceSubmit} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Select Institution
              </label>
              <Select value={invoiceInstId} onValueChange={setInvoiceInstId}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue placeholder="Choose an institution..." />
                </SelectTrigger>
                <SelectContent>
                  {subscriptions.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name} ({s.referralCode})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Target Plan Tier
                </label>
                <Select value={invoicePlanCode} onValueChange={setInvoicePlanCode}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="STARTER">Starter SaaS (100 Students)</SelectItem>
                    <SelectItem value="GROWTH">Growth SaaS (250 Students)</SelectItem>
                    <SelectItem value="PROFESSIONAL">Professional SaaS (500 Students)</SelectItem>
                    <SelectItem value="ENTERPRISE">Enterprise SaaS (1,000 Students)</SelectItem>
                    <SelectItem value="CUSTOM">Custom Enterprise (1,000+ Students)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Billing Cycle
                </label>
                <Select value={invoiceCycle} onValueChange={setInvoiceCycle}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ANNUAL">Annual Billing</SelectItem>
                    <SelectItem value="MONTHLY">Monthly Billing</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Amount (₹ INR)
                </label>
                <Input
                  type="number"
                  required
                  placeholder="e.g. 49990"
                  value={invoiceAmount}
                  onChange={(e) => setInvoiceAmount(e.target.value)}
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Payment Status
                </label>
                <Select value={invoiceStatus} onValueChange={setInvoiceStatus}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PAID">Paid</SelectItem>
                    <SelectItem value="PENDING">Pending</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Auto upgrade checkbox */}
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <input
                type="checkbox"
                id="invoiceApplyUpgrade"
                checked={invoiceApplyUpgrade}
                onChange={(e) => setInvoiceApplyUpgrade(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#145591] focus:ring-[#145591]"
              />
              <label htmlFor="invoiceApplyUpgrade" className="text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <strong className="block font-bold text-slate-900 dark:text-white">
                  Link & Activate Subscription Plan
                </strong>
                Automatically activate the selected plan and quota on this institution's account upon recording invoice.
              </label>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setManualInvoiceOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="bg-[#145591] hover:bg-[#0f3f6c] text-white">
                {isSubmitting ? "Recording..." : "Record Invoice"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL 5: Official Tax Invoice Slip View ─── */}
      <Dialog open={!!invoiceSlip} onOpenChange={() => setInvoiceSlip(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl p-6 sm:p-8">
          <div className="space-y-6">
            {/* Header with Platform details */}
            <div className="flex justify-between items-start border-b border-slate-200 dark:border-slate-800 pb-5">
              <div>
                <div className="flex items-center gap-2">
                  <div className="h-9 w-9 rounded-xl bg-[#145591] text-white flex items-center justify-center font-bold text-sm shadow-sm">
                    K5
                  </div>
                  <div>
                    <h3 className="font-extrabold text-lg text-slate-900 dark:text-white">KYP5 Assessment Platform</h3>
                    <p className="text-[11px] text-[#145591] font-semibold">Know Your Potential • Educational Analytics</p>
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground mt-2">
                  GSTIN: 07AAACK1234F1Z8 | Email: billing@kyp5.com
                </p>
              </div>

              <div className="text-right">
                <span className="text-xs font-bold uppercase tracking-wider text-[#145591] block">Tax Invoice</span>
                <div className="font-mono font-bold text-slate-900 dark:text-white text-base mt-0.5">
                  {invoiceSlip?.invoiceNumber}
                </div>
                <div className="mt-1">
                  <Badge
                    className={
                      invoiceSlip?.status === "PAID"
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-400/30 text-[10px] font-bold uppercase"
                        : "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-400/30 text-[10px] font-bold uppercase"
                    }
                  >
                    {invoiceSlip?.status}
                  </Badge>
                </div>
              </div>
            </div>

            {/* Billed To & Dates */}
            <div className="grid grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
              <div className="space-y-1">
                <span className="text-muted-foreground font-semibold uppercase text-[10px] block">Billed To (Institution):</span>
                <span className="font-bold text-slate-900 dark:text-white block text-sm">
                  {invoiceSlip?.institution?.name}
                </span>
                <span className="text-muted-foreground block font-mono">
                  Referral: <strong className="text-slate-800 dark:text-slate-200">{invoiceSlip?.institution?.referralCode}</strong>
                </span>
                {invoiceSlip?.institution?.email && (
                  <span className="text-muted-foreground block">{invoiceSlip?.institution?.email}</span>
                )}
                {invoiceSlip?.institution?.phone1 && (
                  <span className="text-muted-foreground block">Tel: {invoiceSlip?.institution?.phone1}</span>
                )}
              </div>

              <div className="text-right space-y-1">
                <span className="text-muted-foreground font-semibold uppercase text-[10px] block">Invoice Dates:</span>
                <p className="text-muted-foreground">
                  Issue Date: <strong className="text-slate-900 dark:text-white">{invoiceSlip?.issuedAt ? format(new Date(invoiceSlip.issuedAt), "dd MMM yyyy") : "-"}</strong>
                </p>
                <p className="text-muted-foreground">
                  Paid Date: <strong className="text-slate-900 dark:text-white">{invoiceSlip?.paidAt ? format(new Date(invoiceSlip.paidAt), "dd MMM yyyy") : "Pending"}</strong>
                </p>
                <p className="text-muted-foreground">
                  Currency: <strong className="text-slate-900 dark:text-white">{invoiceSlip?.currency}</strong>
                </p>
              </div>
            </div>

            {/* Subscription Line Item */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden text-xs">
              <table className="w-full text-left">
                <thead className="bg-slate-100 dark:bg-slate-900 text-slate-600 font-bold uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3.5">Plan / Description</th>
                    <th className="py-2.5 px-3.5 text-center">Quota</th>
                    <th className="py-2.5 px-3.5 text-right">Taxable Rate</th>
                    <th className="py-2.5 px-3.5 text-right">Total (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  <tr>
                    <td className="py-3 px-3.5">
                      <span className="font-bold text-slate-900 dark:text-white text-xs block">
                        {invoiceSlip?.subscription?.planName || "B2B SaaS Subscription Plan"} ({invoiceSlip?.subscription?.billingCycle || "ANNUAL"})
                      </span>
                      <span className="text-[11px] text-muted-foreground block mt-0.5">
                        Psychometric & Career Assessment Suite with auto PDF reports & counselor logging.
                      </span>
                    </td>
                    <td className="py-3 px-3.5 text-center font-bold">
                      {invoiceSlip?.subscription?.seatLimit || 100} Seats
                    </td>
                    <td className="py-3 px-3.5 text-right font-medium">
                      ₹{invoiceSlip?.financialBreakdown ? invoiceSlip.financialBreakdown.subtotal.toLocaleString() : Math.round((invoiceSlip?.amount || 0) / 1.18).toLocaleString()}
                    </td>
                    <td className="py-3 px-3.5 text-right font-bold text-slate-900 dark:text-white">
                      ₹{invoiceSlip?.financialBreakdown ? invoiceSlip.financialBreakdown.subtotal.toLocaleString() : Math.round((invoiceSlip?.amount || 0) / 1.18).toLocaleString()}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Financial Totals */}
            <div className="flex justify-between items-start gap-4">
              <div className="text-xs text-muted-foreground max-w-xs space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-300 block">System Generated Invoice:</span>
                <p className="text-[11px] leading-relaxed">
                  This document serves as an official proof of payment for the institutional software license.
                </p>
              </div>

              <div className="w-64 space-y-1.5 text-xs text-right">
                <div className="flex justify-between text-muted-foreground">
                  <span>Taxable Subtotal:</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    ₹{invoiceSlip?.financialBreakdown ? invoiceSlip.financialBreakdown.subtotal.toLocaleString() : Math.round((invoiceSlip?.amount || 0) / 1.18).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>CGST (9%):</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    ₹{invoiceSlip?.financialBreakdown ? invoiceSlip.financialBreakdown.cgst.toLocaleString() : Math.round(((invoiceSlip?.amount || 0) - (invoiceSlip?.amount || 0) / 1.18) / 2).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>SGST (9%):</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    ₹{invoiceSlip?.financialBreakdown ? invoiceSlip.financialBreakdown.sgst.toLocaleString() : Math.round(((invoiceSlip?.amount || 0) - (invoiceSlip?.amount || 0) / 1.18) / 2).toLocaleString()}
                  </span>
                </div>
                <div className="border-t border-slate-200 dark:border-slate-800 pt-2 flex justify-between items-baseline font-bold">
                  <span className="text-slate-900 dark:text-white text-sm">Grand Total:</span>
                  <span className="font-extrabold text-xl text-[#145591] dark:text-blue-400">
                    ₹{invoiceSlip?.amount.toLocaleString()} {invoiceSlip?.currency}
                  </span>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex justify-between items-center pt-3 border-t border-slate-200 dark:border-slate-800">
              <Button
                variant="outline"
                size="sm"
                onClick={() => openAdminInvoicePrintSlip(invoiceSlip?.id)}
                className="gap-1.5 text-xs font-bold"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#145591]" />
                <span>Open Printable Slip Tab</span>
              </Button>

              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => window.print()} className="gap-1.5 text-xs font-bold">
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print Slip</span>
                </Button>
                <Button size="sm" onClick={() => setInvoiceSlip(null)} className="text-xs font-bold">
                  Close
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL 6: Suspend / Reactivate Confirmation AlertDialog ─── */}
      <AlertDialog open={suspendModalOpen} onOpenChange={setSuspendModalOpen}>
        <AlertDialogContent className="sm:max-w-md rounded-2xl p-6">
          <AlertDialogHeader>
            <div className="flex items-center gap-3">
              <div
                className={`p-3 rounded-2xl ${
                  suspendTargetInst?.subscription?.status === "SUSPENDED"
                    ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                    : "bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800"
                }`}
              >
                {suspendTargetInst?.subscription?.status === "SUSPENDED" ? (
                  <PlayCircle className="h-6 w-6" />
                ) : (
                  <PauseCircle className="h-6 w-6" />
                )}
              </div>
              <div>
                <AlertDialogTitle className="text-lg font-bold text-slate-900 dark:text-white">
                  {suspendTargetInst?.subscription?.status === "SUSPENDED"
                    ? "Reactivate Subscription"
                    : "Suspend Subscription"}
                </AlertDialogTitle>
                <p className="text-xs text-muted-foreground font-mono">
                  {suspendTargetInst?.name} (Ref: {suspendTargetInst?.referralCode})
                </p>
              </div>
            </div>
            <AlertDialogDescription className="text-xs text-slate-600 dark:text-slate-400 pt-3 leading-relaxed">
              {suspendTargetInst?.subscription?.status === "SUSPENDED" ? (
                <span>
                  Are you sure you want to <strong>reactivate</strong> the subscription for <strong>{suspendTargetInst?.name}</strong>? This will immediately restore active portal access, test-taking permissions, and counseling logs for all enrolled students.
                </span>
              ) : (
                <span>
                  Are you sure you want to <strong>suspend</strong> the subscription for <strong>{suspendTargetInst?.name}</strong>? During suspension, students and staff from this institution will temporarily lose access to take assessments and download reports until reactivated.
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter className="pt-4 gap-2 sm:gap-0">
            <AlertDialogCancel
              disabled={isSuspending}
              onClick={() => {
                setSuspendModalOpen(false);
                setSuspendTargetInst(null);
              }}
              className="rounded-xl text-xs font-semibold"
            >
              Cancel
            </AlertDialogCancel>
            <Button
              disabled={isSuspending}
              onClick={confirmToggleSuspend}
              className={`rounded-xl text-xs font-bold gap-1.5 ${
                suspendTargetInst?.subscription?.status === "SUSPENDED"
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                  : "bg-rose-600 hover:bg-rose-700 text-white shadow-sm"
              }`}
            >
              {isSuspending ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : suspendTargetInst?.subscription?.status === "SUSPENDED" ? (
                <PlayCircle className="h-3.5 w-3.5" />
              ) : (
                <PauseCircle className="h-3.5 w-3.5" />
              )}
              <span>
                {isSuspending
                  ? "Updating..."
                  : suspendTargetInst?.subscription?.status === "SUSPENDED"
                  ? "Reactivate Plan"
                  : "Suspend Plan"}
              </span>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </MainLayout>
  );
}

interface TableProps {
  loading: boolean;
  subscriptions: InstitutionRow[];
  onUpgrade: (inst: InstitutionRow) => void;
  onExtend: (inst: InstitutionRow) => void;
  onQuota: (inst: InstitutionRow) => void;
  onToggleSuspend: (inst: InstitutionRow) => void;
  getPlanBadge: (code?: string) => React.ReactNode;
  getStatusBadge: (sub: SubscriptionData | null) => React.ReactNode;
}

function SubscriptionTable({
  loading,
  subscriptions,
  onUpgrade,
  onExtend,
  onQuota,
  onToggleSuspend,
  getPlanBadge,
  getStatusBadge,
}: TableProps) {
  return (
    <Card className="border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-bold uppercase tracking-wider">
            <tr>
              <th className="py-3.5 px-4">Institution</th>
              <th className="py-3.5 px-4">Active Plan</th>
              <th className="py-3.5 px-4">Cycle</th>
              <th className="py-3.5 px-4">Student Capacity</th>
              <th className="py-3.5 px-4">Status & Validity</th>
              <th className="py-3.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
            {loading ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-muted-foreground">
                  <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2 text-[#145591]" />
                  <span>Loading institution subscription data...</span>
                </td>
              </tr>
            ) : subscriptions.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-muted-foreground">
                  No institution subscriptions found.
                </td>
              </tr>
            ) : (
              subscriptions.map((inst) => {
                const sub = inst.subscription;
                const seatLimit = sub?.seatLimit || 100;
                const usedSeats = inst.studentCount;
                const percent = Math.min(Math.round((usedSeats / seatLimit) * 100), 100);

                return (
                  <tr key={inst.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                    {/* Institution info */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-[#145591] to-[#0f3f6c] text-white flex items-center justify-center font-bold text-xs uppercase shrink-0 shadow-sm">
                          {inst.name.slice(0, 2)}
                        </div>
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white text-sm">
                            {inst.name}
                          </div>
                          <div className="text-[11px] text-muted-foreground flex items-center gap-2">
                            <span>Ref: <strong className="font-mono text-slate-700 dark:text-slate-300">{inst.referralCode}</strong></span>
                            {inst.email && <span>• {inst.email}</span>}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Plan Badge */}
                    <td className="py-3.5 px-4">
                      {getPlanBadge(sub?.planCode)}
                    </td>

                    {/* Cycle */}
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                      <span className="font-semibold text-xs">
                        {sub?.billingCycle === "ANNUAL" ? "Annual" : "Monthly"}
                      </span>
                    </td>

                    {/* Student Capacity Progress */}
                    <td className="py-3.5 px-4 min-w-[160px]">
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="font-bold text-slate-800 dark:text-slate-200">
                            {usedSeats} / {seatLimit}
                          </span>
                          <span className="text-muted-foreground">{percent}%</span>
                        </div>
                        <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              percent > 90 ? "bg-amber-500" : "bg-emerald-500"
                            }`}
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    {/* Status & Validity */}
                    <td className="py-3.5 px-4">
                      <div className="space-y-1">
                        <div>{getStatusBadge(sub)}</div>
                        {sub?.currentPeriodEnd && (
                          <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            <span>Expiry: {format(new Date(sub.currentPeriodEnd), "dd MMM yyyy")}</span>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Actions Menu */}
                    <td className="py-3.5 px-4 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg">
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48 rounded-xl">
                          <DropdownMenuLabel className="text-xs">Subscription Controls</DropdownMenuLabel>
                          <DropdownMenuSeparator />

                          <DropdownMenuItem
                            onClick={() => onUpgrade(inst)}
                            className="text-xs gap-2 font-medium cursor-pointer"
                          >
                            <Sparkles className="h-3.5 w-3.5 text-[#145591]" />
                            <span>Change / Upgrade Plan</span>
                          </DropdownMenuItem>

                          <DropdownMenuItem
                            onClick={() => onExtend(inst)}
                            className="text-xs gap-2 font-medium cursor-pointer"
                          >
                            <Clock className="h-3.5 w-3.5 text-blue-600" />
                            <span>Extend Expiry Date</span>
                          </DropdownMenuItem>

                          <DropdownMenuItem
                            onClick={() => onQuota(inst)}
                            className="text-xs gap-2 font-medium cursor-pointer"
                          >
                            <Users className="h-3.5 w-3.5 text-emerald-600" />
                            <span>Adjust Seat Quota</span>
                          </DropdownMenuItem>

                          <DropdownMenuSeparator />

                          <DropdownMenuItem
                            onClick={() => onToggleSuspend(inst)}
                            className={`text-xs gap-2 font-medium cursor-pointer ${
                              sub?.status === "SUSPENDED" ? "text-emerald-600" : "text-rose-600"
                            }`}
                          >
                            {sub?.status === "SUSPENDED" ? (
                              <>
                                <PlayCircle className="h-3.5 w-3.5" />
                                <span>Reactivate Subscription</span>
                              </>
                            ) : (
                              <>
                                <PauseCircle className="h-3.5 w-3.5" />
                                <span>Suspend Subscription</span>
                              </>
                            )}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
