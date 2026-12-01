import { useEffect, useState } from "react";
import { Users, Plus, RefreshCw, Edit3, Trash2 } from "lucide-react";
import api from "@/lib/api";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface QuotaPackRow {
  id: string;
  seats: number;
  price: number;
  perSeat?: number;
  badgeText: string | null;
  description?: string | null;
  order: number;
  isActive: boolean;
}

export function QuotaTopUpPacksSection() {
  const [quotaPacks, setQuotaPacks] = useState<QuotaPackRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPack, setEditingPack] = useState<QuotaPackRow | null>(null);
  const [packSeats, setPackSeats] = useState<string>("");
  const [packPrice, setPackPrice] = useState<string>("");
  const [packBadge, setPackBadge] = useState<string>("");
  const [packOrder, setPackOrder] = useState<string>("0");
  const [packActive, setPackActive] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState(false);

  const fetchQuotaPacks = async () => {
    setLoading(true);
    try {
      const res = await api.get("/admin/subscriptions/quota-packs");
      if (res.data?.success) {
        setQuotaPacks(res.data.data || []);
      }
    } catch {
      toast.error("Failed to load quota top-up packs");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchQuotaPacks();
  }, []);

  const openCreateModal = () => {
    setEditingPack(null);
    setPackSeats("100");
    setPackPrice("4500");
    setPackBadge("Popular");
    setPackOrder(String((quotaPacks.length || 0) + 1));
    setPackActive(true);
    setModalOpen(true);
  };

  const openEditModal = (pack: QuotaPackRow) => {
    setEditingPack(pack);
    setPackSeats(String(pack.seats));
    setPackPrice(String(pack.price));
    setPackBadge(pack.badgeText || "");
    setPackOrder(String(pack.order ?? 0));
    setPackActive(Boolean(pack.isActive));
    setModalOpen(true);
  };

  const handleSavePack = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const payload = {
        seats: Number(packSeats),
        price: Number(packPrice),
        badgeText: packBadge.trim() || null,
        order: Number(packOrder) || 0,
        isActive: packActive,
      };
      if (editingPack) {
        await api.put(`/admin/subscriptions/quota-packs/${editingPack.id}`, payload);
        toast.success("Quota pack updated!");
      } else {
        await api.post("/admin/subscriptions/quota-packs", payload);
        toast.success("Quota pack created!");
      }
      setModalOpen(false);
      fetchQuotaPacks();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to save quota pack");
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (pack: QuotaPackRow) => {
    try {
      await api.put(`/admin/subscriptions/quota-packs/${pack.id}`, {
        isActive: !pack.isActive,
      });
      toast.success(`Quota pack ${!pack.isActive ? "activated" : "disabled"}`);
      fetchQuotaPacks();
    } catch {
      toast.error("Failed to toggle quota pack status");
    }
  };

  const handleDeletePack = async (pack: QuotaPackRow) => {
    if (!window.confirm(`Delete +${pack.seats} Seats pack (₹${pack.price})?`)) return;
    try {
      await api.delete(`/admin/subscriptions/quota-packs/${pack.id}`);
      toast.success("Quota pack deleted");
      fetchQuotaPacks();
    } catch {
      toast.error("Failed to delete quota pack");
    }
  };

  return (
    <div className="space-y-4">
      <Card className="border-slate-200 dark:border-slate-800 shadow-sm p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="h-5 w-5 text-[#145591]" />
              <span>Student Quota Top-Up Packs</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Configure the dynamic seat add-on packs displayed in the Institution Portal’s “Buy More Student Quota” checkout.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={fetchQuotaPacks}
              className="rounded-xl text-xs font-bold gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>
            <Button
              size="sm"
              onClick={openCreateModal}
              className="rounded-xl text-xs font-bold gap-1.5 bg-[#145591] hover:bg-[#0f3f6c] text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Quota Pack</span>
            </Button>
          </div>
        </div>
      </Card>

      <Card className="border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-bold uppercase tracking-wider">
              <tr>
                <th className="py-3.5 px-4">Order</th>
                <th className="py-3.5 px-4">Seats Added</th>
                <th className="py-3.5 px-4">Pack Price</th>
                <th className="py-3.5 px-4">Per-Seat Rate</th>
                <th className="py-3.5 px-4">Badge Label</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground">
                    <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-[#145591]" />
                    Loading quota packs...
                  </td>
                </tr>
              ) : quotaPacks.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground">
                    No quota packs configured yet.
                  </td>
                </tr>
              ) : (
                quotaPacks.map((pack) => (
                  <tr key={pack.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono text-muted-foreground">{pack.order}</td>
                    <td className="py-3 px-4 font-extrabold text-slate-900 dark:text-white text-sm">
                      +{pack.seats} Seats
                    </td>
                    <td className="py-3 px-4 font-bold text-[#145591] dark:text-blue-400">
                      ₹{Number(pack.price).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-muted-foreground">
                      ₹{Number(pack.perSeat ?? Math.round((pack.price / pack.seats) * 100) / 100).toLocaleString()} / seat
                    </td>
                    <td className="py-3 px-4">
                      {pack.badgeText ? (
                        <Badge variant="outline" className="text-[10px] font-bold">
                          {pack.badgeText}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(pack)}
                        className="cursor-pointer"
                      >
                        {pack.isActive ? (
                          <Badge className="bg-emerald-500/15 text-emerald-700 border-emerald-400/30 text-[10px] font-bold">
                            ACTIVE
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-[10px] font-bold">
                            INACTIVE
                          </Badge>
                        )}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right space-x-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openEditModal(pack)}
                        className="h-7 px-2.5 text-xs rounded-lg"
                      >
                        <Edit3 className="h-3 w-3 mr-1" /> Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeletePack(pack)}
                        className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600 rounded-lg"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Users className="h-5 w-5 text-[#145591]" />
              <span>{editingPack ? "Edit Quota Top-Up Pack" : "Add Quota Top-Up Pack"}</span>
            </DialogTitle>
            <DialogDescription>
              Institutions will immediately see active packs and prices in their Billing portal.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSavePack} className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold block mb-1">Student Seats (+)</label>
                <Input
                  type="number"
                  min={1}
                  required
                  value={packSeats}
                  onChange={(e) => setPackSeats(e.target.value)}
                  placeholder="100"
                />
              </div>
              <div>
                <label className="text-xs font-bold block mb-1">Total Price (₹)</label>
                <Input
                  type="number"
                  min={1}
                  required
                  value={packPrice}
                  onChange={(e) => setPackPrice(e.target.value)}
                  placeholder="4500"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold block mb-1">Badge Label (Optional)</label>
                <Input
                  value={packBadge}
                  onChange={(e) => setPackBadge(e.target.value)}
                  placeholder="Popular (Save 10%)"
                />
              </div>
              <div>
                <label className="text-xs font-bold block mb-1">Display Order</label>
                <Input
                  type="number"
                  value={packOrder}
                  onChange={(e) => setPackOrder(e.target.value)}
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                id="quota-pack-active-toggle"
                type="checkbox"
                checked={packActive}
                onChange={(e) => setPackActive(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              <label htmlFor="quota-pack-active-toggle" className="text-xs font-semibold cursor-pointer">
                Active & visible to institutions
              </label>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSaving} className="bg-[#145591] hover:bg-[#0f3f6c] text-white">
                {isSaving ? "Saving..." : editingPack ? "Save Changes" : "Create Pack"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
