import React, { useState } from "react";
import {
  useTenantReportTemplatesQuery,
  useCreateTenantReportTemplateMutation,
  useUpdateTenantReportTemplateMutation,
  useDeleteTenantReportTemplateMutation,
} from "../hooks/useTenantData";
import { Card, CardContent } from "../components/ui/card";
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
  FileText,
  Plus,
  Pencil,
  Trash2,
  Building2,
  Sparkles,
  Loader2,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

const EMPTY_FORM = {
  name: "",
  coverTitle: "",
  coverSubtitle: "",
  page7Heading: "",
  recommendedTest: "",
  aboutUsContent: "",
  importanceContent: "",
  resultIntro: "",
  recommendationIntro: "",
  disclaimerText: "",
  phone1: "",
  phone2: "",
  email: "",
  isActive: true,
};

export default function ReportTemplates() {
  const { data: templates = [], isLoading } = useTenantReportTemplatesQuery();
  const createMutation = useCreateTenantReportTemplateMutation();
  const updateMutation = useUpdateTenantReportTemplateMutation();
  const deleteMutation = useDeleteTenantReportTemplateMutation();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const openCreate = () => {
    setEditingTemplate(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (tpl) => {
    const bc = tpl.brandingConfig && typeof tpl.brandingConfig === "object" ? tpl.brandingConfig : {};
    setEditingTemplate(tpl);
    setForm({
      name: tpl.name || "",
      coverTitle: tpl.coverTitle || "",
      coverSubtitle: bc.coverSubtitle || "",
      page7Heading: tpl.page7Heading || "",
      recommendedTest: tpl.recommendedTest || "",
      aboutUsContent: bc.aboutUsContent || "",
      importanceContent: bc.importanceContent || "",
      resultIntro: bc.resultIntro || "",
      recommendationIntro: bc.recommendationIntro || "",
      disclaimerText: bc.disclaimerText || "",
      phone1: bc.phone1 || "",
      phone2: bc.phone2 || "",
      email: bc.email || "",
      isActive: tpl.isActive !== false,
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error("Template name is required.");
      return;
    }

    const payload = {
      name: form.name.trim(),
      coverTitle: form.coverTitle.trim() || null,
      page7Heading: form.page7Heading.trim() || null,
      recommendedTest: form.recommendedTest.trim() || null,
      isActive: Boolean(form.isActive),
      brandingConfig: {
        coverSubtitle: form.coverSubtitle.trim() || null,
        aboutUsContent: form.aboutUsContent.trim() || null,
        importanceContent: form.importanceContent.trim() || null,
        resultIntro: form.resultIntro.trim() || null,
        recommendationIntro: form.recommendationIntro.trim() || null,
        disclaimerText: form.disclaimerText.trim() || null,
        phone1: form.phone1.trim() || null,
        phone2: form.phone2.trim() || null,
        email: form.email.trim() || null,
      },
    };

    try {
      if (editingTemplate) {
        await updateMutation.mutateAsync({ id: editingTemplate.id, ...payload });
        toast.success("Report template updated!");
      } else {
        await createMutation.mutateAsync(payload);
        toast.success("Custom report template created!");
      }
      setModalOpen(false);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to save report template.");
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success("Report template deleted.");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to delete template.");
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Report Templates</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Create and customize PDF report templates for your institution&apos;s custom tests.
          </p>
        </div>
        <Button onClick={openCreate} className="gap-2 self-start sm:self-auto">
          <Plus className="h-4 w-4" />
          <span>New Report Template</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 rounded-2xl bg-muted/40 animate-pulse border" />
          ))}
        </div>
      ) : templates.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-16 text-center space-y-3">
            <FileText className="h-10 w-10 text-muted-foreground/40 mx-auto" />
            <h3 className="font-semibold text-base">No Report Templates Yet</h3>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Create your first custom PDF report template with your institution&apos;s title, subtitle, and custom messaging.
            </p>
            <Button onClick={openCreate} size="sm" className="gap-1.5 mt-2">
              <Plus className="h-3.5 w-3.5" /> Create Template
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {templates.map((tpl) => {
            const bc = tpl.brandingConfig && typeof tpl.brandingConfig === "object" ? tpl.brandingConfig : {};
            return (
              <Card key={tpl.id} className="hover:shadow-md transition-all">
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      {tpl.isCustom ? (
                        <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                          <Building2 className="h-2.5 w-2.5 mr-1" /> Institution Custom
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] bg-purple-50 text-purple-700 border-purple-200">
                          <Sparkles className="h-2.5 w-2.5 mr-1" /> Platform Global
                        </Badge>
                      )}
                      <h3 className="font-bold text-base text-foreground truncate">{tpl.name}</h3>
                    </div>

                    {tpl.isActive ? (
                      <Badge className="bg-emerald-500/10 text-emerald-700 border-none text-[10px] shrink-0">
                        <CheckCircle2 className="h-2.5 w-2.5 mr-1" /> Active
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px] shrink-0">
                        <XCircle className="h-2.5 w-2.5 mr-1" /> Inactive
                      </Badge>
                    )}
                  </div>

                  <div className="text-xs text-muted-foreground space-y-1 bg-muted/30 p-3 rounded-xl border">
                    <div>
                      <span className="font-semibold text-foreground">Cover Title:</span>{" "}
                      {tpl.coverTitle || "Uses Test Title"}
                    </div>
                    {bc.coverSubtitle && (
                      <div className="line-clamp-1">
                        <span className="font-semibold text-foreground">Subtitle:</span> {bc.coverSubtitle}
                      </div>
                    )}
                    <div>
                      <span className="font-semibold text-foreground">Linked Tests:</span>{" "}
                      {tpl._count?.tests ?? 0}
                    </div>
                  </div>

                  {tpl.isCustom && (
                    <div className="flex items-center justify-end gap-2 pt-2 border-t">
                      <Button variant="outline" size="sm" className="h-8 text-xs gap-1" onClick={() => openEdit(tpl)}>
                        <Pencil className="h-3 w-3" /> Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs gap-1 text-destructive hover:bg-destructive/10"
                        onClick={() => setDeleteTarget(tpl)}
                      >
                        <Trash2 className="h-3 w-3" /> Delete
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingTemplate ? "Edit Report Template" : "Create Custom Report Template"}</DialogTitle>
            <DialogDescription className="text-xs">
              Customize the PDF report title, section copy, and counselor contact details for tests using this template.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold">Template Name *</label>
                <Input
                  required
                  placeholder="e.g. Engineering Aptitude Report"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Cover Title (Optional)</label>
                <Input
                  placeholder="Leave blank to use Test Title"
                  value={form.coverTitle}
                  onChange={(e) => setForm({ ...form, coverTitle: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold">Cover Subtitle</label>
                <Input
                  placeholder="e.g. A personalized guide to your aptitude & career"
                  value={form.coverSubtitle}
                  onChange={(e) => setForm({ ...form, coverSubtitle: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Recommended Follow-up Test</label>
                <Input
                  placeholder="e.g. Career Counseling Session"
                  value={form.recommendedTest}
                  onChange={(e) => setForm({ ...form, recommendedTest: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-semibold">Career Clusters Page Subtitle (Page 6)</label>
              <Input
                placeholder="Domain Aptitude Assessment based on intrinsic factors..."
                value={form.page7Heading}
                onChange={(e) => setForm({ ...form, page7Heading: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold">About Us Section Copy (Page 3)</label>
                <textarea
                  rows={3}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
                  placeholder="Optional custom mission statement..."
                  value={form.aboutUsContent}
                  onChange={(e) => setForm({ ...form, aboutUsContent: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Why Direction Matters Copy (Page 4)</label>
                <textarea
                  rows={3}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
                  placeholder="Optional custom assessment rationale..."
                  value={form.importanceContent}
                  onChange={(e) => setForm({ ...form, importanceContent: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold">How to Read Result (Page 7)</label>
                <textarea
                  rows={2}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
                  placeholder="Optional result interpretation note..."
                  value={form.resultIntro}
                  onChange={(e) => setForm({ ...form, resultIntro: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Recommended Next Steps (Page 8)</label>
                <textarea
                  rows={2}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
                  placeholder="Optional next steps guidance..."
                  value={form.recommendationIntro}
                  onChange={(e) => setForm({ ...form, recommendationIntro: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-semibold">Confidentiality & Disclaimer (Page 2)</label>
              <textarea
                rows={2}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
                placeholder="Optional custom disclaimer text..."
                value={form.disclaimerText}
                onChange={(e) => setForm({ ...form, disclaimerText: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t">
              <div className="space-y-1">
                <label className="font-semibold">Contact Phone 1</label>
                <Input
                  placeholder="+91 ..."
                  value={form.phone1}
                  onChange={(e) => setForm({ ...form, phone1: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Contact Phone 2</label>
                <Input
                  placeholder="+91 ..."
                  value={form.phone2}
                  onChange={(e) => setForm({ ...form, phone2: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold">Support Email</label>
                <Input
                  type="email"
                  placeholder="counselor@school.org"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="tpl-active"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="h-4 w-4 rounded"
              />
              <label htmlFor="tpl-active" className="font-semibold cursor-pointer">
                Template is Active
              </label>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)} disabled={isSaving}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSaving} className="gap-1.5">
                {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{editingTemplate ? "Save Changes" : "Create Template"}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Report Template?</DialogTitle>
            <DialogDescription className="text-xs">
              Are you sure you want to delete <strong>&quot;{deleteTarget?.name}&quot;</strong>? Any linked tests will revert to the platform default template.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleteMutation.isPending}
              onClick={handleDelete}
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete Template"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
