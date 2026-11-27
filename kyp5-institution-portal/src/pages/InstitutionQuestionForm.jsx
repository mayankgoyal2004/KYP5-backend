import React, { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  useTenantTestDetailQuery,
  useTenantTestQuestionDetailQuery,
  useTenantAssessmentGroupsQuery,
  useCreateTenantQuestionMutation,
  useUpdateTenantQuestionMutation,
} from "../hooks/useTenantData";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Badge } from "../components/ui/badge";
import {
  ArrowLeft,
  HelpCircle,
  Plus,
  Trash2,
  Loader2,
  Save,
  AlertTriangle,
  Image as ImageIcon,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

export default function InstitutionQuestionForm() {
  const navigate = useNavigate();
  const { testId, questionId } = useParams();
  const isEditing = Boolean(questionId);

  // Queries
  const { data: test, isLoading: isTestLoading } = useTenantTestDetailQuery(testId);
  const { data: existingQuestion, isLoading: isQuestionLoading } = useTenantTestQuestionDetailQuery(
    testId,
    questionId
  );
  const { data: assessmentGroups = [] } = useTenantAssessmentGroupsQuery();

  // Mutations
  const createMutation = useCreateTenantQuestionMutation(testId);
  const updateMutation = useUpdateTenantQuestionMutation(testId);

  // Form State
  const [text, setText] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [options, setOptions] = useState([
    { text: "", imageUrl: "", assessmentScores: [{ groupId: "", score: 2 }] },
    { text: "", imageUrl: "", assessmentScores: [{ groupId: "", score: 2 }] },
    { text: "", imageUrl: "", assessmentScores: [{ groupId: "", score: 2 }] },
    { text: "", imageUrl: "", assessmentScores: [{ groupId: "", score: 2 }] },
  ]);
  const [errors, setErrors] = useState({});

  // Auto-populate when editing
  useEffect(() => {
    if (existingQuestion && isEditing) {
      setText(existingQuestion.text || "");
      setImageUrl(existingQuestion.imageUrl || "");

      if (Array.isArray(existingQuestion.options) && existingQuestion.options.length > 0) {
        setOptions(
          existingQuestion.options.map((opt) => ({
            text: opt.text || "",
            imageUrl: opt.imageUrl || "",
            assessmentScores:
              Array.isArray(opt.assessmentScores) && opt.assessmentScores.length > 0
                ? opt.assessmentScores.map((s) => ({
                    groupId: s.groupId || "",
                    score: s.score !== undefined ? s.score : 2,
                  }))
                : [{ groupId: "", score: 2 }],
          }))
        );
      }
    }
  }, [existingQuestion, isEditing]);

  // Set default groups for fresh questions once assessment groups load
  useEffect(() => {
    if (!isEditing && assessmentGroups.length > 0) {
      setOptions((prev) =>
        prev.map((opt, idx) => {
          if (!opt.assessmentScores[0]?.groupId) {
            const fallbackGroup = assessmentGroups[idx % assessmentGroups.length]?.id || "";
            return {
              ...opt,
              assessmentScores: [{ groupId: fallbackGroup, score: 2 }],
            };
          }
          return opt;
        })
      );
    }
  }, [assessmentGroups, isEditing]);

  // Option Operations
  const handleAddOption = () => {
    if (options.length >= 8) {
      toast.error("Maximum 8 options allowed.");
      return;
    }
    const defaultGroup = assessmentGroups[options.length % assessmentGroups.length]?.id || "";
    setOptions((prev) => [
      ...prev,
      {
        text: "",
        imageUrl: "",
        assessmentScores: defaultGroup ? [{ groupId: defaultGroup, score: 2 }] : [],
      },
    ]);
  };

  const handleRemoveOption = (optIndex) => {
    if (options.length <= 2) {
      toast.error("At least 2 options are required.");
      return;
    }
    setOptions((prev) => prev.filter((_, i) => i !== optIndex));
  };

  const handleOptionTextChange = (optIndex, value) => {
    setOptions((prev) => {
      const next = [...prev];
      next[optIndex] = { ...next[optIndex], text: value };
      return next;
    });
  };

  const handleOptionImageChange = (optIndex, value) => {
    setOptions((prev) => {
      const next = [...prev];
      next[optIndex] = { ...next[optIndex], imageUrl: value };
      return next;
    });
  };

  // Group Score Operations
  const handleAddGroupScore = (optIndex) => {
    const defaultGroup = assessmentGroups[0]?.id || "";
    setOptions((prev) => {
      const next = [...prev];
      const currentScores = next[optIndex].assessmentScores || [];
      next[optIndex] = {
        ...next[optIndex],
        assessmentScores: [...currentScores, { groupId: defaultGroup, score: 2 }],
      };
      return next;
    });
  };

  const handleRemoveGroupScore = (optIndex, scoreIndex) => {
    setOptions((prev) => {
      const next = [...prev];
      const currentScores = next[optIndex].assessmentScores || [];
      next[optIndex] = {
        ...next[optIndex],
        assessmentScores: currentScores.filter((_, i) => i !== scoreIndex),
      };
      return next;
    });
  };

  const handleScoreGroupChange = (optIndex, scoreIndex, groupId) => {
    setOptions((prev) => {
      const next = [...prev];
      const currentScores = [...(next[optIndex].assessmentScores || [])];
      currentScores[scoreIndex] = { ...currentScores[scoreIndex], groupId };
      next[optIndex] = { ...next[optIndex], assessmentScores: currentScores };
      return next;
    });
  };

  const handleScoreValueChange = (optIndex, scoreIndex, scoreVal) => {
    setOptions((prev) => {
      const next = [...prev];
      const currentScores = [...(next[optIndex].assessmentScores || [])];
      currentScores[scoreIndex] = {
        ...currentScores[scoreIndex],
        score: scoreVal === "" ? "" : Number(scoreVal),
      };
      next[optIndex] = { ...next[optIndex], assessmentScores: currentScores };
      return next;
    });
  };

  // Validation
  const validate = () => {
    const errs = {};
    if (!text.trim() || text.trim().length < 3) {
      errs.text = "Question text must be at least 3 characters";
    }

    const validOptions = options.filter((o) => o.text && o.text.trim());
    if (validOptions.length < 2) {
      errs.options = "At least 2 non-empty options are required";
    }

    options.forEach((opt, idx) => {
      if (!opt.text.trim()) {
        errs[`option_${idx}`] = "Option text is required";
      }
    });

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const isPending = createMutation.isPending || updateMutation.isPending;

  // Submit Handler
  const handleSubmit = async (e, addAnother = false) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!validate()) {
      toast.error("Please fill in all required fields.");
      return;
    }

    const payload = {
      text: text.trim(),
      imageUrl: imageUrl.trim() || undefined,
      options: options.map((opt, idx) => ({
        text: opt.text.trim(),
        order: idx + 1,
        imageUrl: opt.imageUrl?.trim() || undefined,
        assessmentScores: (opt.assessmentScores || [])
          .filter((s) => s.groupId)
          .map((s) => ({
            groupId: s.groupId,
            score: s.score === "" ? 0 : Number(s.score),
          })),
      })),
    };

    try {
      if (isEditing) {
        await updateMutation.mutateAsync({ questionId, data: payload });
        toast.success("Question updated successfully!");
        navigate(`/tests/${testId}/questions`);
      } else {
        await createMutation.mutateAsync(payload);
        toast.success("Question created successfully!");
        if (addAnother) {
          // Reset form to add another question
          setText("");
          setImageUrl("");
          setOptions([
            { text: "", imageUrl: "", assessmentScores: [{ groupId: assessmentGroups[0]?.id || "", score: 2 }] },
            { text: "", imageUrl: "", assessmentScores: [{ groupId: assessmentGroups[1]?.id || "", score: 2 }] },
            { text: "", imageUrl: "", assessmentScores: [{ groupId: assessmentGroups[2]?.id || "", score: 2 }] },
            { text: "", imageUrl: "", assessmentScores: [{ groupId: assessmentGroups[3]?.id || "", score: 2 }] },
          ]);
          setErrors({});
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          navigate(`/tests/${testId}/questions`);
        }
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to save question.");
    }
  };

  if ((isEditing && isQuestionLoading) || isTestLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9"
          onClick={() => navigate(`/tests/${testId}/questions`)}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <HelpCircle className="h-6 w-6 text-primary" />
            {isEditing ? "Edit Question" : "New Question"}
          </h1>
          {test && (
            <p className="text-sm text-muted-foreground mt-0.5">
              Test: <strong>{test.title}</strong>
            </p>
          )}
        </div>
      </div>

      <form onSubmit={(e) => handleSubmit(e, false)} className="space-y-6">
        {/* Question Text & Media Card */}
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="text-base font-bold">Question Content</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">
                Question Text <span className="text-destructive">*</span>
              </label>
              <textarea
                placeholder="Enter your question here..."
                rows={4}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              {errors.text && (
                <p className="text-xs text-destructive">{errors.text}</p>
              )}
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium flex items-center gap-1.5">
                <ImageIcon className="h-4 w-4 text-muted-foreground" />
                Image URL (Optional)
              </label>
              <Input
                placeholder="https://example.com/question-illustration.png"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                className="text-sm"
              />
              {imageUrl && (
                <div className="mt-2 p-2 border rounded-lg bg-muted/20 w-fit max-w-xs">
                  <p className="text-[10px] text-muted-foreground mb-1 font-medium">Question Image Preview:</p>
                  <img
                    src={imageUrl}
                    alt="Preview"
                    className="max-h-36 rounded object-contain border bg-white"
                    onError={(e) => {
                      e.target.style.display = "none";
                    }}
                  />
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Options & Scoring Card */}
        <Card>
          <CardHeader className="pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <CardTitle className="text-base font-bold">Answer Options</CardTitle>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs font-normal">
                  Configure scores for each option below
                </Badge>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddOption}
                  disabled={options.length >= 8}
                  className="gap-1 text-xs"
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Add Option
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {errors.options && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-xs text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{errors.options}</span>
              </div>
            )}

            {options.map((opt, optIndex) => {
              const optLabel = String.fromCharCode(65 + optIndex);
              return (
                <div
                  key={optIndex}
                  className="p-4 rounded-xl border bg-muted/20 border-border hover:border-border/80 space-y-4 transition-colors"
                >
                  {/* Option Text Row */}
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-mono font-bold text-muted-foreground w-7 text-center shrink-0">
                      {optLabel}.
                    </span>

                    <div className="flex-1 space-y-1">
                      <Input
                        placeholder={`Option ${optLabel}...`}
                        className="bg-background text-sm"
                        value={opt.text}
                        onChange={(e) => handleOptionTextChange(optIndex, e.target.value)}
                      />
                      {errors[`option_${optIndex}`] && (
                        <p className="text-[11px] text-destructive">Required</p>
                      )}
                    </div>

                    {options.length > 2 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                        onClick={() => handleRemoveOption(optIndex)}
                        title="Remove option"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>

                  {/* Option Scores Sub-section */}
                  <div className="pl-10 space-y-3 border-t pt-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-primary" />
                        Assessment Option Scores
                      </label>
                      {assessmentGroups.length > 0 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => handleAddGroupScore(optIndex)}
                        >
                          <Plus className="h-3 w-3 mr-1" /> Add Group Score
                        </Button>
                      )}
                    </div>

                    {assessmentGroups.length === 0 ? (
                      <p className="text-xs text-amber-600 bg-amber-50 dark:bg-amber-950/20 p-3 rounded-lg border border-amber-200">
                        No assessment groups found. Please contact your administrator.
                      </p>
                    ) : opt.assessmentScores.length === 0 ? (
                      <p className="text-xs text-muted-foreground italic">
                        No scores assigned. Click "+ Add Group Score" to map this answer choice to a career stream.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {opt.assessmentScores.map((score, sIdx) => (
                          <div
                            key={sIdx}
                            className="flex flex-col sm:flex-row gap-2 items-start sm:items-center bg-background p-2 rounded-lg border text-xs"
                          >
                            <div className="flex-1 w-full sm:w-auto">
                              <select
                                value={score.groupId || ""}
                                onChange={(e) =>
                                  handleScoreGroupChange(optIndex, sIdx, e.target.value)
                                }
                                className="w-full h-8 rounded-md border border-input bg-background px-2 py-1 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring font-medium"
                              >
                                <option value="">-- Select Stream / Career Group --</option>
                                {assessmentGroups.map((g) => (
                                  <option key={g.id} value={g.id}>
                                    {g.name} ({g.code})
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="flex items-center gap-2 w-full sm:w-auto">
                              <span className="text-[11px] text-muted-foreground whitespace-nowrap">Score:</span>
                              <Input
                                type="number"
                                step="0.1"
                                placeholder="Score"
                                className="h-8 w-24 text-xs font-semibold"
                                value={score.score}
                                onChange={(e) =>
                                  handleScoreValueChange(optIndex, sIdx, e.target.value)
                                }
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-destructive shrink-0"
                                onClick={() => handleRemoveGroupScore(optIndex, sIdx)}
                                title="Remove score mapping"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* Bottom Actions */}
        <div className="flex items-center justify-between pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate(`/tests/${testId}/questions`)}
          >
            Cancel
          </Button>

          <div className="flex items-center gap-3">
            {!isEditing && (
              <Button
                type="button"
                variant="secondary"
                disabled={isPending}
                onClick={(e) => handleSubmit(e, true)}
                className="gap-2"
              >
                {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Save & Add Another
              </Button>
            )}
            <Button
              type="submit"
              disabled={isPending}
              className="gap-2"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {isEditing ? "Update Question" : "Save Question"}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
