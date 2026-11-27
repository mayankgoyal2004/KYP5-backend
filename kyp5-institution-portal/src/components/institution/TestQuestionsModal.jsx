import React, { useState, useRef } from "react";
import * as XLSX from "xlsx";
import {
  useTenantTestQuestionsQuery,
  useCreateTenantQuestionMutation,
  useUpdateTenantQuestionMutation,
  useDeleteTenantQuestionMutation,
  useBulkUploadTenantQuestionsMutation,
  useTenantAssessmentGroupsQuery,
} from "../../hooks/useTenantData";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Badge } from "../ui/badge";
import { Card, CardContent } from "../ui/card";
import {
  FileQuestion,
  Plus,
  Upload,
  Download,
  Trash2,
  Edit3,
  Search,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  FileSpreadsheet,
  X,
  Loader2,
  Target,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

export default function TestQuestionsModal({ test, open, onOpenChange }) {
  if (!test) return null;

  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState("list"); // "list" | "single" | "bulk"
  const [editingQuestion, setEditingQuestion] = useState(null);

  // Single Question Form State
  const [questionText, setQuestionText] = useState("");
  const [options, setOptions] = useState([
    { text: "", groupId: "", score: 2 },
    { text: "", groupId: "", score: 2 },
    { text: "", groupId: "", score: 2 },
    { text: "", groupId: "", score: 2 },
  ]);

  // Bulk Upload State
  const [dragOver, setDragOver] = useState(false);
  const [bulkFile, setBulkFile] = useState(null);
  const [parsedRows, setParsedRows] = useState([]);
  const [bulkError, setBulkError] = useState(null);
  const fileInputRef = useRef(null);

  // Queries & Mutations
  const { data: rawQuestions = [], isLoading, refetch } = useTenantTestQuestionsQuery(test.id);
  const questions = Array.isArray(rawQuestions)
    ? rawQuestions
    : Array.isArray(rawQuestions?.data)
    ? rawQuestions.data
    : [];
  const { data: assessmentGroups = [] } = useTenantAssessmentGroupsQuery();
  const createMutation = useCreateTenantQuestionMutation(test.id);
  const updateMutation = useUpdateTenantQuestionMutation(test.id);
  const deleteMutation = useDeleteTenantQuestionMutation(test.id);
  const bulkUploadMutation = useBulkUploadTenantQuestionsMutation(test.id);

  // Filtered Questions
  const filteredQuestions = questions.filter((q) =>
    (q.text || "").toLowerCase().includes(search.toLowerCase())
  );

  // Open Add Single Question Form
  const handleOpenAddSingle = () => {
    setEditingQuestion(null);
    setQuestionText("");
    // Default 4 options mapped sequentially to groups if available
    setOptions([
      { text: "", groupId: assessmentGroups[0]?.id || "", score: 2 },
      { text: "", groupId: assessmentGroups[1]?.id || "", score: 2 },
      { text: "", groupId: assessmentGroups[2]?.id || "", score: 2 },
      { text: "", groupId: assessmentGroups[3]?.id || "", score: 2 },
    ]);
    setActiveTab("single");
  };

  // Open Edit Single Question Form
  const handleOpenEditSingle = (q) => {
    setEditingQuestion(q);
    setQuestionText(q.text || "");
    const qOpts = (q.options || []).map((opt) => {
      const scoreObj = opt.assessmentScores?.[0];
      return {
        text: opt.text || "",
        groupId: scoreObj?.groupId || "",
        score: scoreObj?.score !== undefined ? scoreObj.score : 2,
      };
    });
    setOptions(
      qOpts.length > 0
        ? qOpts
        : [
            { text: "", groupId: "", score: 2 },
            { text: "", groupId: "", score: 2 },
          ]
    );
    setActiveTab("single");
  };

  // Handle Option Text Change
  const handleOptionChange = (idx, value) => {
    setOptions((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], text: value };
      return next;
    });
  };

  // Handle Option Group Change
  const handleOptionGroupChange = (idx, groupId) => {
    setOptions((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], groupId };
      return next;
    });
  };

  // Handle Option Score Change
  const handleOptionScoreChange = (idx, score) => {
    setOptions((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], score: Number(score) || 1 };
      return next;
    });
  };

  // Add Option Field
  const handleAddOptionField = () => {
    if (options.length >= 8) {
      toast.error("Maximum 8 options allowed per question.");
      return;
    }
    setOptions((prev) => [...prev, { text: "", groupId: "", score: 2 }]);
  };

  // Remove Option Field
  const handleRemoveOptionField = (idx) => {
    if (options.length <= 2) {
      toast.error("A question must have at least 2 options.");
      return;
    }
    setOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  // Save Single Question
  const handleSaveQuestion = async (e) => {
    e.preventDefault();
    if (!questionText.trim()) {
      toast.error("Please enter the question text.");
      return;
    }

    const validOptions = options
      .map((opt, i) => ({
        text: opt.text.trim(),
        order: i + 1,
        groupId: opt.groupId || undefined,
        score: opt.groupId ? Number(opt.score) || 2 : undefined,
        assessmentScores: opt.groupId
          ? [{ groupId: opt.groupId, score: Number(opt.score) || 2 }]
          : [],
      }))
      .filter((opt) => opt.text.length > 0);

    if (validOptions.length < 2) {
      toast.error("Please provide at least 2 non-empty options.");
      return;
    }

    try {
      if (editingQuestion) {
        await updateMutation.mutateAsync({
          questionId: editingQuestion.id,
          data: {
            text: questionText.trim(),
            options: validOptions,
          },
        });
        toast.success("Question updated successfully with scoring alignment!");
      } else {
        await createMutation.mutateAsync({
          text: questionText.trim(),
          options: validOptions,
        });
        toast.success("Question created successfully with scoring alignment!");
      }
      setActiveTab("list");
      refetch();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to save question.");
    }
  };

  // Delete Question
  const handleDeleteQuestion = async (qId) => {
    if (!confirm("Are you sure you want to remove this question?")) return;
    try {
      await deleteMutation.mutateAsync(qId);
      toast.success("Question deleted.");
      refetch();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to delete question.");
    }
  };

  // Download Sample Excel Template with Scoring Columns
  const handleDownloadSampleTemplate = () => {
    const sampleData = [
      {
        "Question": "What type of problem solving energizes you the most?",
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
        "Question": "In a school science or exhibition project, which responsibility would you choose?",
        "Option 1": "Designing software systems or physical automation circuits",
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

    const worksheet = XLSX.utils.json_to_sheet(sampleData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Questions");
    XLSX.writeFile(workbook, `kyp5_questions_template_with_scoring.xlsx`);
    toast.success("Sample template downloaded with stream alignment columns!");
  };

  // Parse Excel / CSV File with Scoring Support
  const processUploadedFile = (file) => {
    setBulkError(null);
    setParsedRows([]);
    setBulkFile(file);

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const buffer = e.target.result;
        const workbook = XLSX.read(buffer, { type: "array" });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const rawJson = XLSX.utils.sheet_to_json(sheet, { defval: "" });

        if (!rawJson || rawJson.length === 0) {
          setBulkError("The selected file is empty. Please check your spreadsheet rows.");
          return;
        }

        // Group code map (case-insensitive)
        const groupMap = new Map();
        assessmentGroups.forEach((g) => {
          groupMap.set(g.code.toUpperCase(), g.id);
          groupMap.set(g.name.toUpperCase(), g.id);
        });

        // Normalize keys
        const normalized = rawJson
          .map((row) => {
            const cleanRow = {};
            for (const [key, val] of Object.entries(row)) {
              cleanRow[key.trim().toLowerCase()] = val;
            }
            return cleanRow;
          })
          .filter((row) => {
            const q = row["question"] || row["questiontext"] || row["text"] || "";
            return Boolean(q.toString().trim());
          });

        if (normalized.length === 0) {
          setBulkError(
            "No valid question rows found. Ensure the spreadsheet contains a 'Question' column header."
          );
          return;
        }

        // Format into payload rows
        const formatted = normalized.map((r) => {
          const qText = (r["question"] || r["questiontext"] || r["text"] || "").toString().trim();
          const optList = [];

          for (let i = 1; i <= 8; i++) {
            const optVal = (
              r[`option ${i}`] ||
              r[`option${i}`] ||
              r[`opt${i}`] ||
              r[`option_${i}`] ||
              ""
            )
              .toString()
              .trim();

            if (optVal) {
              const grpNameOrCode = (
                r[`option ${i} group`] ||
                r[`option${i} group`] ||
                r[`option ${i}_group`] ||
                r[`option${i}_group`] ||
                ""
              )
                .toString()
                .trim()
                .toUpperCase();

              const scoreVal = Number(
                r[`option ${i} score`] ||
                r[`option${i} score`] ||
                r[`option ${i}_score`] ||
                r[`option${i}_score`] ||
                2
              );

              const matchedGroupId = grpNameOrCode ? groupMap.get(grpNameOrCode) : null;
              const scores = matchedGroupId
                ? [{ groupId: matchedGroupId, score: isNaN(scoreVal) ? 2 : scoreVal }]
                : [];

              optList.push({
                text: optVal,
                groupId: matchedGroupId || undefined,
                score: matchedGroupId ? scoreVal : undefined,
                assessmentScores: scores,
              });
            }
          }

          return {
            question: qText,
            options: optList,
          };
        });

        setParsedRows(formatted);
      } catch (err) {
        console.error(err);
        setBulkError("Failed to parse spreadsheet. Please ensure it is a valid .xlsx, .xls, or .csv file.");
      }
    };

    reader.readAsArrayBuffer(file);
  };

  // Submit Bulk Upload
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
      toast.success(`Successfully uploaded ${parsedRows.length} questions with scores!`);
      setBulkFile(null);
      setParsedRows([]);
      setActiveTab("list");
      refetch();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to bulk upload questions.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col p-0 gap-0 overflow-hidden">
        {/* Modal Header */}
        <DialogHeader className="p-6 border-b bg-muted/20 flex flex-row items-center justify-between space-y-0">
          <div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-xs bg-primary/10 text-primary border-primary/20">
                {test.duration}m Duration
              </Badge>
              <Badge variant="secondary" className="text-xs">
                {questions.length} Questions Configured
              </Badge>
              {test.isSuperAdminTest && (
                <Badge variant="outline" className="text-xs bg-purple-50 text-purple-700 border-purple-200 font-semibold">
                  <Sparkles className="h-3 w-3 mr-1 text-purple-600" /> Super Admin Platform Assessment (Read-Only)
                </Badge>
              )}
            </div>
            <DialogTitle className="text-xl font-bold mt-1">
              Assessment Questions & Scoring — {test.title}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Configure question prompts and align options to career streams for psychometric grading.
            </DialogDescription>
          </div>

          {/* Action Tabs in Header */}
          <div className="flex items-center gap-2">
            {test.isSuperAdminTest ? (
              <Badge variant="outline" className="text-xs bg-muted/40 text-muted-foreground border-dashed">
                Protected Assessment • Modification Disabled
              </Badge>
            ) : activeTab !== "list" ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setActiveTab("list");
                  setEditingQuestion(null);
                }}
              >
                ← Back to Questions
              </Button>
            ) : (
              <>
                <Button variant="outline" size="sm" onClick={() => setActiveTab("bulk")} className="gap-1.5">
                  <Upload className="h-3.5 w-3.5" /> Bulk Upload Excel
                </Button>
                <Button size="sm" onClick={handleOpenAddSingle} className="gap-1.5">
                  <Plus className="h-3.5 w-3.5" /> Add Question
                </Button>
              </>
            )}
          </div>
        </DialogHeader>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* TAB 1: QUESTIONS LIST */}
          {activeTab === "list" && (
            <div className="space-y-4">
              {/* Search Bar & Stats */}
              <div className="flex items-center justify-between gap-4">
                <div className="relative flex-1 max-w-sm">
                  <Search className="h-4 w-4 absolute left-3 top-3 text-muted-foreground" />
                  <Input
                    placeholder="Search questions..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-9 text-xs"
                  />
                </div>
                <div className="text-xs text-muted-foreground font-medium">
                  Showing {filteredQuestions.length} of {questions.length} questions
                </div>
              </div>

              {isLoading ? (
                <div className="py-16 text-center space-y-3">
                  <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
                  <p className="text-xs text-muted-foreground">Loading test questions...</p>
                </div>
              ) : filteredQuestions.length === 0 ? (
                <div className="text-center py-16 border rounded-2xl border-dashed bg-muted/5 p-8 space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
                    <FileQuestion className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-base">No Questions Configured Yet</h3>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto mt-1">
                      {search
                        ? "No questions match your current search query."
                        : "Add questions manually or upload an Excel spreadsheet. Assign scoring to options to produce student career reports."}
                    </p>
                  </div>
                  {!search && !test.isSuperAdminTest && (
                    <div className="flex items-center justify-center gap-3 pt-2">
                      <Button size="sm" onClick={handleOpenAddSingle} className="gap-1.5">
                        <Plus className="h-3.5 w-3.5" /> Add Question
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setActiveTab("bulk")}
                        className="gap-1.5"
                      >
                        <Upload className="h-3.5 w-3.5" /> Bulk Import Excel
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredQuestions.map((q, idx) => (
                    <Card key={q.id} className="hover:border-primary/40 transition-colors">
                      <CardContent className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex items-start gap-2.5">
                            <span className="w-6 h-6 rounded-lg bg-primary/10 text-primary font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                              {q.order || idx + 1}
                            </span>
                            <div>
                              <p className="text-sm font-semibold text-foreground leading-snug">
                                {q.text}
                              </p>
                            </div>
                          </div>

                          {!test.isSuperAdminTest ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                onClick={() => handleOpenEditSingle(q)}
                                title="Edit Question & Scores"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-destructive hover:bg-destructive/10"
                                onClick={() => handleDeleteQuestion(q.id)}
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
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-8">
                          {(q.options || []).map((opt, optIdx) => {
                            const scoreItem = opt.assessmentScores?.[0];
                            const groupName = scoreItem?.group?.name;
                            const scoreVal = scoreItem?.score;

                            return (
                              <div
                                key={opt.id || optIdx}
                                className="p-2.5 rounded-lg border bg-muted/10 text-xs space-y-1.5"
                              >
                                <div className="flex items-start gap-2">
                                  <span className="font-bold text-muted-foreground w-4 shrink-0">
                                    {String.fromCharCode(65 + optIdx)}.
                                  </span>
                                  <span className="text-foreground leading-relaxed">
                                    {opt.text}
                                  </span>
                                </div>
                                {groupName ? (
                                  <div className="pl-6">
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] bg-primary/10 text-primary border-primary/20 font-semibold"
                                    >
                                      <Sparkles className="h-2.5 w-2.5 mr-1" />
                                      {groupName} (+{scoreVal} pts)
                                    </Badge>
                                  </div>
                                ) : (
                                  <div className="pl-6 text-[10px] text-muted-foreground">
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

          {/* TAB 2: ADD / EDIT SINGLE QUESTION WITH STREAM SCORING */}
          {activeTab === "single" && (
            <form onSubmit={handleSaveQuestion} className="space-y-6 max-w-2xl mx-auto">
              <div>
                <h3 className="text-base font-bold">
                  {editingQuestion ? "Edit Question & Scoring" : "Add Question & Scoring"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Specify the question prompt and choose which career stream or aptitude domain each option awards points to.
                </p>
              </div>

              {/* Question Text */}
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Question Prompt <span className="text-destructive">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="e.g. Which of the following activities do you find most fulfilling?"
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                  className="w-full rounded-xl border border-input bg-background p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              {/* Options with Stream Scoring */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Answer Options & Stream Scoring
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddOptionField}
                    disabled={options.length >= 8}
                    className="h-7 text-xs gap-1"
                  >
                    <Plus className="h-3 w-3" /> Add Option
                  </Button>
                </div>

                <div className="space-y-3">
                  {options.map((opt, idx) => (
                    <div key={idx} className="p-3.5 rounded-xl border bg-muted/20 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-md bg-primary text-primary-foreground font-bold text-xs flex items-center justify-center shrink-0">
                          {String.fromCharCode(65 + idx)}
                        </span>
                        <Input
                          placeholder={`Option ${String.fromCharCode(65 + idx)} text...`}
                          value={opt.text}
                          onChange={(e) => handleOptionChange(idx, e.target.value)}
                          className="text-xs flex-1 bg-background"
                          required
                        />
                        {options.length > 2 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:bg-destructive/10"
                            onClick={() => handleRemoveOptionField(idx)}
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>

                      {/* Stream Alignment Selector */}
                      <div className="flex flex-wrap items-center gap-2 pl-8 text-xs">
                        <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                          <Target className="h-3 w-3 text-primary" />
                          Aligns with Stream:
                        </span>
                        <select
                          value={opt.groupId || ""}
                          onChange={(e) => handleOptionGroupChange(idx, e.target.value)}
                          className="h-8 rounded-lg border bg-background px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium"
                        >
                          <option value="">-- No Stream Scoring (0 pts) --</option>
                          {assessmentGroups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name} ({g.code})
                            </option>
                          ))}
                        </select>

                        {opt.groupId && (
                          <div className="flex items-center gap-1.5 ml-1">
                            <span className="text-[11px] font-semibold text-muted-foreground">Points:</span>
                            <select
                              value={opt.score || 2}
                              onChange={(e) => handleOptionScoreChange(idx, e.target.value)}
                              className="h-8 rounded-lg border bg-background px-2 py-1 text-xs font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            >
                              <option value={1}>+1 Point</option>
                              <option value={2}>+2 Points</option>
                              <option value={3}>+3 Points</option>
                              <option value={4}>+4 Points</option>
                              <option value={5}>+5 Points</option>
                            </select>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setActiveTab("list");
                    setEditingQuestion(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={createMutation.isPending || updateMutation.isPending}
                >
                  {createMutation.isPending || updateMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin mr-2" /> Saving Question...
                    </>
                  ) : editingQuestion ? (
                    "Save & Update Question"
                  ) : (
                    "Create Question"
                  )}
                </Button>
              </div>
            </form>
          )}

          {/* TAB 3: BULK UPLOAD EXCEL / CSV WITH SCORING */}
          {activeTab === "bulk" && (
            <div className="space-y-6 max-w-2xl mx-auto">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b">
                <div>
                  <h3 className="text-base font-bold">Bulk Upload Questions with Scoring</h3>
                  <p className="text-xs text-muted-foreground">
                    Upload questions, options, and stream scores at once using an Excel or CSV file.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadSampleTemplate}
                  className="gap-1.5 shrink-0"
                >
                  <Download className="h-3.5 w-3.5" /> Download Template (.xlsx)
                </Button>
              </div>

              {/* Scoring Group Reference Card */}
              <div className="p-3.5 rounded-xl border bg-primary/5 border-primary/15 text-xs space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-primary">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Valid Stream Codes for Scoring</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {assessmentGroups.map((g) => (
                    <span
                      key={g.id}
                      className="px-2 py-0.5 rounded-md bg-background border font-mono text-[11px] font-semibold text-foreground"
                    >
                      {g.code} ({g.name})
                    </span>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  In your Excel file, use columns like <code className="bg-background px-1 py-0.5 rounded">Option 1 Group</code> and <code className="bg-background px-1 py-0.5 rounded">Option 1 Score</code> (or download the sample above).
                </p>
              </div>

              {/* Drag and Drop Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  if (e.dataTransfer.files?.[0]) {
                    processUploadedFile(e.dataTransfer.files[0]);
                  }
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-colors ${
                  dragOver
                    ? "border-primary bg-primary/5"
                    : "border-muted hover:border-primary/50 bg-muted/5"
                }`}
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  accept=".xlsx, .xls, .csv"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.[0]) {
                      processUploadedFile(e.target.files[0]);
                      e.target.value = "";
                    }
                  }}
                />

                <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-3">
                  <FileSpreadsheet className="h-6 w-6" />
                </div>
                <p className="text-sm font-semibold text-foreground">
                  Click or drag Excel/CSV file to upload
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Supports .xlsx, .xls, and .csv with Question, Options, and Stream alignment columns
                </p>

                {bulkFile && (
                  <div className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-semibold">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{bulkFile.name}</span>
                  </div>
                )}
              </div>

              {/* Error Alert */}
              {bulkError && (
                <div className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{bulkError}</span>
                </div>
              )}

              {/* Parsed Rows Preview */}
              {parsedRows.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground">
                      Ready to upload: {parsedRows.length} Questions detected
                    </span>
                    <span className="text-[11px] text-muted-foreground">Showing first 3 rows</span>
                  </div>

                  <div className="border rounded-xl divide-y bg-muted/10 text-xs">
                    {parsedRows.slice(0, 3).map((r, i) => (
                      <div key={i} className="p-3 space-y-1.5">
                        <p className="font-semibold text-foreground">
                          Q{i + 1}. {r.question}
                        </p>
                        <div className="flex flex-wrap gap-2 text-muted-foreground text-[11px]">
                          {r.options.map((opt, oIdx) => (
                            <span key={oIdx} className="bg-background px-2 py-0.5 rounded border">
                              {String.fromCharCode(65 + oIdx)}: {opt.text}
                              {opt.score && ` (+${opt.score} pts)`}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-end gap-3 pt-3">
                    <Button
                      variant="outline"
                      onClick={() => {
                        setBulkFile(null);
                        setParsedRows([]);
                        setActiveTab("list");
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={handleBulkUploadSubmit}
                      disabled={bulkUploadMutation.isPending}
                      className="gap-2"
                    >
                      {bulkUploadMutation.isPending ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" /> Uploading Questions...
                        </>
                      ) : (
                        <>
                          <Upload className="h-4 w-4" /> Upload {parsedRows.length} Questions
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
