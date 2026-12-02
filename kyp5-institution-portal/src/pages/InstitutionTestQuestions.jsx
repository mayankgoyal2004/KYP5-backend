import React, { useState, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import * as XLSX from "xlsx";
import {
  useTenantTestDetailQuery,
  useTenantTestQuestionsQuery,
  useCreateTenantQuestionMutation,
  useUpdateTenantQuestionMutation,
  useDeleteTenantQuestionMutation,
  useBulkUploadTenantQuestionsMutation,
  useTenantAssessmentGroupsQuery,
} from "../hooks/useTenantData";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Badge } from "../components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../components/ui/dialog";
import {
  ArrowLeft,
  Search,
  Plus,
  Upload,
  Download,
  Trash2,
  Edit3,
  Clock,
  HelpCircle,
  FileQuestion,
  Users,
  Copy,
  Check,
  Sparkles,
  ShieldCheck,
  FileSpreadsheet,
  AlertCircle,
  Lock,
  Eye,
  CheckCircle2,
  X,
  ExternalLink,
  Shuffle,
} from "lucide-react";
import { toast } from "sonner";

export default function InstitutionTestQuestions() {
  const { testId } = useParams();
  const navigate = useNavigate();

  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState("questions"); // "questions" | "bulk" | "info"
  const [copiedLink, setCopiedLink] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState(null);

  // Bulk Upload State
  const [bulkFile, setBulkFile] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [parsedRows, setParsedRows] = useState([]);
  const [bulkError, setBulkError] = useState(null);
  const fileInputRef = useRef(null);

  // Queries & Mutations
  const { data: test, isLoading: isTestLoading } = useTenantTestDetailQuery(testId);
  const { data: rawQuestions = [], isLoading: isQuestionsLoading, refetch } = useTenantTestQuestionsQuery(testId);
  const { data: assessmentGroups = [] } = useTenantAssessmentGroupsQuery();

  const deleteMutation = useDeleteTenantQuestionMutation(testId);
  const bulkUploadMutation = useBulkUploadTenantQuestionsMutation(testId);

  const questions = Array.isArray(rawQuestions)
    ? rawQuestions
    : Array.isArray(rawQuestions?.data)
    ? rawQuestions.data
    : [];

  const filteredQuestions = questions.filter((q) =>
    (q.text || "").toLowerCase().includes(search.toLowerCase())
  );

  const isSuperAdminTest =
    Boolean(test?.isSuperAdminTest) ||
    test?.institutionId === null ||
    test?.source === "SUPER_ADMIN";

  const handleCopyLink = () => {
    if (!test?.shareUrl) return;
    navigator.clipboard.writeText(test.shareUrl);
    setCopiedLink(true);
    toast.success("Student invite link copied to clipboard!");
    setTimeout(() => setCopiedLink(false), 2500);
  };

  // Navigate to Question Form (matches Super Admin)
  const handleOpenAdd = () => {
    if (isSuperAdminTest) return;
    navigate(`/tests/${testId}/questions/new`);
  };

  const handleOpenEdit = (q) => {
    if (isSuperAdminTest) return;
    navigate(`/tests/${testId}/questions/${q.id}/edit`);
  };

  // Delete Question
  const handleConfirmDeleteQuestion = async (qId) => {
    if (isSuperAdminTest || !qId) return;
    try {
      await deleteMutation.mutateAsync(qId);
      toast.success("Question deleted.");
      setDeleteTargetId(null);
      refetch();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to delete question.");
    }
  };

  // Download Sample Template
  const handleDownloadSampleTemplate = () => {
    const sampleData = [
      {
        Question: "What type of problem solving energizes you the most?",
        "Option 1": "Building mechanical gadgets and coding algorithms",
        "Option 1 Group": "SCIENCE_PCM",
        "Option 1 Score": 2,
        "Option 2": "Analyzing business trends, balance sheets, and investments",
        "Option 2 Group": "COMMERCE",
        "Option 2 Score": 2,
        "Option 3": "Studying clinical biology, genetics, and health science",
        "Option 3 Group": "SCIENCE_PCB",
        "Option 3 Score": 2,
        "Option 4": "Debating public policy, history, and creative writing",
        "Option 4 Group": "HUMANITIES",
        "Option 4 Score": 2,
      },
      {
        Question: "In a team exhibition project, which responsibility would you choose?",
        "Option 1": "Designing software systems or physical circuits",
        "Option 1 Group": "SCIENCE_PCM",
        "Option 1 Score": 2,
        "Option 2": "Managing budget, sponsorship acquisition, and marketing",
        "Option 2 Group": "COMMERCE",
        "Option 2 Score": 2,
        "Option 3": "Conducting botany or medical diagnostic tests",
        "Option 3 Group": "SCIENCE_PCB",
        "Option 3 Score": 2,
        "Option 4": "Presenting social impact studies and public engagement",
        "Option 4 Group": "HUMANITIES",
        "Option 4 Score": 2,
      },
    ];

    const ws = XLSX.utils.json_to_sheet(sampleData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Questions");
    XLSX.writeFile(wb, "kyp5_questions_template_with_scoring.xlsx");
    toast.success("Sample template downloaded!");
  };

  // Bulk File Selection & Parsing
  const handleFileDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const files = e.dataTransfer.files;
    if (files.length > 0) processBulkFile(files[0]);
  };

  const processBulkFile = (file) => {
    setBulkFile(file);
    setBulkError(null);
    setParsedRows([]);

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target.result);
        const workbook = XLSX.read(data, { type: "array" });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const rawJson = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

        if (!rawJson || rawJson.length === 0) {
          setBulkError("Spreadsheet appears to be empty. Please check the file.");
          return;
        }

        const formatted = rawJson.map((row) => {
          const keys = Object.keys(row);
          const qKey = keys.find((k) => /question/i.test(k)) || keys[0];
          const qText = String(row[qKey] || "").trim();

          const optList = [];
          for (let i = 1; i <= 6; i++) {
            const optKey = keys.find((k) => new RegExp(`option\\s*${i}$`, "i").test(k.trim()));
            const groupKey = keys.find((k) => new RegExp(`option\\s*${i}\\s*(group|stream|domain)`, "i").test(k.trim()));
            const scoreKey = keys.find((k) => new RegExp(`option\\s*${i}\\s*(score|point|weight)`, "i").test(k.trim()));

            const optVal = optKey ? String(row[optKey] || "").trim() : "";
            const groupVal = groupKey ? String(row[groupKey] || "").trim().toUpperCase() : "";
            const scoreVal = scoreKey ? Number(row[scoreKey]) || 2 : 2;

            if (optVal) {
              const matchedGroup = assessmentGroups.find(
                (g) =>
                  g.code.toUpperCase() === groupVal ||
                  g.name.toUpperCase().includes(groupVal) ||
                  groupVal.includes(g.code.toUpperCase())
              );
              optList.push({
                text: optVal,
                groupId: matchedGroup?.id || undefined,
                score: matchedGroup?.id ? scoreVal : undefined,
                assessmentScores: matchedGroup?.id
                  ? [{ groupId: matchedGroup.id, score: scoreVal }]
                  : [],
              });
            }
          }

          return { question: qText, options: optList };
        });

        setParsedRows(formatted.filter((r) => r.question.length > 0 && r.options.length >= 2));
      } catch (err) {
        setBulkError("Failed to parse spreadsheet. Please ensure it is a valid .xlsx or .csv file.");
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleBulkUploadSubmit = async () => {
    if (parsedRows.length === 0) {
      toast.error("No valid questions to upload.");
      return;
    }

    try {
      const rowsPayload = parsedRows.map((r) => ({
        questionText: r.question,
        options: r.options.map((opt, idx) => ({
          text: opt.text,
          order: idx + 1,
          groupId: opt.groupId,
          score: opt.score,
          assessmentScores: opt.assessmentScores,
        })),
      }));

      await bulkUploadMutation.mutateAsync(rowsPayload);
      toast.success(`Successfully imported ${parsedRows.length} questions!`);
      setBulkFile(null);
      setParsedRows([]);
      setActiveTab("questions");
      refetch();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to bulk upload questions.");
    }
  };

  if (isTestLoading) {
    return (
      <div className="space-y-6">
        <div className="h-28 rounded-2xl bg-muted/40 animate-pulse" />
        <div className="h-64 rounded-2xl bg-muted/30 animate-pulse" />
      </div>
    );
  }

  if (!test) {
    return (
      <div className="text-center py-24 space-y-4">
        <FileQuestion className="h-12 w-12 text-muted-foreground/30 mx-auto" />
        <h2 className="text-lg font-bold">Assessment Not Found</h2>
        <p className="text-xs text-muted-foreground">The test requested does not exist or access is restricted.</p>
        <Button onClick={() => navigate("/tests")}>Back to Assessments</Button>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* 1. Breadcrumbs & Header Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate("/tests")}
            className="gap-2 text-xs font-semibold"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Tests
          </Button>
          <div className="h-4 w-px bg-border/60" />
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Link to="/tests" className="hover:text-foreground">Assessments</Link>
            <span>/</span>
            <span className="font-semibold text-foreground line-clamp-1">{test.title}</span>
            <span>/</span>
            <span className="text-primary font-medium">Question Bank</span>
          </div>
        </div>

        {/* Action Buttons */}
        {!isSuperAdminTest ? (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setActiveTab("bulk")}
              className="gap-1.5 text-xs font-semibold"
            >
              <Upload className="h-3.5 w-3.5" /> Bulk Import Excel
            </Button>
            <Button
              size="sm"
              onClick={handleOpenAdd}
              className="gap-1.5 text-xs font-semibold shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Add Question
            </Button>
          </div>
        ) : (
          <Badge variant="outline" className="text-xs font-medium border-purple-300 text-purple-700 bg-purple-50">
            <Sparkles className="h-3 w-3 mr-1 text-purple-600" /> Super Admin Standard • Read-Only
          </Badge>
        )}
      </div>

      {/* 2. Assessment Master Details Card */}
      <Card className={`border overflow-hidden ${isSuperAdminTest ? "border-purple-200/80 bg-purple-50/10" : ""}`}>
        <CardContent className="p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                {isSuperAdminTest ? (
                  <Badge variant="outline" className="text-[11px] font-semibold border-purple-300 text-purple-700 bg-purple-50">
                    <Sparkles className="h-3 w-3 mr-1 text-purple-600" /> Super Admin Assessment
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-[11px] font-normal border-primary/30 text-primary bg-primary/5">
                    <ShieldCheck className="h-3 w-3 mr-1" /> Custom Institution Test
                  </Badge>
                )}
                {test.hasPasscode && (
                  <Badge variant="outline" className="text-[11px] text-amber-700 border-amber-300 bg-amber-50">
                    <Lock className="h-2.5 w-2.5 mr-1" /> Passcode Protected
                  </Badge>
                )}
              </div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                {test.title}
              </h1>
              <p className="text-xs text-muted-foreground line-clamp-2 max-w-3xl">
                {(test.instructions || "")
                  .replace(/<[^>]*>/g, " ")
                  .replace(/&nbsp;/gi, " ")
                  .replace(/\s+/g, " ")
                  .trim() || "Standard psychometric assessment for candidate career mapping."}
              </p>
            </div>

            {/* Quick Metrics */}
            <div className="flex items-center gap-4 bg-muted/40 p-3 rounded-xl border shrink-0 text-xs">
              <div className="text-center px-2">
                <span className="text-muted-foreground flex items-center justify-center gap-1">
                  <Clock className="h-3.5 w-3.5" /> Duration
                </span>
                <span className="font-bold text-sm block mt-0.5">{test.duration}m</span>
              </div>
              <div className="h-8 w-px bg-border/60" />
              <div className="text-center px-2">
                <span className="text-muted-foreground flex items-center justify-center gap-1">
                  <HelpCircle className="h-3.5 w-3.5" /> Total In Bank
                </span>
                <span className="font-bold text-sm block mt-0.5 text-primary">{questions.length}</span>
              </div>
              {test.questionsToDisplay && test.questionsToDisplay < questions.length && (
                <>
                  <div className="h-8 w-px bg-border/60" />
                  <div className="text-center px-2">
                    <span className="text-muted-foreground flex items-center justify-center gap-1">
                      <Shuffle className="h-3.5 w-3.5 text-purple-600" /> Served / Attempt
                    </span>
                    <span className="font-bold text-sm block mt-0.5 text-purple-600">{test.questionsToDisplay}</span>
                  </div>
                </>
              )}
              <div className="h-8 w-px bg-border/60" />
              <div className="text-center px-2">
                <span className="text-muted-foreground flex items-center justify-center gap-1">
                  <Users className="h-3.5 w-3.5" /> Attempts
                </span>
                <span className="font-bold text-sm block mt-0.5">{test.totalAttempts || 0}</span>
              </div>
            </div>
          </div>

          {test.questionsToDisplay && test.questionsToDisplay < questions.length && (
            <div className="flex items-center gap-2.5 p-3 bg-primary/5 border border-primary/20 rounded-xl text-xs text-foreground">
              <Shuffle className="h-4 w-4 text-primary shrink-0" />
              <span>
                <strong>Question Bank Pool Active:</strong> Each student attempt will randomly receive a distinct shuffle of <strong>{test.questionsToDisplay} questions</strong> sampled dynamically from this {questions.length}-question bank.
              </span>
            </div>
          )}

          {/* Direct Student Share Link Box */}
          <div className="pt-3 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground font-medium">Student Share Link:</span>
              <span className="font-mono text-xs bg-muted px-2 py-0.5 rounded text-foreground font-semibold">
                {test.accessCode}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-1 max-w-lg">
              <Input
                readOnly
                value={test.shareUrl || ""}
                className="h-8 text-xs font-mono bg-background"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={handleCopyLink}
                className="h-8 px-3 shrink-0 gap-1.5 text-xs font-semibold"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedLink ? "Copied" : "Copy"}</span>
              </Button>
              {test.shareUrl && (
                <a
                  href={test.shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="h-8 w-8 inline-flex items-center justify-center border rounded-md hover:bg-muted text-muted-foreground"
                  title="Open live test preview"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 3. Navigation Tabs */}
      <div className="flex items-center gap-2 border-b text-xs font-semibold">
        <button
          type="button"
          onClick={() => setActiveTab("questions")}
          className={`pb-3 px-3 transition-colors border-b-2 flex items-center gap-2 ${
            activeTab === "questions"
              ? "border-primary text-primary font-bold"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <HelpCircle className="h-4 w-4" /> Questions Bank ({questions.length})
        </button>
        {!isSuperAdminTest && (
          <button
            type="button"
            onClick={() => setActiveTab("bulk")}
            className={`pb-3 px-3 transition-colors border-b-2 flex items-center gap-2 ${
              activeTab === "bulk"
                ? "border-primary text-primary font-bold"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileSpreadsheet className="h-4 w-4" /> Bulk Import Spreadsheet
          </button>
        )}
      </div>

      {/* 4. Tab 1: Questions Bank */}
      {activeTab === "questions" && (
        <div className="space-y-4">
          {/* Search bar & count */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search questions by prompt or keywords..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 text-xs"
              />
            </div>
            <div className="text-xs text-muted-foreground font-medium">
              Showing {filteredQuestions.length} of {questions.length} questions configured
            </div>
          </div>

          {/* Questions Grid/Cards */}
          {isQuestionsLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-28 rounded-xl bg-muted/30 animate-pulse border" />
              ))}
            </div>
          ) : filteredQuestions.length === 0 ? (
            <div className="text-center py-20 border rounded-2xl border-dashed bg-muted/5 p-8 space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
                <FileQuestion className="h-6 w-6" />
              </div>
              <div>
                <h3 className="font-semibold text-base">
                  {search ? "No Matching Questions Found" : "No Questions Configured Yet"}
                </h3>
                <p className="text-xs text-muted-foreground max-w-md mx-auto mt-1">
                  {search
                    ? `No questions match your query "${search}". Try searching for another term.`
                    : isSuperAdminTest
                    ? "This standardized assessment currently has no questions linked."
                    : "Add questions manually or upload an Excel spreadsheet. Assign scoring to options to produce student career reports."}
                </p>
              </div>
              {!search && !isSuperAdminTest && (
                <div className="flex items-center justify-center gap-3 pt-2">
                  <Button size="sm" onClick={handleOpenAdd} className="gap-1.5">
                    <Plus className="h-3.5 w-3.5" /> Add Question
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab("bulk")} className="gap-1.5">
                    <Upload className="h-3.5 w-3.5" /> Bulk Import Excel
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredQuestions.map((q, idx) => (
                <Card key={q.id} className="hover:border-primary/40 transition-colors">
                  <CardContent className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <Badge variant="outline" className="mt-0.5 shrink-0 font-mono font-bold">
                          Q{q.order || idx + 1}
                        </Badge>
                        <div className="space-y-2">
                          <p className="text-sm font-semibold text-foreground leading-snug">
                            {q.text}
                          </p>
                          {q.imageUrl && (
                            <img
                              src={q.imageUrl}
                              alt="Question illustration"
                              className="max-h-40 rounded-lg border object-contain bg-white"
                              onError={(e) => {
                                e.target.style.display = "none";
                              }}
                            />
                          )}
                        </div>
                      </div>

                      {/* Actions */}
                      {!isSuperAdminTest ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-foreground"
                            onClick={() => handleOpenEdit(q)}
                            title="Edit Question & Scoring"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:bg-destructive/10"
                            onClick={() => setDeleteTargetId(q.id)}
                            title="Delete Question"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <Badge variant="outline" className="text-[10px] text-muted-foreground border-slate-200">
                          Read-Only
                        </Badge>
                      )}
                    </div>

                    {/* Options Grid with Scoring Badges */}
                    <div className="pl-10 space-y-2">
                      {(q.options || []).map((opt, optIdx) => {
                        const scores = opt.assessmentScores || [];

                        return (
                          <div
                            key={opt.id || optIdx}
                            className="flex flex-col gap-1.5 bg-muted/20 p-2.5 rounded-lg border border-border/50 text-xs"
                          >
                            <div className="flex items-start gap-2">
                              <span className="font-mono font-bold text-muted-foreground mt-0.5 w-6 text-xs shrink-0">
                                {String.fromCharCode(65 + optIdx)}.
                              </span>
                              <span className="text-foreground leading-relaxed font-medium">
                                {opt.text}
                              </span>
                            </div>
                            {opt.imageUrl && (
                              <div className="pl-8 pt-1">
                                <img
                                  src={opt.imageUrl}
                                  alt="Option visual"
                                  className="max-h-20 rounded border object-contain bg-white"
                                  onError={(e) => {
                                    e.target.style.display = "none";
                                  }}
                                />
                              </div>
                            )}
                            {scores.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5 pl-8">
                                {scores.map((score, sIdx) => (
                                  <Badge
                                    key={score.id || sIdx}
                                    variant="outline"
                                    className="text-[10px] bg-background text-primary border-primary/20 font-semibold"
                                  >
                                    <Sparkles className="h-2.5 w-2.5 mr-1" />
                                    {score.group?.name || "Career Stream"}: +{score.score !== undefined ? score.score : 2} pts
                                  </Badge>
                                ))}
                              </div>
                            ) : (
                              <div className="pl-8 text-[10px] text-muted-foreground italic">
                                No stream score assigned
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. Tab 2: Bulk Import Excel */}
      {activeTab === "bulk" && !isSuperAdminTest && (
        <Card className="border">
          <CardHeader className="p-6 border-b bg-muted/10">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <CardTitle className="text-lg font-bold">Bulk Upload Questions via Spreadsheet</CardTitle>
                <p className="text-xs text-muted-foreground mt-1">
                  Upload an Excel (.xlsx) or CSV file with question prompts, multiple choices, and stream alignment scoring.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadSampleTemplate}
                className="gap-2 text-xs font-semibold shrink-0"
              >
                <Download className="h-3.5 w-3.5" /> Download Template (.xlsx)
              </Button>
            </div>
          </CardHeader>

          <CardContent className="p-6 space-y-6">
            {/* Drag & Drop Area */}
            <div
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleFileDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${
                dragOver
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/50 bg-muted/5 hover:bg-muted/10"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => e.target.files?.length && processBulkFile(e.target.files[0])}
              />
              <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-3">
                <FileSpreadsheet className="h-6 w-6" />
              </div>
              <h4 className="font-semibold text-sm">
                {bulkFile ? bulkFile.name : "Drag & drop your question spreadsheet here"}
              </h4>
              <p className="text-xs text-muted-foreground mt-1">
                Supports Excel (.xlsx, .xls) and CSV up to 10MB.
              </p>
            </div>

            {bulkError && (
              <div className="flex items-center gap-2 p-3 text-xs text-destructive bg-destructive/10 rounded-xl border border-destructive/20">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{bulkError}</span>
              </div>
            )}

            {/* Parsed Preview Table */}
            {parsedRows.length > 0 && (
              <div className="space-y-4 pt-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-green-600" />
                    <span className="font-bold text-xs text-foreground">
                      {parsedRows.length} Valid Questions Ready to Import
                    </span>
                  </div>
                  <Button
                    size="sm"
                    onClick={handleBulkUploadSubmit}
                    disabled={bulkUploadMutation.isPending}
                    className="gap-2 text-xs font-semibold"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {bulkUploadMutation.isPending ? "Uploading..." : "Confirm & Import Questions"}
                  </Button>
                </div>

                <div className="max-h-72 overflow-y-auto border rounded-xl divide-y text-xs">
                  {parsedRows.map((row, idx) => (
                    <div key={idx} className="p-3 bg-card space-y-1.5">
                      <div className="font-semibold text-foreground flex items-center gap-2">
                        <span className="text-muted-foreground">{idx + 1}.</span>
                        <span>{row.question}</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pl-4 text-muted-foreground">
                        {row.options.map((opt, oIdx) => (
                          <div key={oIdx} className="truncate">
                            <span className="font-bold">{String.fromCharCode(65 + oIdx)}: </span>
                            <span>{opt.text}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Delete Question Confirmation Dialog */}
      <Dialog open={Boolean(deleteTargetId)} onOpenChange={(open) => !open && setDeleteTargetId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="h-5 w-5" /> Delete Assessment Question
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to permanently delete this question? It will be removed from this test's question bank.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setDeleteTargetId(null)}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => handleConfirmDeleteQuestion(deleteTargetId)}
              disabled={deleteMutation.isPending}
              className="gap-1.5"
            >
              <Trash2 className="h-4 w-4" />
              {deleteMutation.isPending ? "Deleting..." : "Delete Question"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
