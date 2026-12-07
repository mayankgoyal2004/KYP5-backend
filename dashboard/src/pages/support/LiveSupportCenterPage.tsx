import React, { useEffect, useState, useRef } from "react";
import { MainLayout } from "@/components/layout/MainLayout";
import {
  Headphones,
  Search,
  Send,
  Paperclip,
  CheckCircle2,
  Clock,
  AlertCircle,
  Building2,
  ExternalLink,
  ChevronDown,
  Info,
  ShieldAlert,
  Sparkles,
  Users,
  Wifi,
  WifiOff,
  User,
  X,
  FileText,
} from "lucide-react";
import { io, Socket } from "socket.io-client";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import { TokenStorage } from "@/lib/auth";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface SupportTicket {
  id: string;
  institutionId: string;
  subject: string;
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED";
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  lastMessageAt: string;
  lastMessageText?: string;
  unreadSuperAdmin: number;
  unreadInstitution: number;
  institution: {
    id: string;
    name: string;
    referralCode: string;
    email?: string;
    phone1?: string;
    logoUrl?: string;
    isActive: boolean;
    subscription?: {
      status: string;
      seatLimit: number;
      usedSeats: number;
      currentPeriodEnd: string;
      plan?: {
        name: string;
        code: string;
      };
    };
    _count?: {
      users: number;
      tests: number;
    };
  };
  assignedAdmin?: {
    id: string;
    name: string;
    email: string;
  };
}

interface SupportMessage {
  id: string;
  ticketId: string;
  senderType: "SUPER_ADMIN" | "INSTITUTE_ADMIN" | "SYSTEM";
  senderId?: string;
  senderName: string;
  message: string;
  attachmentUrl?: string;
  attachmentName?: string;
  isRead: boolean;
  createdAt: string;
}

const QUICK_RESPONSES = [
  "Hello! We are looking into this right away...",
  "Could you please share a screenshot or error details?",
  "The configuration fix has been applied to your school workspace.",
  "Your student seat quota has been verified and updated.",
  "Please test again and let us know if the issue persists.",
];

