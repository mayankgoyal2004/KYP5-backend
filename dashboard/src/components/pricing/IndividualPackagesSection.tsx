import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Plus,
  Pencil,
  Trash2,
  Sparkles,
  MessageSquareHeart,
  ClipboardCheck,
  Loader2,
  Users,
} from "lucide-react";

const emptyForm = {
  code: "",
  name: "",
  badgeText: "",
  description: "",
  price: 799,
  originalPrice: "",
  validityDays: 365,
  testLimit: 2,
  unlimitedTests: false,
  includesCounseling: false,
  counselingSessions: 1,
  featuresText: "Unlock any 2 Paid Psychometric Tests\nInstant PDF Career Reports",
  isFeatured: false,
  order: 0,
  isActive: true,
};

export function IndividualPackagesSection() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [counselingModal, setCounselingModal] = useState<any>(null);
  const [counselingStatus, setCounselingStatus] = useState("COMPLETED");
  const [counselingRemarks, setCounselingRemarks] = useState("");

  const { data: packages = [], isLoading } = useQuery({
    queryKey: ["admin-individual-packages"],
    queryFn: () => api.get("/admin/individual-packages").then((r) => r.data?.data || []),
  });

  const { data: subscriptions = [] } = useQuery({
    queryKey: ["admin-individual-subscriptions"],
    queryFn: () => api.get("/admin/individual-packages/subscriptions").then((r) => r.data?.data || []),
  });

  const { data: counselingRequests = [] } = useQuery({
    queryKey: ["admin-individual-counseling-requests"],
    queryFn: () => api.get("/admin/individual-packages/counseling-requests").then((r) => r.data?.data || []),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        code: form.code,
        name: form.name,
        badgeText: form.badgeText || null,
        description: form.description || null,
        price: Number(form.price),
        originalPrice: form.originalPrice !== "" ? Number(form.originalPrice) : null,
        validityDays: Number(form.validityDays) || 365,
        testLimit: form.unlimitedTests ? -1 : Math.max(1, Number(form.testLimit) || 2),
        includesCounseling: form.includesCounseling,
        counselingSessions: form.includesCounseling ? Math.max(1, Number(form.counselingSessions) || 1) : 0,
        features: form.featuresText
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        isFeatured: form.isFeatured,
        order: Number(form.order) || 0,
        isActive: form.isActive,
      };
      if (editingId) {
        return api.put(`/admin/individual-packages/${editingId}`, payload);
      }
      return api.post("/admin/individual-packages", payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-individual-packages"] });
      toast({ title: "Success", description: editingId ? "Package updated" : "Package created" });
      setModalOpen(false);
    },
    onError: (err: any) => {
      toast({
        title: "Error",
        description: err?.response?.data?.message || "Failed to save package",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/individual-packages/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-individual-packages"] });
      toast({ title: "Deleted", description: "Package removed" });
    },
    onError: (err: any) => {
      toast({
        title: "Error",
        description: err?.response?.data?.message || "Failed to delete package",
        variant: "destructive",
      });
    },
  });

  const updateCounselingMutation = useMutation({
    mutationFn: () =>
      api.patch(`/admin/individual-packages/counseling-requests/${counselingModal.id}`, {
        status: counselingStatus,
        adminRemarks: counselingRemarks,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-individual-counseling-requests"] });
      toast({ title: "Updated", description: "Counseling request updated" });
      setCounselingModal(null);
    },
    onError: (err: any) => {
      toast({
        title: "Error",
        description: err?.response?.data?.message || "Failed to update request",
        variant: "destructive",
      });
    },
  });

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...emptyForm, order: packages.length + 1 });
    setModalOpen(true);
  };

  const openEdit = (pkg: any) => {
    setEditingId(pkg.id);
    setForm({
      code: pkg.code || "",
      name: pkg.name || "",
      badgeText: pkg.badgeText || "",
      description: pkg.description || "",
      price: pkg.price ?? 0,
      originalPrice: pkg.originalPrice ?? "",
      validityDays: pkg.validityDays ?? 365,
      testLimit: pkg.testLimit === -1 ? 5 : pkg.testLimit ?? 2,
      unlimitedTests: pkg.testLimit === -1,
      includesCounseling: Boolean(pkg.includesCounseling),
      counselingSessions: pkg.counselingSessions ?? 1,
      featuresText: Array.isArray(pkg.features) ? pkg.features.join("\n") : "",
      isFeatured: Boolean(pkg.isFeatured),
      order: pkg.order ?? 0,
      isActive: pkg.isActive ?? true,
    });
    setModalOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-indigo-600" />
            Individual Student Packages (B2C)
          </h2>
          <p className="text-sm text-muted-foreground">
            Create multi-test bundles (e.g., 2 tests, 5 tests, or unlimited) and unlock 1-on-1 counseling in upgraded tiers.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4 mr-2" /> Add Individual Package
        </Button>
      </div>

      <Tabs defaultValue="packages" className="space-y-4">
        <TabsList>
          <TabsTrigger value="packages">Packages ({packages.length})</TabsTrigger>
          <TabsTrigger value="subscriptions">Student Purchases ({subscriptions.length})</TabsTrigger>
          <TabsTrigger value="counseling">Counseling Requests ({counselingRequests.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="packages">
          {isLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">Loading individual packages...</div>
          ) : (
            <div className="grid gap-4 md:grid-cols-3">
              {packages.map((pkg: any) => (
                <Card key={pkg.id} className={pkg.isFeatured ? "border-indigo-500 shadow-sm" : ""}>
                  <CardContent className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-bold text-base">{pkg.name}</h3>
                          {pkg.badgeText && <Badge variant="secondary">{pkg.badgeText}</Badge>}
                          {!pkg.isActive && <Badge variant="destructive">Inactive</Badge>}
                        </div>
                        <p className="text-xs text-muted-foreground font-mono mt-0.5">{pkg.code}</p>
                      </div>
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(pkg)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive"
                          onClick={() => deleteMutation.mutate(pkg.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-black">₹{pkg.price}</span>
                      {pkg.originalPrice && (
                        <span className="text-xs text-muted-foreground line-through">₹{pkg.originalPrice}</span>
                      )}
                      <span className="text-xs text-muted-foreground">/ {pkg.validityDays} days</span>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      <Badge variant="outline" className="gap-1">
                        <ClipboardCheck className="h-3 w-3 text-indigo-600" />
                        {pkg.testLimit === -1 ? "Unlimited Tests" : `${pkg.testLimit} Tests Included`}
                      </Badge>
                      {pkg.includesCounseling ? (
                        <Badge className="bg-emerald-500/10 text-emerald-700 border-none gap-1">
                          <MessageSquareHeart className="h-3 w-3" />
                          {pkg.counselingSessions} Counseling Session{pkg.counselingSessions > 1 ? "s" : ""}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">
                          No Counseling
                        </Badge>
                      )}
                      <Badge variant="outline" className="gap-1">
                        <Users className="h-3 w-3" /> {pkg._count?.subscriptions ?? 0} Sold
                      </Badge>
                    </div>

                    {pkg.description && <p className="text-xs text-muted-foreground">{pkg.description}</p>}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="subscriptions">
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Student</th>
                    <th className="px-4 py-3 font-medium">Package</th>
                    <th className="px-4 py-3 font-medium">Tests Used</th>
                    <th className="px-4 py-3 font-medium">Counseling</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Expires</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {subscriptions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                        No individual package purchases yet.
                      </td>
                    </tr>
                  ) : (
                    subscriptions.map((sub: any) => (
                      <tr key={sub.id}>
                        <td className="px-4 py-3">
                          <div className="font-medium">{sub.user?.name || "Student"}</div>
                          <div className="text-xs text-muted-foreground">{sub.user?.email}</div>
                        </td>
                        <td className="px-4 py-3 font-medium">{sub.package?.name}</td>
                        <td className="px-4 py-3">
                          {sub.usedTests} / {sub.totalTests === -1 ? "∞" : sub.totalTests}
                        </td>
                        <td className="px-4 py-3">
                          {sub.includesCounseling
                            ? `${sub.usedCounseling} / ${sub.counselingSessions}`
                            : "—"}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={sub.status === "ACTIVE" ? "default" : "secondary"}>{sub.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">
                          {new Date(sub.expiresAt).toLocaleDateString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="counseling">
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Student</th>
                    <th className="px-4 py-3 font-medium">Topic</th>
                    <th className="px-4 py-3 font-medium">Preferred Date</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {counselingRequests.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                        No counseling session requests yet.
                      </td>
                    </tr>
                  ) : (
                    counselingRequests.map((req: any) => (
                      <tr key={req.id}>
                        <td className="px-4 py-3">
                          <div className="font-medium">{req.user?.name || "Student"}</div>
                          <div className="text-xs text-muted-foreground">{req.user?.email}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium">{req.preferredTopic}</div>
                          {req.notes && <div className="text-xs text-muted-foreground">{req.notes}</div>}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {req.preferredDate ? new Date(req.preferredDate).toLocaleDateString() : "Flexible"}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={req.status === "COMPLETED" ? "default" : "secondary"}>{req.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setCounselingModal(req);
                              setCounselingStatus(req.status);
                              setCounselingRemarks(req.adminRemarks || "");
                            }}
                          >
                            Update
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Package Create/Edit Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit Individual Package" : "Add Individual Package"}</DialogTitle>
            <DialogDescription>
              Configure tests included, pricing, and whether counseling sessions are unlocked.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Code *</Label>
                <Input
                  placeholder="STARTER_2"
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  disabled={Boolean(editingId)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Package Name *</Label>
                <Input
                  placeholder="Starter 2-Test Pack"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Price (₹) *</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>MRP (₹)</Label>
                <Input
                  type="number"
                  min={0}
                  placeholder="999"
                  value={form.originalPrice}
                  onChange={(e) => setForm({ ...form, originalPrice: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Validity (Days)</Label>
                <Input
                  type="number"
                  min={1}
                  value={form.validityDays}
                  onChange={(e) => setForm({ ...form, validityDays: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 items-end">
              <div className="space-y-1.5">
                <Label>Included Paid Tests</Label>
                <Input
                  type="number"
                  min={1}
                  disabled={form.unlimitedTests}
                  value={form.testLimit}
                  onChange={(e) => setForm({ ...form, testLimit: Number(e.target.value) })}
                />
              </div>
              <div className="flex items-center gap-2 pb-2">
                <Switch
                  checked={form.unlimitedTests}
                  onCheckedChange={(v) => setForm({ ...form, unlimitedTests: v })}
                />
                <Label>Unlimited Tests</Label>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 items-end">
              <div className="flex items-center gap-2 pb-2">
                <Switch
                  checked={form.includesCounseling}
                  onCheckedChange={(v) => setForm({ ...form, includesCounseling: v })}
                />
                <Label>Includes Counseling</Label>
              </div>
              {form.includesCounseling && (
                <div className="space-y-1.5">
                  <Label>Counseling Sessions</Label>
                  <Input
                    type="number"
                    min={1}
                    value={form.counselingSessions}
                    onChange={(e) => setForm({ ...form, counselingSessions: Number(e.target.value) })}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Badge Text</Label>
                <Input
                  placeholder="Most Popular"
                  value={form.badgeText}
                  onChange={(e) => setForm({ ...form, badgeText: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Display Order</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.order}
                  onChange={(e) => setForm({ ...form, order: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Short Description</Label>
              <Input
                placeholder="Brief summary of who this package is for..."
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Features (one per line)</Label>
              <Textarea
                rows={4}
                value={form.featuresText}
                onChange={(e) => setForm({ ...form, featuresText: e.target.value })}
              />
            </div>

            <div className="flex items-center gap-6">
              <div className="flex items-center gap-2">
                <Switch
                  checked={form.isFeatured}
                  onCheckedChange={(v) => setForm({ ...form, isFeatured: v })}
                />
                <Label>Featured</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  checked={form.isActive}
                  onCheckedChange={(v) => setForm({ ...form, isActive: v })}
                />
                <Label>Active</Label>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editingId ? "Update Package" : "Create Package"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Update Counseling Request Modal */}
      <Dialog open={Boolean(counselingModal)} onOpenChange={(o) => !o && setCounselingModal(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Update Counseling Request</DialogTitle>
            <DialogDescription>
              {counselingModal?.user?.name} — {counselingModal?.preferredTopic}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={counselingStatus} onValueChange={setCounselingStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SCHEDULED">Scheduled</SelectItem>
                  <SelectItem value="COMPLETED">Completed</SelectItem>
                  <SelectItem value="FOLLOW_UP">Follow Up</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Counselor Remarks / Meeting Link</Label>
              <Textarea
                rows={3}
                placeholder="Add meeting link, counselor notes, or follow-up summary..."
                value={counselingRemarks}
                onChange={(e) => setCounselingRemarks(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCounselingModal(null)}>
              Cancel
            </Button>
            <Button onClick={() => updateCounselingMutation.mutate()} disabled={updateCounselingMutation.isPending}>
              Save Update
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
