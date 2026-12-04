import React, { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  useTenantTestDetailQuery,
  useTenantAssessmentGroupsQuery,
  useTenantReportTemplatesQuery,
  useCreateTenantTestMutation,
  useUpdateTenantTestMutation,
} from "../hooks/useTenantData";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Badge } from "../components/ui/badge";
import {
  ArrowLeft,
  ClipboardCheck,
  Loader2,
  Save,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  Calendar,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  FileQuestion,
  Shuffle,
} from "lucide-react";
import { toast } from "sonner";

export default function InstitutionTestForm() {
  const navigate = useNavigate();
  const { testId } = useParams();
  const isEditing = Boolean(testId);

  // Queries
  const { data: test, isLoading: isTestLoading } = useTenantTestDetailQuery(testId);
  const { data: allGroups = [], isLoading: isGroupsLoading } = useTenantAssessmentGroupsQuery();
  const { data: reportTemplates = [] } = useTenantReportTemplatesQuery();

  // Mutations
  const createMutation = useCreateTenantTestMutation();
  const updateMutation = useUpdateTenantTestMutation();

  // Form State
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState(30);
  const [maxAttemptsPerUser, setMaxAttemptsPerUser] = useState(1);
  const [minAnswersRequired, setMinAnswersRequired] = useState(1);
  const [questionsToDisplay, setQuestionsToDisplay] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [passcode, setPasscode] = useState("");
  const [showPasscode, setShowPasscode] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [instructions, setInstructions] = useState(
    "Answer all questions honestly. Choose the option that best reflects you."
  );
  const [termsConditions, setTermsConditions] = useState(
    "Standard assessment terms apply. Please answer every question before submitting."
  );
  const [submissionMessage, setSubmissionMessage] = useState(
    "Thank you for completing your assessment! Your career evaluation profile has been recorded."
  );
  const [isActive, setIsActive] = useState(true);
  const [groupIds, setGroupIds] = useState([]);
  const [reportTemplateId, setReportTemplateId] = useState("");
  const [errors, setErrors] = useState({});

  // Auto-populate form when editing
  useEffect(() => {
    if (test && isEditing) {
      setTitle(test.title || "");
      setDuration(test.duration || 30);
      setMaxAttemptsPerUser(test.maxAttemptsPerUser || test.allowedAttempts || 1);
      setMinAnswersRequired(test.minAnswersRequired || 1);
      setQuestionsToDisplay(test.questionsToDisplay ? String(test.questionsToDisplay) : "");
      setImageUrl(test.image || "");
      setPasscode(test.passcode || "");
      setStartDate(
        test.startDate ? new Date(test.startDate).toISOString().split("T")[0] : ""
      );
      setEndDate(
        test.endDate ? new Date(test.endDate).toISOString().split("T")[0] : ""
      );
      setInstructions(test.instructions || "");
      setTermsConditions(test.termsConditions || "");
      setSubmissionMessage(test.submissionMessage || "");
      setIsActive(test.isActive !== undefined ? test.isActive : true);
      setReportTemplateId(test.reportTemplateId || "");

      if (Array.isArray(test.assessmentGroupMappings) && test.assessmentGroupMappings.length > 0) {
        setGroupIds(test.assessmentGroupMappings.map((m) => m.groupId || m.group?.id).filter(Boolean));
      }
    }
  }, [test, isEditing]);

  // Default select all available active assessment groups on fresh create
  useEffect(() => {
    if (!isEditing && allGroups.length > 0 && groupIds.length === 0) {
      setGroupIds(allGroups.map((g) => g.id));
    }
  }, [allGroups, isEditing]);

  // Assessment Group Toggle
  const handleToggleGroup = (groupId) => {
    setGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  const handleSelectAllGroups = () => {
    if (groupIds.length === allGroups.length) {
      setGroupIds([]);
    } else {
      setGroupIds(allGroups.map((g) => g.id));
    }
  };

  // Validation
  const validate = () => {
    const errs = {};
    if (!title.trim() || title.trim().length < 3) {
      errs.title = "Test title must be at least 3 characters";
    }
    if (!duration || Number(duration) < 1) {
      errs.duration = "Duration must be at least 1 minute";
    }
    if (!maxAttemptsPerUser || Number(maxAttemptsPerUser) < 1) {
      errs.maxAttemptsPerUser = "Must allow at least 1 attempt";
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const isPending = createMutation.isPending || updateMutation.isPending;

  // Submit Handler
  const handleSubmit = async (e, thenGoToQuestions = false) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!validate()) {
      toast.error("Please fill in all required fields.");
      return;
    }

    const payload = {
      title: title.trim(),
      duration: Number(duration) || 30,
      maxAttemptsPerUser: Number(maxAttemptsPerUser) || 1,
      minAnswersRequired: Number(minAnswersRequired) || 1,
      questionsToDisplay:
        questionsToDisplay !== "" && Number(questionsToDisplay) > 0 ? Number(questionsToDisplay) : null,
      image: imageUrl.trim() || undefined,
      passcode: passcode.trim() || undefined,
      startDate: startDate ? new Date(startDate).toISOString() : null,
      endDate: endDate ? new Date(endDate).toISOString() : null,
      instructions: (instructions || "Answer all questions honestly. Choose the option that best reflects you.").trim(),
      termsConditions: (termsConditions || "Standard assessment terms apply. Please answer every question before submitting.").trim(),
      submissionMessage: (submissionMessage || "Thank you for completing your assessment! Your career evaluation profile has been recorded.").trim(),
      isActive: Boolean(isActive),
      groupIds,
      reportTemplateId: reportTemplateId || null,
    };

    try {
      if (isEditing) {
        await updateMutation.mutateAsync({
          testId,
          data: payload,
        });
        toast.success("Assessment updated successfully!");
        if (thenGoToQuestions) {
          navigate(`/tests/${testId}/questions`);
        } else {
          navigate("/tests");
        }
      } else {
        const res = await createMutation.mutateAsync(payload);
        const createdTest = res?.data || res;
        toast.success("Assessment created successfully!");
        if (thenGoToQuestions && createdTest?.id) {
          navigate(`/tests/${createdTest.id}/questions/new`);
        } else {
          navigate("/tests");
        }
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to save assessment.");
    }
  };

  if (isEditing && isTestLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9"
          onClick={() => navigate("/tests")}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ClipboardCheck className="h-6 w-6 text-primary" />
            {isEditing ? "Edit Assessment" : "Create New Assessment"}
          </h1>
          <p className="text-muted-foreground text-xs sm:text-sm mt-1">
            Configure assessment parameters, stream alignments, security passcode, and student guidelines.
          </p>
        </div>
      </div>

      <form onSubmit={(e) => handleSubmit(e, false)} className="space-y-6">
        {/* 1. Basic Details Card */}
        <Card>
          <CardHeader className="pb-4 border-b">
            <CardTitle className="text-base font-bold">Basic Details</CardTitle>
            <CardDescription className="text-xs">
              Provide essential assessment title, duration, and student attempt parameters.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6 pt-6 text-xs sm:text-sm">
            <div className="space-y-2">
              <label className="font-semibold text-foreground">
                Assessment Title <span className="text-destructive">*</span>
              </label>
              <Input
                placeholder="e.g. Class 10 Career Stream Identification Assessment"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="text-sm"
              />
              {errors.title && <p className="text-xs text-destructive">{errors.title}</p>}
            </div>

            {/* Metrics: Duration & Attempts */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-2">
                <label className="font-semibold text-foreground">
                  Duration (Minutes) <span className="text-destructive">*</span>
                </label>
                <Input
                  type="number"
                  min={1}
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  className="text-sm font-semibold"
                />
                {errors.duration && <p className="text-xs text-destructive">{errors.duration}</p>}
              </div>

              <div className="space-y-2">
                <label className="font-semibold text-foreground">Max Attempts Per Student</label>
                <Input
                  type="number"
                  min={1}
                  value={maxAttemptsPerUser}
                  onChange={(e) => setMaxAttemptsPerUser(e.target.value)}
                  className="text-sm font-semibold"
                />
              </div>

              <div className="space-y-2">
                <label className="font-semibold text-foreground">Min. Answers Required</label>
                <Input
                  type="number"
                  min={1}
                  value={minAnswersRequired}
                  onChange={(e) => setMinAnswersRequired(e.target.value)}
                  className="text-sm font-semibold"
                />
              </div>
            </div>

            {/* Question Bank Pool Settings */}
            <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 space-y-3">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-primary/10 text-primary mt-0.5">
                  <Shuffle className="h-4 w-4" />
                </div>
                <div className="space-y-1 flex-1">
                  <label className="font-semibold text-foreground text-sm flex items-center gap-2">
                    Questions to Display per Attempt (Question Bank Pool)
                    <Badge variant="outline" className="text-[10px] uppercase font-bold tracking-wider">
                      Dynamic Pool
                    </Badge>
                  </label>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Upload 100, 150, or 200+ questions in your test question bank, but specify how many questions (e.g. <strong>80</strong>) each student receives. Every time a student begins an attempt, a random 80 questions are pseudo-randomly sampled and shuffled from the bank, preventing cheating and increasing test fairness.
                  </p>
                </div>
              </div>

              <div className="max-w-xs pl-11">
                <Input
                  type="number"
                  min={1}
                  placeholder="Leave blank to show all questions"
                  value={questionsToDisplay}
                  onChange={(e) => setQuestionsToDisplay(e.target.value)}
                  className="text-sm font-semibold bg-background"
                />
                <p className="text-[11px] text-muted-foreground mt-1.5 font-medium">
                  {questionsToDisplay && Number(questionsToDisplay) > 0
                    ? `Each attempt will randomly shuffle & serve ${questionsToDisplay} questions from the pool.`
                    : "All questions configured in the question bank will be served to the student."}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 2. Security & Access Passcode Card */}
        <Card>
          <CardHeader className="pb-4 border-b">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Lock className="h-4 w-4 text-primary" />
              Security & Access Control
            </CardTitle>
            <CardDescription className="text-xs">
              Configure student security passcodes and link availability windows.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6 pt-6 text-xs sm:text-sm">
            <div className="space-y-2">
              <label className="font-semibold text-foreground">Security Passcode (Optional)</label>
              <div className="relative max-w-md">
                <Input
                  type={showPasscode ? "text" : "password"}
                  placeholder="Leave blank for open link, or set a secure passcode"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  className="pr-10 text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode(!showPasscode)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                If configured, students must enter this exact passcode before being permitted to start the test.
              </p>
            </div>

            {/* Schedule Window */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t">
              <div className="space-y-2">
                <label className="font-semibold text-foreground flex items-center gap-1.5">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  Available From (Start Date)
                </label>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="text-sm"
                />
              </div>

              <div className="space-y-2">
                <label className="font-semibold text-foreground flex items-center gap-1.5">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  Expires On (End Date)
                </label>
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="text-sm"
                />
              </div>
            </div>

            {/* Report Template Selector */}
            <div className="space-y-2 pt-2 border-t">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-foreground flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-primary" />
                  PDF Report Template
                </label>
                <button
                  type="button"
                  onClick={() => navigate("/report-templates")}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  Create / Manage Templates →
                </button>
              </div>
              <select
                value={reportTemplateId}
                onChange={(e) => setReportTemplateId(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs sm:text-sm"
              >
                <option value="">Platform Default (Automatic)</option>
                {reportTemplates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.isCustom ? `[Institution] ${tpl.name}` : `[Global] ${tpl.name}`}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-muted-foreground">
                Select one of your custom report templates or a global template to customize the generated student PDF report.
              </p>
            </div>

            {/* Active Switch */}
            <div className="flex items-center gap-3 p-3.5 border rounded-xl bg-primary/5 mt-4">
              <input
                type="checkbox"
                id="activeToggle"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
              />
              <label htmlFor="activeToggle" className="cursor-pointer font-bold text-xs sm:text-sm text-primary">
                Test is currently Active and Available to take via share link
              </label>
            </div>
          </CardContent>
        </Card>

        {/* 3. Career Streams & Assessment Groups Mapping */}
        <Card>
          <CardHeader className="pb-4 border-b">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  Career Streams & Psychometric Mapping
                </CardTitle>
                <CardDescription className="text-xs mt-0.5">
                  Select which career streams are mapped to this assessment. This calculates Holland & Aptitude profiles.
                </CardDescription>
              </div>
              {allGroups.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSelectAllGroups}
                  className="text-xs h-7"
                >
                  {groupIds.length === allGroups.length ? "Deselect All" : "Select All"}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-6">
            {isGroupsLoading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : allGroups.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No active assessment groups found.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {allGroups.map((group) => {
                  const isSelected = groupIds.includes(group.id);
                  return (
                    <label
                      key={group.id}
                      onClick={() => handleToggleGroup(group.id)}
                      className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                        isSelected
                          ? "border-primary bg-primary/5 shadow-xs"
                          : "border-border hover:border-primary/40 bg-card"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}} // handled by label click
                        className="mt-0.5 h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-foreground truncate">{group.name}</p>
                          <Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0">
                            {group.code}
                          </Badge>
                        </div>
                        {group.description && (
                          <p className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5">
                            {group.description}
                          </p>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Footer Actions */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate("/tests")}
            className="w-full sm:w-auto"
          >
            Cancel
          </Button>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
            <Button
              type="button"
              variant="secondary"
              disabled={isPending}
              onClick={(e) => handleSubmit(e, true)}
              className="gap-2 text-xs sm:text-sm"
            >
              {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileQuestion className="h-4 w-4" />}
              {isEditing ? "Save & View Questions" : "Save & Configure Questions"}
            </Button>

            <Button
              type="submit"
              disabled={isPending}
              className="gap-2 min-w-[120px] text-xs sm:text-sm"
            >
              {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {isEditing ? "Update Test" : "Save Test"}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