export default function LiveSupportCenterPage() {
  const { user } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [onlineInstitutions, setOnlineInstitutions] = useState<string[]>([]);

  // Tickets state
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [counts, setCounts] = useState({
    openCount: 0,
    inProgressCount: 0,
    resolvedCount: 0,
    totalCount: 0,
  });
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<"ALL" | "OPEN" | "IN_PROGRESS" | "RESOLVED">("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [loadingTickets, setLoadingTickets] = useState(true);

  // Active chat state
  const [activeTicket, setActiveTicket] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messageInput, setMessageInput] = useState("");
  const [sending, setSending] = useState(false);
  const [tenantTyping, setTenantTyping] = useState<string | null>(null);
  const [showProfileCard, setShowProfileCard] = useState(true);

  // Attachment state
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [selectedAttachment, setSelectedAttachment] = useState<{
    url: string;
    name: string;
  } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const socketBaseUrl =
    import.meta.env.VITE_SOCKET_URL ||
    (import.meta.env.VITE_API_URL
      ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "")
      : "http://localhost:7777");

  // 1. Initialize Socket.IO connection
  useEffect(() => {
    const token = TokenStorage.getAccessToken();
    if (!token) return;

    const newSocket = io(socketBaseUrl, {
      auth: { token },
      transports: ["websocket", "polling"],
      reconnectionAttempts: 10,
    });

    newSocket.on("connect", () => {
      setSocketConnected(true);
      newSocket.emit("register", {
        role: "SUPER_ADMIN",
        userName: user?.name || "Platform Super Admin",
      });
    });

    newSocket.on("disconnect", () => {
      setSocketConnected(false);
    });

    newSocket.on("online_status", (data: { onlineInstitutions: string[] }) => {
      if (Array.isArray(data?.onlineInstitutions)) {
        setOnlineInstitutions(data.onlineInstitutions);
      }
    });

    // Real-time updates when any ticket changes
    newSocket.on("ticket_updated", (data: { ticketId: string; ticket: SupportTicket; message?: SupportMessage }) => {
      setTickets((prev) => {
        const exists = prev.some((t) => t.id === data.ticketId);
        if (exists) {
          return prev.map((t) => (t.id === data.ticketId ? { ...t, ...data.ticket } : t));
        } else {
          return [data.ticket, ...prev];
        }
      });
      // Recalculate summary counts
      fetchTickets(false);
    });

    // Real-time message receiver for active ticket
    newSocket.on("new_message", (data: { ticketId: string; message: SupportMessage }) => {
      if (data.ticketId === selectedTicketId) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === data.message.id)) return prev;
          return [...prev, data.message];
        });
        scrollToBottom();
      }
    });

    // Typing notification
    newSocket.on("user_typing", (data: { ticketId: string; senderName: string; isTyping: boolean }) => {
      if (data.ticketId === selectedTicketId) {
        if (data.isTyping) {
          setTenantTyping(data.senderName);
        } else {
          setTenantTyping(null);
        }
      }
    });

    setSocket(newSocket);

    return () => {
      newSocket.disconnect();
    };
  }, [selectedTicketId, user?.name]);

  // 2. Fetch Tickets from REST API
  const fetchTickets = async (showLoading = true) => {
    try {
      if (showLoading) setLoadingTickets(true);
      const params: any = {};
      if (filterStatus !== "ALL") params.status = filterStatus;
      if (searchQuery.trim()) params.search = searchQuery.trim();

      const res = await api.get("/admin/support/tickets", { params });
      if (res.data?.success) {
        const ticketList: SupportTicket[] = res.data.data.tickets || [];
        setTickets(ticketList);
        setCounts(res.data.data.counts || counts);

        // Auto-select first ticket if none currently selected
        if (!selectedTicketId && ticketList.length > 0) {
          setSelectedTicketId(ticketList[0].id);
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load support tickets");
    } finally {
      if (showLoading) setLoadingTickets(false);
    }
  };

  useEffect(() => {
    fetchTickets(true);
  }, [filterStatus, searchQuery]);

  // 3. Load Active Ticket Messages
  useEffect(() => {
    if (!selectedTicketId) {
      setActiveTicket(null);
      setMessages([]);
      return;
    }

    const loadTicketMessages = async () => {
      try {
        setLoadingMessages(true);
        const res = await api.get(`/admin/support/tickets/${selectedTicketId}/messages`);
        if (res.data?.success) {
          setActiveTicket(res.data.data.ticket);
          setMessages(res.data.data.messages || []);
          scrollToBottom();

          // Inform socket room that Super Admin joined this ticket
          socket?.emit("join_ticket", { ticketId: selectedTicketId, userRole: "SUPER_ADMIN" });

          // Clear unread count locally in list
          setTickets((prev) =>
            prev.map((t) => (t.id === selectedTicketId ? { ...t, unreadSuperAdmin: 0 } : t))
          );
        }
      } catch (err: any) {
        toast.error(err?.response?.data?.message || "Failed to load messages");
      } finally {
        setLoadingMessages(false);
      }
    };

    loadTicketMessages();

    return () => {
      socket?.emit("leave_ticket", { ticketId: selectedTicketId });
    };
  }, [selectedTicketId, socket]);

  const scrollToBottom = () => {
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 100);
  };

  // 4. Send Message Handler
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!messageInput.trim() && !selectedAttachment) || !selectedTicketId || sending) {
      return;
    }

    try {
      setSending(true);
      const payload = {
        message: messageInput.trim(),
        attachmentUrl: selectedAttachment?.url || null,
        attachmentName: selectedAttachment?.name || null,
      };

      const res = await api.post(`/admin/support/tickets/${selectedTicketId}/messages`, payload);
      if (res.data?.success) {
        const newMsg: SupportMessage = res.data.data.message;
        const updatedTicket: SupportTicket = res.data.data.ticket;

        setMessages((prev) => {
          if (prev.some((m) => m.id === newMsg.id)) return prev;
          return [...prev, newMsg];
        });
        setActiveTicket(updatedTicket);
        setMessageInput("");
        setSelectedAttachment(null);
        scrollToBottom();

        // Update list
        setTickets((prev) =>
          prev.map((t) => (t.id === selectedTicketId ? { ...t, ...updatedTicket } : t))
        );
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to send message");
    } finally {
      setSending(false);
    }
  };

  // 5. Change Ticket Status
  const handleStatusChange = async (newStatus: "OPEN" | "IN_PROGRESS" | "RESOLVED") => {
    if (!selectedTicketId || activeTicket?.status === newStatus) return;

    try {
      const res = await api.patch(`/admin/support/tickets/${selectedTicketId}/status`, {
        status: newStatus,
      });
      if (res.data?.success) {
        const updated = res.data.data;
        setActiveTicket(updated);
        setTickets((prev) => prev.map((t) => (t.id === selectedTicketId ? { ...t, status: newStatus } : t)));
        fetchTickets(false);
        toast.success(`Ticket marked as ${newStatus}`);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update ticket status");
    }
  };

  // 6. Change Ticket Priority
  const handlePriorityChange = async (newPriority: "LOW" | "MEDIUM" | "HIGH" | "URGENT") => {
    if (!selectedTicketId || activeTicket?.priority === newPriority) return;

    try {
      const res = await api.patch(`/admin/support/tickets/${selectedTicketId}/priority`, {
        priority: newPriority,
      });
      if (res.data?.success) {
        const updated = res.data.data;
        setActiveTicket(updated);
        setTickets((prev) => prev.map((t) => (t.id === selectedTicketId ? { ...t, priority: newPriority } : t)));
        toast.success(`Priority updated to ${newPriority}`);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update priority");
    }
  };

  // 7. Handle File Attachment
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      toast.error("File size must be under 10MB");
      return;
    }

    try {
      setUploadingAttachment(true);
      const formData = new FormData();
      formData.append("file", file);

      const res = await api.post("/admin/support/upload", formData);
      if (res.data?.success) {
        setSelectedAttachment({
          url: res.data.data.url,
          name: res.data.data.originalName,
        });
        toast.success("Attachment uploaded successfully");
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to upload attachment");
    } finally {
      setUploadingAttachment(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const isCurrentTenantOnline =
    activeTicket?.institutionId && onlineInstitutions.includes(activeTicket.institutionId);

  const getInitials = (name: string) => {
    if (!name) return "IN";
    return name
      .split(" ")
      .map((n) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
  };

  const formatMessageTime = (isoDate: string) => {
    if (!isoDate) return "";
    const date = new Date(isoDate);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  return (
    <MainLayout title="Live Support Desk">
      <div className="space-y-4">
        {/* ─── Top Header Bar ────────────────────────────────────────────── */}
        <div className="flex flex-col md:flex-row md:items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800 gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-blue-600 text-white rounded-xl shadow-md shadow-blue-600/20">
              <Headphones className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                Tenant Live Support Center
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                Direct real-time communication desk with institutions and tenant admins
              </p>
            </div>
          </div>
        </div>

        {/* Live Status Indicators */}
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <div className="px-3 py-1.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1.5 shadow-sm">
            <span className="w-2 h-2 rounded-full bg-amber-500"></span>
            <span>{counts.openCount} Open Issues</span>
          </div>

          <div className="px-3 py-1.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 flex items-center gap-1.5 shadow-sm">
            <span className="w-2 h-2 rounded-full bg-blue-500"></span>
            <span>{counts.inProgressCount} In Progress</span>
          </div>

          <div className="px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1.5 shadow-sm">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>{counts.resolvedCount} Resolved</span>
          </div>

          <div
            className={cn(
              "px-3 py-1.5 rounded-full border flex items-center gap-1.5 shadow-sm transition-all",
              socketConnected
                ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                : "bg-red-50 text-red-700 border-red-200"
            )}
          >
            <span
              className={cn(
                "w-2 h-2 rounded-full",
                socketConnected ? "bg-emerald-500 animate-pulse" : "bg-red-500"
              )}
            ></span>
            <span>{socketConnected ? "Socket Live" : "Offline"}</span>
          </div>
        </div>
      </div>

      {/* ─── 3-Panel Communication Layout ──────────────────────────────── */}
      <div className="grid grid-cols-12 gap-4 h-[calc(100vh-14rem)] min-h-[620px] mt-2 overflow-hidden">
        {/* ─── PANEL 1: Left Ticket List (Cols 1-4) ─────────────────────── */}
        <div className="col-span-12 md:col-span-4 lg:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden">
          {/* Search Bar */}
          <div className="p-3 border-b border-slate-100">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search tenant or constituency..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white transition-all"
              />
            </div>

            {/* Filter Tabs */}
            <div className="flex items-center gap-1 mt-2.5 overflow-x-auto pb-1 text-[11px] font-bold">
              {(
                [
                  { key: "ALL", label: "All Chats" },
                  { key: "OPEN", label: "OPEN" },
                  { key: "IN_PROGRESS", label: "In Progress" },
                  { key: "RESOLVED", label: "RESOLVED" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilterStatus(tab.key)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg transition-all whitespace-nowrap cursor-pointer",
                    filterStatus === tab.key
                      ? "bg-slate-900 text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Ticket Threads List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loadingTickets ? (
              <div className="p-8 text-center text-xs text-slate-400 font-medium">
                Loading tenant channels...
              </div>
            ) : tickets.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <AlertCircle className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs text-slate-500 font-medium">No tickets found</p>
              </div>
            ) : (
              tickets.map((t) => {
                const isSelected = selectedTicketId === t.id;
                const isOnline = onlineInstitutions.includes(t.institutionId);

                return (
                  <div
                    key={t.id}
                    onClick={() => setSelectedTicketId(t.id)}
                    className={cn(
                      "p-3.5 transition-all cursor-pointer relative flex items-start gap-3 hover:bg-slate-50/80",
                      isSelected && "bg-blue-50/60 border-l-4 border-l-blue-600"
                    )}
                  >
                    {/* Circle Avatar */}
                    <div className="relative shrink-0">
                      <div className="w-10 h-10 rounded-full bg-slate-200 text-slate-700 font-black text-xs flex items-center justify-center border border-slate-300 shadow-xs">
                        {getInitials(t.institution?.name)}
                      </div>
                      {isOnline && (
                        <span className="w-3 h-3 rounded-full bg-emerald-500 border-2 border-white absolute -bottom-0.5 -right-0.5 shadow-xs"></span>
                      )}
                    </div>

                    {/* Thread Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <h4 className="text-xs font-bold text-slate-900 truncate">
                          {t.institution?.name || "Institution Channel"}
                        </h4>
                        <span className="text-[10px] text-slate-400 font-medium shrink-0">
                          {formatMessageTime(t.lastMessageAt)}
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-400 truncate mt-0.5">
                        {t.institution?.referralCode} • Live Support
                      </p>

                      <p className="text-xs text-slate-600 truncate mt-1 font-medium">
                        {t.lastMessageText || "New conversation started"}
                      </p>

                      {/* Status & Priority Badges */}
                      <div className="flex items-center gap-1.5 mt-2">
                        <span
                          className={cn(
                            "px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider",
                            t.status === "OPEN" && "bg-amber-100 text-amber-800",
                            t.status === "IN_PROGRESS" && "bg-blue-100 text-blue-800",
                            t.status === "RESOLVED" && "bg-emerald-100 text-emerald-800"
                          )}
                        >
                          {t.status.replace("_", " ")}
                        </span>

                        <span
                          className={cn(
                            "px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider",
                            t.priority === "URGENT" && "bg-red-100 text-red-700",
                            t.priority === "HIGH" && "bg-orange-100 text-orange-700",
                            t.priority === "MEDIUM" && "bg-emerald-100 text-emerald-700",
                            t.priority === "LOW" && "bg-slate-100 text-slate-700"
                          )}
                        >
                          {t.priority}
                        </span>

                        {t.unreadSuperAdmin > 0 && (
                          <span className="ml-auto w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shadow-xs">
                            {t.unreadSuperAdmin}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* ─── PANEL 2: Middle Chat Area (Cols 5-9) ────────────────────── */}
        <div
          className={cn(
            "bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden transition-all",
            showProfileCard
              ? "col-span-12 md:col-span-8 lg:col-span-6"
              : "col-span-12 md:col-span-8 lg:col-span-9"
          )}
        >
          {activeTicket ? (
            <>
              {/* Active Chat Header */}
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-white">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-slate-200 text-slate-700 font-black text-xs flex items-center justify-center border border-slate-300 shrink-0">
                    {getInitials(activeTicket.institution?.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-sm text-slate-900 truncate">
                        {activeTicket.institution?.name}
                      </h3>
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1",
                          isCurrentTenantOnline
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-slate-100 text-slate-500"
                        )}
                      >
                        <span
                          className={cn(
                            "w-1.5 h-1.5 rounded-full",
                            isCurrentTenantOnline ? "bg-emerald-500 animate-pulse" : "bg-slate-400"
                          )}
                        ></span>
                        <span>{isCurrentTenantOnline ? "Online" : "Offline"}</span>
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 truncate">
                      {activeTicket.institution?.referralCode} • Live Support Channel
                    </p>
                  </div>
                </div>

                {/* Actions: Status & Priority Dropdowns */}
                <div className="flex items-center gap-2">
                  {/* Status Selector */}
                  <select
                    value={activeTicket.status}
                    onChange={(e) => handleStatusChange(e.target.value as any)}
                    className="text-xs font-bold px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer shadow-xs"
                  >
                    <option value="OPEN">Open</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="RESOLVED">Resolved</option>
                  </select>

                  {/* Priority Selector */}
                  <select
                    value={activeTicket.priority}
                    onChange={(e) => handlePriorityChange(e.target.value as any)}
                    className="text-xs font-bold px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer shadow-xs"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent</option>
                  </select>

                  {/* Toggle Profile Button */}
                  <button
                    type="button"
                    onClick={() => setShowProfileCard(!showProfileCard)}
                    className={cn(
                      "p-1.5 rounded-xl border transition-all cursor-pointer",
                      showProfileCard
                        ? "bg-blue-50 text-blue-600 border-blue-200"
                        : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
                    )}
                    title="Toggle Institute Profile"
                  >
                    <Info className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Message Feed Area */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/40">
                {/* System Welcome Greeting Bubble */}
                <div className="max-w-xl mx-auto my-2">
                  <div className="bg-slate-100 border border-slate-200/80 rounded-2xl p-3 text-center text-xs text-slate-600 leading-relaxed shadow-xs">
                    Welcome to Priority Live Support! Our technical and operations team is here to
                    assist <span className="font-bold">{activeTicket.institution?.name}</span>. Please
                    describe your query, request, or issue.
                  </div>
                </div>

                {loadingMessages ? (
                  <div className="py-12 text-center text-xs text-slate-400">Loading conversation...</div>
                ) : (
                  messages.map((msg) => {
                    const isSuperAdmin = msg.senderType === "SUPER_ADMIN";
                    const isSystem = msg.senderType === "SYSTEM";

                    if (isSystem) {
                      return (
                        <div key={msg.id} className="text-center my-2">
                          <span className="px-3 py-1 rounded-full bg-slate-200/70 text-slate-600 text-[11px] font-semibold">
                            {msg.message}
                          </span>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={msg.id}
                        className={cn("flex flex-col space-y-1", isSuperAdmin ? "items-start" : "items-end")}
                      >
                        {/* Sender Label & Time */}
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 px-1 font-semibold">
                          <span>
                            {msg.senderName} ({isSuperAdmin ? "SYSTEM_ADMIN" : "INSTITUTE_ADMIN"})
                          </span>
                          <span>•</span>
                          <span>{formatMessageTime(msg.createdAt)}</span>
                        </div>

                        {/* Bubble */}
                        <div
                          className={cn(
                            "max-w-md rounded-2xl px-4 py-2.5 text-xs shadow-xs transition-all",
                            isSuperAdmin
                              ? "bg-white text-slate-900 border border-slate-200 rounded-tl-xs"
                              : "bg-blue-600 text-white rounded-tr-xs"
                          )}
                        >
                          <p className="whitespace-pre-wrap leading-relaxed">{msg.message}</p>

                          {/* Attachment Link if any */}
                          {msg.attachmentUrl && (
                            <a
                              href={msg.attachmentUrl}
                              target="_blank"
                              rel="noreferrer"
                              className={cn(
                                "mt-2 pt-2 border-t flex items-center gap-2 text-[11px] font-bold underline truncate",
                                isSuperAdmin ? "border-slate-100 text-blue-600" : "border-blue-500 text-blue-100"
                              )}
                            >
                              <Paperclip className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{msg.attachmentName || "View Attachment"}</span>
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}

                {/* Tenant Typing Indicator */}
                {tenantTyping && (
                  <div className="flex items-center gap-2 text-xs text-slate-400 italic">
                    <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
                    <span>{tenantTyping} is typing a response...</span>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Quick Reply Suggestion Chips */}
              <div className="px-4 py-2 bg-white border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto text-[11px]">
                {QUICK_RESPONSES.map((chip, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setMessageInput(chip)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium whitespace-nowrap transition-colors cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              {/* Attachment Preview Chip */}
              {selectedAttachment && (
                <div className="px-4 py-1.5 bg-blue-50 border-t border-blue-100 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 text-blue-700 font-medium truncate">
                    <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="truncate">Attached: {selectedAttachment.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAttachment(null)}
                    className="text-slate-400 hover:text-red-500 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Chat Input Bar */}
              <form
                onSubmit={handleSendMessage}
                className="p-3 bg-white border-t border-slate-200 flex items-center gap-2"
              >
                {/* Hidden File Input */}
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  className="hidden"
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
                />

                <button
                  type="button"
                  disabled={uploadingAttachment}
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2.5 rounded-xl border border-slate-200 text-slate-500 hover:text-blue-600 hover:border-blue-300 hover:bg-blue-50/50 transition-all cursor-pointer"
                  title="Attach screenshot or document"
                >
                  <Paperclip className="w-4 h-4" />
                </button>

                <input
                  type="text"
                  placeholder="Type your response to the constituent office... (Press Enter to send)"
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white transition-all"
                />

                <button
                  type="submit"
                  disabled={sending || (!messageInput.trim() && !selectedAttachment)}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-600/20 transition-all cursor-pointer"
                >
                  <span>Send</span>
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3 text-slate-400">
              <Headphones className="w-12 h-12 text-slate-300" />
              <h3 className="font-bold text-slate-700">No Channel Selected</h3>
              <p className="text-xs max-w-sm">
                Select an institution from the left list to view active queries, respond to inquiries, or update resolution status.
              </p>
            </div>
          )}
        </div>

        {/* ─── PANEL 3: Right Tenant Profile / Context Card (Cols 10-12) ─── */}
        {showProfileCard && (
          <div className="col-span-12 lg:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-6 overflow-y-auto">
            {activeTicket ? (
              <>
                <div className="border-b border-slate-100 pb-4">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                    TENANT PROFILE
                  </span>

                  <div className="flex items-center gap-3 mt-3">
                    <div className="w-12 h-12 rounded-full bg-slate-200 text-slate-800 font-black text-sm flex items-center justify-center border border-slate-300 shadow-xs">
                      {getInitials(activeTicket.institution?.name)}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm text-slate-900 truncate">
                        {activeTicket.institution?.name}
                      </h4>
                      <p className="text-xs text-slate-500 font-medium truncate">
                        {activeTicket.institution?.referralCode}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Account Details */}
                <div className="space-y-3 text-xs">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">
                      Constituency / Campus
                    </span>
                    <span className="font-semibold text-slate-800 mt-0.5 block truncate">
                      {activeTicket.institution?.name}
                    </span>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">
                      Account Status
                    </span>
                    <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                      {activeTicket.institution?.isActive ? "ACTIVE" : "INACTIVE"}
                    </span>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">
                      Subscription Tier
                    </span>
                    <span className="font-bold text-blue-600 mt-0.5 block">
                      {activeTicket.institution?.subscription?.plan?.name || "Growth Platform License"}
                    </span>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">
                      Student Seat Quota
                    </span>
                    <span className="font-semibold text-slate-800 mt-0.5 block">
                      {activeTicket.institution?.subscription?.usedSeats || 0} /{" "}
                      {activeTicket.institution?.subscription?.seatLimit || 500} Seats Used
                    </span>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">
                      Official Contact
                    </span>
                    <span className="font-medium text-slate-700 mt-0.5 block truncate">
                      {activeTicket.institution?.email || "No email on record"}
                    </span>
                    <span className="font-medium text-slate-700 block truncate">
                      {activeTicket.institution?.phone1 || "No phone on record"}
                    </span>
                  </div>
                </div>

                {/* Resolution Actions */}
                <div className="pt-4 border-t border-slate-100 space-y-2.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                    Resolution Actions
                  </span>

                  <button
                    type="button"
                    onClick={() => handleStatusChange("RESOLVED")}
                    className="w-full py-2.5 px-3 rounded-xl border border-emerald-600 text-emerald-700 hover:bg-emerald-50 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Mark Issue Resolved</span>
                  </button>

                  <Link
                    to={`/institutions`}
                    className="w-full py-2.5 px-3 rounded-xl border border-slate-900 text-slate-900 hover:bg-slate-900 hover:text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-xs"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open in Tenants Directory</span>
                  </Link>
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-xs text-slate-400">
                Select a channel to review institute metadata.
              </div>
            )}
          </div>
        )}
      </div>
      </div>
    </MainLayout>
  );
}
