import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  useTenantTestsQuery,
  useCreateTenantTestMutation,
  useUpdateTenantTestMutation,
  useDeleteTenantTestMutation,
  useRegenerateTenantTestLinkMutation,
  useUpdateTenantTestPasscodeMutation,
  useTenantDashboardQuery,
} from "../hooks/useTenantData";
import {
  FileQuestion,
  Plus,
  Search,
  Copy,
  Check,
  ExternalLink,
  MoreVertical,
  Clock,
  HelpCircle,
  Users,
  Lock,
  RefreshCw,
  Trash2,
  Edit3,
  ShieldCheck,
  Share2,
  AlertCircle,
  Sparkles,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Shuffle,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Badge } from "../components/ui/badge";
import { Card, CardContent } from "../components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { toast } from "sonner";

export default function InstitutionTests() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [shareModalTest, setShareModalTest] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [regenerateTarget, setRegenerateTarget] = useState(null);
  const [regenerateExpiryOption, setRegenerateExpiryOption] = useState("24h");
  const [regenerateCustomDate, setRegenerateCustomDate] = useState("");
  const [regeneratePasscode, setRegeneratePasscode] = useState("");
  const [passcodeTarget, setPasscodeTarget] = useState(null);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [tabFilter, setTabFilter] = useState("all"); // "all" | "custom" | "superadmin"
  const [viewMode, setViewMode] = useState("grid"); // "grid" | "table"

  const { data: testsData, isLoading } = useTenantTestsQuery(search);
  const { data: dashboardData } = useTenantDashboardQuery();
  const deleteMutation = useDeleteTenantTestMutation();
  const regenerateMutation = useRegenerateTenantTestLinkMutation();
  const updatePasscodeMutation = useUpdateTenantTestPasscodeMutation();

  const tests = Array.isArray(testsData)
    ? testsData
    : Array.isArray(testsData?.data)
    ? testsData.data
    : Array.isArray(testsData?.items)
    ? testsData.items
    : [];

  const quota = dashboardData?.stats?.seatQuota || {
    usedSeats: dashboardData?.stats?.totalStudents || 0,
    seatLimit: 100,
  };

  const customTests = tests.filter((t) => !t.isSuperAdminTest);
  const superAdminTests = tests.filter((t) => t.isSuperAdminTest);

  const displayedTests = tests.filter((t) => {
    if (tabFilter === "custom") return !t.isSuperAdminTest;
    if (tabFilter === "superadmin") return t.isSuperAdminTest;
    return true;
  });

  const handleCopyLink = (test) => {
    if (!test.shareUrl) return;
    navigator.clipboard.writeText(test.shareUrl);
    setCopiedId(test.id);
    toast.success("Student test link copied to clipboard!");
    setTimeout(() => setCopiedId(null), 2500);
  };

  const handleOpenCreate = () => {
    navigate("/tests/new");
  };

  const handleOpenEdit = (test) => {
    if (test.isSuperAdminTest) {
      toast.error("Super Admin assessments cannot be modified.");
      return;
    }
    navigate(`/tests/${test.id}/edit`);
  };

  const handleConfirmDelete = async (testId) => {
    try {
      await deleteMutation.mutateAsync(testId);
      toast.success("Test deleted successfully.");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to delete test.");
    }
  };

  const handleOpenRegenerate = (test) => {
    setRegenerateTarget(test);
    setRegeneratePasscode(test?.passcode || "");
  };

  const handleOpenPasscodeModal = (test) => {
    setPasscodeTarget(test);
    setPasscodeInput(test?.passcode || "");
  };

  const generateRandomPasscode = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  };

  const handleSavePasscode = async (newCode) => {
    if (!passcodeTarget) return;
    try {
      const trimmed = newCode !== undefined ? String(newCode).trim() : passcodeInput.trim();
      const res = await updatePasscodeMutation.mutateAsync({
        testId: passcodeTarget.id,
        passcode: trimmed || null,
      });
      toast.success(
        res?.message ||
          (trimmed ? "Passcode protection saved!" : "Passcode protection removed.")
      );
      setPasscodeTarget(null);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to update passcode.");
    }
  };

  const handleConfirmRegenerate = async (testId) => {
    try {
      const res = await regenerateMutation.mutateAsync({
        testId,
        expiryOption: regenerateExpiryOption,
        customExpiryDate: regenerateExpiryOption === "custom" ? regenerateCustomDate : undefined,
        passcode: regeneratePasscode.trim() || null,
      });
      toast.success("Student access link regenerated with updated expiry!");
      if (shareModalTest?.id === testId && res.data) {
        setShareModalTest((prev) => ({
          ...prev,
          accessCode: res.data.accessCode,
          shareUrl: res.data.shareUrl,
          expiresAt: res.data.expiresAt,
          isExpired: res.data.isExpired,
          passcode: res.data.passcode,
          hasPasscode: res.data.hasPasscode,
        }));
      }
      setRegenerateTarget(null);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to regenerate link.");
    }
  };

  const handleWhatsAppShare = (test) => {
    if (!test.shareUrl) return;
    const msg = encodeURIComponent(
      `Hello Students, here is your invitation to take the ${test.title} on KYP5: ${test.shareUrl}`
    );
    window.open(`https://api.whatsapp.com/send?text=${msg}`, "_blank");
  };

  return (
    <div className="space-y-6">
      {/* 1. Header Banner & Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card border rounded-2xl p-6 shadow-xs">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <FileQuestion className="h-6 w-6 text-primary" />
            Assessments & Tests Management
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            Browse Super Admin psychometric tests or create custom assessments with private student invite links.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button onClick={handleOpenCreate} className="gap-2 shadow-xs text-xs font-semibold">
            <Plus className="h-4 w-4" /> Create Custom Test
          </Button>
        </div>
      </div>

      {/* 2. Super Admin-Style Metrics KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 border bg-card">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground font-semibold">Total Assessments</span>
            <FileQuestion className="h-4 w-4 text-primary" />
          </div>
          <p className="text-2xl font-bold mt-2">{tests.length}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Platform & custom library</p>
        </Card>

        <Card className="p-4 border bg-card">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground font-semibold">My Custom Tests</span>
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold mt-2 text-emerald-600">{customTests.length}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Created by your institution</p>
        </Card>

        <Card className="p-4 border bg-card">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground font-semibold">Super Admin Tests</span>
            <Sparkles className="h-4 w-4 text-purple-600" />
          </div>
          <p className="text-2xl font-bold mt-2 text-purple-700">{superAdminTests.length}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">KYP5 Standard standardized</p>
        </Card>

        <Card className="p-4 border bg-card">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground font-semibold">Student Quota</span>
            <Users className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-bold mt-2">
            {quota.usedSeats} <span className="text-xs font-normal text-muted-foreground">/ {quota.seatLimit}</span>
          </p>
          <div className="w-full bg-muted rounded-full h-1.5 mt-2 overflow-hidden">
            <div
              className="bg-primary h-full rounded-full transition-all"
              style={{
                width: `${Math.min(100, Math.round((quota.usedSeats / (quota.seatLimit || 1)) * 100))}%`,
              }}
            />
          </div>
        </Card>
      </div>

      {/* 3. Filter Tabs, Search Bar & Grid/Table Switcher */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        {/* Filter Pills */}
        <div className="inline-flex items-center p-1 bg-muted/60 rounded-xl border border-border/50 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTabFilter("all")}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              tabFilter === "all"
                ? "bg-background text-foreground shadow-xs font-bold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            All Assessments ({tests.length})
          </button>
          <button
            type="button"
            onClick={() => setTabFilter("custom")}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              tabFilter === "custom"
                ? "bg-background text-emerald-700 shadow-xs font-bold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            My Custom Tests ({customTests.length})
          </button>
          <button
            type="button"
            onClick={() => setTabFilter("superadmin")}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              tabFilter === "superadmin"
                ? "bg-background text-purple-700 shadow-xs font-bold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Super Admin Tests ({superAdminTests.length})
          </button>
        </div>

        {/* Search & View Mode */}
        <div className="flex items-center gap-3">
          <div className="relative flex-1 sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search assessments..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 text-xs h-9"
            />
          </div>

          <div className="flex items-center border rounded-lg p-0.5 bg-muted/40 shrink-0">
            <Button
              variant={viewMode === "grid" ? "secondary" : "ghost"}
              size="icon"
              className="h-8 w-8 rounded-md"
              onClick={() => setViewMode("grid")}
              title="Grid View"
            >
              <LayoutGrid className="h-4 w-4" />
            </Button>
            <Button
              variant={viewMode === "table" ? "secondary" : "ghost"}
              size="icon"
              className="h-8 w-8 rounded-md"
              onClick={() => setViewMode("table")}
              title="Table View"
            >
              <List className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* 4. Tests Content (Grid or Table) */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-56 border rounded-2xl bg-muted/30 animate-pulse" />
          ))}
        </div>
      ) : displayedTests.length === 0 ? (
        <div className="text-center py-20 border rounded-2xl border-dashed bg-muted/10 p-8 space-y-3">
          <FileQuestion className="h-12 w-12 text-muted-foreground/30 mx-auto" />
          <h3 className="text-base font-semibold">
            {tabFilter === "superadmin"
              ? "No Super Admin Tests Found"
              : tabFilter === "custom"
              ? "No Custom Tests Created Yet"
              : "No Assessments Available"}
          </h3>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            {tabFilter === "superadmin"
              ? "Platform assessments published by the Super Admin will appear here for student sharing."
              : "Create custom assessments for your students, generate direct invite links, and track their results."}
          </p>
          {tabFilter !== "superadmin" && (
            <Button onClick={handleOpenCreate} size="sm" className="gap-2 text-xs">
              <Plus className="h-4 w-4" /> Create Your First Test
            </Button>
          )}
        </div>
      ) : viewMode === "grid" ? (
        /* GRID VIEW */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {displayedTests.map((test) => (
            <Card
              key={test.id}
              className={`hover:shadow-md transition-shadow flex flex-col justify-between overflow-hidden border ${
                test.isSuperAdminTest ? "border-purple-200/80 bg-purple-50/10" : "border-border"
              }`}
            >
              <CardContent className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    {test.isSuperAdminTest ? (
                      <Badge
                        variant="outline"
                        className="text-[11px] font-semibold border-purple-300 text-purple-700 bg-purple-50"
                      >
                        <Sparkles className="h-3 w-3 mr-1 text-purple-600" /> Super Admin Assessment
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-[11px] font-normal border-primary/30 text-primary bg-primary/5"
                      >
                        <ShieldCheck className="h-3 w-3 mr-1" /> Custom Assessment
                      </Badge>
                    )}
                    <h3 className="font-semibold text-base line-clamp-1">{test.title}</h3>
                  </div>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8">
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {test.isSuperAdminTest ? (
                        <>
                          <DropdownMenuItem onClick={() => navigate(`/tests/${test.id}/questions`)}>
                            <Eye className="h-4 w-4 mr-2 text-purple-600" /> View Questions & Scoring
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setShareModalTest(test)}>
                            <Share2 className="h-4 w-4 mr-2" /> Share Link & QR
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleOpenPasscodeModal(test)}>
                            <Lock className="h-4 w-4 mr-2 text-amber-600" /> {test.hasPasscode ? "Update Passcode" : "Set Passcode"}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleOpenRegenerate(test)}>
                            <RefreshCw className="h-4 w-4 mr-2 text-primary" /> Regenerate Link & Expiry
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleCopyLink(test)}>
                            <Copy className="h-4 w-4 mr-2" /> Copy Student Link
                          </DropdownMenuItem>
                        </>
                      ) : (
                        <>
                          <DropdownMenuItem onClick={() => navigate(`/tests/${test.id}/questions`)}>
                            <HelpCircle className="h-4 w-4 mr-2" /> Manage Questions
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleOpenEdit(test)}>
                            <Edit3 className="h-4 w-4 mr-2" /> Edit Details
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setShareModalTest(test)}>
                            <Share2 className="h-4 w-4 mr-2" /> Share Link & QR
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleOpenPasscodeModal(test)}>
                            <Lock className="h-4 w-4 mr-2 text-amber-600" /> {test.hasPasscode ? "Update Passcode" : "Set Passcode"}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleOpenRegenerate(test)}>
                            <RefreshCw className="h-4 w-4 mr-2" /> Regenerate Link & Expiry
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => setDeleteTarget(test)} className="text-destructive">
                            <Trash2 className="h-4 w-4 mr-2" /> Delete
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <div className="grid grid-cols-3 gap-2 py-2 border-y text-center text-xs">
                  <div>
                    <span className="text-muted-foreground flex items-center justify-center gap-1">
                      <Clock className="h-3 w-3" /> Duration
                    </span>
                    <span className="font-semibold mt-0.5 block">{test.duration}m</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground flex items-center justify-center gap-1">
                      <HelpCircle className="h-3 w-3" /> Questions
                    </span>
                    <span className="font-semibold mt-0.5 block">
                      {test.questionsToDisplay && test.questionsToDisplay < test.questionCount ? (
                        <span title={`Question pool: ${test.questionsToDisplay} randomly selected per attempt from ${test.questionCount} bank questions`}>
                          {test.questionsToDisplay} <span className="text-[10px] text-muted-foreground font-normal">/ {test.questionCount}</span>
                        </span>
                      ) : (
                        test.questionCount
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground flex items-center justify-center gap-1">
                      <Users className="h-3 w-3" /> Attempts
                    </span>
                    <span className="font-semibold mt-0.5 block">{test.totalAttempts || 0}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {test.questionsToDisplay && test.questionsToDisplay < test.questionCount && (
                    <div className="flex items-center gap-1 text-[11px] font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-md border border-primary/20">
                      <Shuffle className="h-3 w-3 text-primary" /> Pool: {test.questionsToDisplay} Qs
                    </div>
                  )}

                  {test.hasPasscode && (
                    <div className="flex items-center gap-1 text-[11px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200/50">
                      <Lock className="h-3 w-3" /> Passcode Protected
                    </div>
                  )}

                  {test.isExpired ? (
                    <div className="flex items-center gap-1 text-[11px] font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                      <AlertCircle className="h-3 w-3 text-rose-600" /> Link Expired
                    </div>
                  ) : test.expiresAt ? (
                    <div className="flex items-center gap-1 text-[11px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200/60">
                      <Clock className="h-3 w-3 text-blue-600" />
                      <span>
                        Expires:{" "}
                        <strong className="font-semibold">
                          {new Date(test.expiresAt).toLocaleDateString("en-IN", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </strong>
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 text-[10px] text-muted-foreground px-1">
                      <Clock className="h-2.5 w-2.5 text-muted-foreground/60" />
                      <span>No Link Expiry</span>
                    </div>
                  )}
                </div>

                {/* Direct Share Link Box */}
                <div className="bg-muted/40 p-2.5 rounded-lg border space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="font-medium">Student Invite Link:</span>
                    <span className="font-mono text-[10px] text-primary">{test.accessCode}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      readOnly
                      value={test.shareUrl || ""}
                      className="h-8 text-xs font-mono bg-background"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 px-2.5 shrink-0"
                      onClick={() => handleCopyLink(test)}
                    >
                      {copiedId === test.id ? (
                        <Check className="h-3.5 w-3.5 text-green-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>

                {/* Primary Action Button (Navigates to Dedicated Question Page) */}
                {test.isSuperAdminTest ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigate(`/tests/${test.id}/questions`)}
                    className="w-full gap-2 text-xs font-semibold border-purple-300 text-purple-700 hover:bg-purple-50 hover:text-purple-800"
                  >
                    <Eye className="h-4 w-4" /> View Questions ({test.questionCount || 0})
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => navigate(`/tests/${test.id}/questions`)}
                    className="w-full gap-2 text-xs font-semibold"
                  >
                    <HelpCircle className="h-4 w-4" /> Manage Questions ({test.questionCount || 0})
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        /* TABLE VIEW */
        <Card className="border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/50 border-b text-muted-foreground font-semibold">
                <tr>
                  <th className="p-3.5 pl-5">Assessment</th>
                  <th className="p-3.5">Source</th>
                  <th className="p-3.5 text-center">Duration</th>
                  <th className="p-3.5 text-center">Questions</th>
                  <th className="p-3.5 text-center">Attempts</th>
                  <th className="p-3.5">Invite Link</th>
                  <th className="p-3.5 text-right pr-5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {displayedTests.map((test) => (
                  <tr key={test.id} className="hover:bg-muted/20 transition-colors">
                    <td className="p-3.5 pl-5 font-semibold text-foreground">
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-center gap-2">
                          <span>{test.title}</span>
                          {test.hasPasscode && (
                            <span title="Passcode Protected">
                              <Lock className="h-3 w-3 text-amber-600" />
                            </span>
                          )}
                        </div>
                        {test.isExpired ? (
                          <span className="text-[10px] text-rose-600 font-bold flex items-center gap-1">
                            <AlertCircle className="h-2.5 w-2.5" /> Link Expired
                          </span>
                        ) : test.expiresAt ? (
                          <span className="text-[10px] text-blue-600 font-medium flex items-center gap-1">
                            <Clock className="h-2.5 w-2.5" /> Expires {new Date(test.expiresAt).toLocaleDateString()}
                          </span>
                        ) : (
                          <span className="text-[10px] text-muted-foreground">No Expiry</span>
                        )}
                      </div>
                    </td>
                    <td className="p-3.5">
                      {test.isSuperAdminTest ? (
                        <Badge variant="outline" className="text-[10px] border-purple-300 text-purple-700 bg-purple-50">
                          <Sparkles className="h-2.5 w-2.5 mr-1" /> Super Admin
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] border-primary/30 text-primary bg-primary/5">
                          <ShieldCheck className="h-2.5 w-2.5 mr-1" /> Custom
                        </Badge>
                      )}
                    </td>
                    <td className="p-3.5 text-center font-medium">{test.duration}m</td>
                    <td className="p-3.5 text-center font-bold text-primary">
                      {test.questionsToDisplay && test.questionsToDisplay < test.questionCount ? (
                        <span>
                          {test.questionsToDisplay} <span className="text-[10px] text-muted-foreground font-normal">/ {test.questionCount}</span>
                        </span>
                      ) : (
                        test.questionCount
                      )}
                    </td>
                    <td className="p-3.5 text-center font-medium">{test.totalAttempts || 0}</td>
                    <td className="p-3.5 max-w-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] truncate max-w-[150px] text-muted-foreground">
                          {test.shareUrl}
                        </span>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6 shrink-0"
                          onClick={() => handleCopyLink(test)}
                        >
                          {copiedId === test.id ? (
                            <Check className="h-3 w-3 text-green-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </Button>
                      </div>
                    </td>
                    <td className="p-3.5 text-right pr-5">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant={test.isSuperAdminTest ? "outline" : "default"}
                          onClick={() => navigate(`/tests/${test.id}/questions`)}
                          className={`h-7 px-2.5 text-xs gap-1 ${
                            test.isSuperAdminTest
                              ? "border-purple-200 text-purple-700 hover:bg-purple-50"
                              : ""
                          }`}
                        >
                          {test.isSuperAdminTest ? <Eye className="h-3 w-3" /> : <HelpCircle className="h-3 w-3" />}
                          <span>{test.isSuperAdminTest ? "View Questions" : "Manage"}</span>
                        </Button>

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-7 w-7">
                              <MoreVertical className="h-3.5 w-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => setShareModalTest(test)}>
                              <Share2 className="h-3.5 w-3.5 mr-2" /> Share Link & QR
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleOpenPasscodeModal(test)}>
                              <Lock className="h-3.5 w-3.5 mr-2 text-amber-600" /> {test.hasPasscode ? "Update Passcode" : "Set Passcode"}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleOpenRegenerate(test)}>
                              <RefreshCw className="h-3.5 w-3.5 mr-2 text-primary" /> Regenerate Link & Expiry
                            </DropdownMenuItem>
                            {!test.isSuperAdminTest && (
                              <>
                                <DropdownMenuItem onClick={() => handleOpenEdit(test)}>
                                  <Edit3 className="h-3.5 w-3.5 mr-2" /> Edit Details
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => setDeleteTarget(test)} className="text-destructive">
                                  <Trash2 className="h-3.5 w-3.5 mr-2" /> Delete
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* 6. Share Link & QR Modal */}
      {shareModalTest && (
        <Dialog open={Boolean(shareModalTest)} onOpenChange={(open) => !open && setShareModalTest(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <Share2 className="h-5 w-5 text-primary" /> Share Assessment
              </DialogTitle>
              <DialogDescription className="text-xs">
                Share this direct invite link with your students.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4 text-xs">
              <div className="p-3 bg-muted/40 rounded-xl space-y-2">
                <p className="font-semibold text-foreground">{shareModalTest.title}</p>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={shareModalTest.shareUrl || ""}
                    className="font-mono text-xs bg-background h-8"
                  />
                  <Button size="sm" onClick={() => handleCopyLink(shareModalTest)} className="h-8 gap-1">
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </Button>
                </div>
              </div>

              {/* QR Code */}
              <div className="text-center p-4 bg-muted/20 border rounded-xl space-y-2">
                <p className="font-semibold">Scan QR Code from Mobile</p>
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(
                    shareModalTest.shareUrl || ""
                  )}`}
                  alt="QR Code"
                  className="w-36 h-36 mx-auto rounded-lg border bg-white p-2 shadow-xs"
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-2">
                <Button
                  variant="outline"
                  onClick={() => handleWhatsAppShare(shareModalTest)}
                  className="flex-1 gap-2 border-green-500/30 text-green-700 hover:bg-green-50"
                >
                  Share via WhatsApp
                </Button>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setShareModalTest(null)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* 7. Regenerate Link Confirmation & Expiry Dialog */}
      {regenerateTarget && (
        <Dialog open={Boolean(regenerateTarget)} onOpenChange={(open) => !open && setRegenerateTarget(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <div className="w-10 h-10 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mb-1">
                <RefreshCw className="h-5 w-5" />
              </div>
              <DialogTitle className="text-base font-bold">
                Regenerate Student Access Link & Set Expiry
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground leading-relaxed pt-1">
                Generate a fresh secure link for <span className="font-semibold text-foreground">"{regenerateTarget?.title}"</span>.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2 text-xs">
              {/* Anti-Fraud Warning Callout */}
              <div className="p-3 bg-amber-50 border border-amber-200/80 rounded-xl space-y-1 text-amber-900">
                <div className="flex items-center gap-1.5 font-bold text-amber-800">
                  <ShieldCheck className="h-4 w-4 text-amber-600" />
                  <span>Anti-Fraud & Link Revocation</span>
                </div>
                <p className="text-[11px] leading-relaxed text-amber-800">
                  Regenerating will immediately revoke the current link ({regenerateTarget?.accessCode}) and its QR code. Any forwarded links or uncompleted attempts using the old link will be permanently blocked.
                </p>
              </div>

              {/* Expiry Selector */}
              <div className="space-y-2">
                <label className="font-semibold text-foreground flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-primary" />
                  Link Expiration Window (Reduces Fraud & Forwarding)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { id: "24h", label: "⚡ 24 Hours", desc: "Recommended for secure exams" },
                    { id: "3d", label: "🕒 3 Days", desc: "Short examination window" },
                    { id: "7d", label: "📅 7 Days", desc: "Standard 1-week validity" },
                    { id: "30d", label: "🗓️ 30 Days", desc: "Monthly assessment drive" },
                    { id: "never", label: "♾️ Never Expire", desc: "Permanent link" },
                    { id: "custom", label: "⚙️ Custom Date", desc: "Set exact date & time" },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRegenerateExpiryOption(opt.id)}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        regenerateExpiryOption === opt.id
                          ? "border-primary bg-primary/5 ring-1 ring-primary font-bold text-primary"
                          : "border-border hover:bg-muted/50 text-foreground"
                      }`}
                    >
                      <span className="block text-xs font-semibold">{opt.label}</span>
                      <span className="block text-[10px] text-muted-foreground mt-0.5">{opt.desc}</span>
                    </button>
                  ))}
                </div>

                {regenerateExpiryOption === "custom" && (
                  <div className="pt-2 space-y-1">
                    <label className="text-[11px] text-muted-foreground font-medium">Select Expiry Date & Time:</label>
                    <Input
                      type="datetime-local"
                      value={regenerateCustomDate}
                      onChange={(e) => setRegenerateCustomDate(e.target.value)}
                      min={new Date().toISOString().slice(0, 16)}
                      className="text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Optional Passcode Input */}
              <div className="space-y-1.5 pt-2 border-t">
                <label className="font-semibold text-foreground flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 text-amber-600" />
                    Invite Passcode (Optional — Prevents Link Misuse)
                  </span>
                  <button
                    type="button"
                    onClick={() => setRegeneratePasscode(generateRandomPasscode())}
                    className="text-[11px] font-semibold text-primary hover:underline"
                  >
                    Generate Random
                  </button>
                </label>
                <Input
                  type="text"
                  placeholder="Leave blank for no passcode, e.g. KYP2026"
                  value={regeneratePasscode}
                  onChange={(e) => setRegeneratePasscode(e.target.value)}
                  className="text-xs font-mono"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRegenerateTarget(null)}
                disabled={regenerateMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="gap-2"
                disabled={regenerateMutation.isPending || (regenerateExpiryOption === "custom" && !regenerateCustomDate)}
                onClick={() => handleConfirmRegenerate(regenerateTarget.id)}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${regenerateMutation.isPending ? "animate-spin" : ""}`} />
                {regenerateMutation.isPending ? "Generating..." : "Regenerate Secure Link"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* 7b. Set / Update Passcode Dialog (Works for Super Admin & Custom Tests) */}
      {passcodeTarget && (
        <Dialog open={Boolean(passcodeTarget)} onOpenChange={(open) => !open && setPasscodeTarget(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <div className="w-10 h-10 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mb-1">
                <Lock className="h-5 w-5" />
              </div>
              <DialogTitle className="text-base font-bold">
                {passcodeTarget?.hasPasscode ? "Update Invite Passcode" : "Set Invite Passcode"}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground leading-relaxed pt-1">
                Protect <span className="font-semibold text-foreground">"{passcodeTarget?.title}"</span> so only students with this passcode can start the assessment under your institution link.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2 text-xs">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-foreground">Access Passcode</label>
                  <button
                    type="button"
                    onClick={() => setPasscodeInput(generateRandomPasscode())}
                    className="text-[11px] font-semibold text-primary hover:underline"
                  >
                    Generate Random Code
                  </button>
                </div>
                <Input
                  type="text"
                  placeholder="e.g. KYP2026"
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  className="text-xs font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  Students opening your invite link will be asked to enter this passcode before starting the exam.
                </p>
              </div>
            </div>

            <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-between gap-2 pt-2">
              {passcodeTarget?.hasPasscode ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-destructive border-destructive/30 hover:bg-destructive/10"
                  disabled={updatePasscodeMutation.isPending}
                  onClick={() => handleSavePasscode("")}
                >
                  Remove Passcode
                </Button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2 justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPasscodeTarget(null)}
                  disabled={updatePasscodeMutation.isPending}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={updatePasscodeMutation.isPending || !passcodeInput.trim()}
                  onClick={() => handleSavePasscode()}
                >
                  {updatePasscodeMutation.isPending ? "Saving..." : "Save Passcode"}
                </Button>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* 8. Delete Assessment Confirmation Dialog */}
      {deleteTarget && (
        <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <div className="w-10 h-10 rounded-full bg-rose-50 text-destructive flex items-center justify-center mb-1">
                <Trash2 className="h-5 w-5" />
              </div>
              <DialogTitle className="text-base font-bold text-destructive">
                Delete Custom Assessment
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground leading-relaxed pt-2">
                Are you sure you want to permanently delete{" "}
                <span className="font-semibold text-foreground">"{deleteTarget?.title}"</span>?
                <br /><br />
                This assessment, along with all of its configured questions and student invite links, will be removed.
              </DialogDescription>
            </DialogHeader>

            <DialogFooter className="gap-2 sm:gap-0 pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDeleteTarget(null)}
                disabled={deleteMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="gap-2"
                disabled={deleteMutation.isPending}
                onClick={() => handleConfirmDelete(deleteTarget.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deleteMutation.isPending ? "Deleting..." : "Delete Test"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
