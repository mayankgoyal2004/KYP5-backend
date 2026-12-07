import React, { useState, useEffect, useRef } from "react";
import {
  Headphones,
  Send,
  Paperclip,
  CheckCheck,
  CheckCircle2,
  AlertCircle,
  FileText,
  Clock,
  Sparkles,
  Building2,
  X,
} from "lucide-react";
import { io } from "socket.io-client";
import api from "../lib/api";
import { useTenantAuth } from "../contexts/TenantAuthContext";
import { toast } from "sonner";
import { cn } from "../lib/utils";

const QUICK_TOPICS = [
  "DNS & Custom Domain Setup",
  "Question Bank & Scoring",
  "Billing or Subscription",
  "Passcode & Anti-cheat",
  "Student Seat Quota Top-up",
];

export default function InstitutionSupportPage() {
  const { user, institution } = useTenantAuth();
  const [socket, setSocket] = useState(null);
  const [superAdminOnline, setSuperAdminOnline] = useState(true);

  const [ticket, setTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [messageInput, setMessageInput] = useState("");
  const [sending, setSending] = useState(false);
  const [adminTyping, setAdminTyping] = useState(false);

  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [selectedAttachment, setSelectedAttachment] = useState(null);

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);

  const socketBaseUrl =
    import.meta.env.VITE_SOCKET_URL ||
    (import.meta.env.VITE_API_URL
      ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "")
      : "http://localhost:7777");

  // 1. Socket.IO connection
  useEffect(() => {
    const token = localStorage.getItem("tenantToken");
    if (!institution?.id || !token) return;

    const newSocket = io(socketBaseUrl, {
      auth: { token },
      transports: ["websocket", "polling"],
      reconnectionAttempts: 10,
    });

    newSocket.on("connect", () => {
      newSocket.emit("register", {
        role: "INSTITUTION_ADMIN",
        institutionId: institution.id,
        userName: user?.name || "Institute Admin",
      });
    });

    newSocket.on("online_status", (data) => {
      setSuperAdminOnline(Boolean(data?.superAdminOnline));
    });

    newSocket.on("ticket_updated", (data) => {
      if (data?.ticket) {
        setTicket((prev) => ({ ...prev, ...data.ticket }));
      }
    });

    newSocket.on("new_message", (data) => {
      if (data?.message) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === data.message.id)) return prev;
          return [...prev, data.message];
        });
        scrollToBottom();
      }
    });

    newSocket.on("user_typing", (data) => {
      if (data?.isTyping) {
        setAdminTyping(true);
      } else {
        setAdminTyping(false);
      }
    });

    setSocket(newSocket);

    return () => {
      newSocket.disconnect();
    };
  }, [institution?.id, user?.name]);

  // 2. Load ticket
  useEffect(() => {
    if (!institution?.id) return;

    const fetchTicketData = async () => {
      try {
        setLoading(true);
        const res = await api.get("/institution/support/ticket");
        if (res.data?.success) {
          const ticketData = res.data.data.ticket;
          const msgList = res.data.data.messages || [];
          setTicket(ticketData);
          setMessages(msgList);
          scrollToBottom();

          if (ticketData?.id) {
            socket?.emit("join_ticket", {
              ticketId: ticketData.id,
              userRole: "INSTITUTION_ADMIN",
            });
          }
        }
      } catch (err) {
        toast.error("Failed to load support channel");
      } finally {
        setLoading(false);
      }
    };

    fetchTicketData();
  }, [institution?.id, socket]);

  const scrollToBottom = () => {
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 100);
  };

  const handleSendMessage = async (e) => {
    if (e) e.preventDefault();
    if ((!messageInput.trim() && !selectedAttachment) || sending) return;

    try {
      setSending(true);
      const payload = {
        ticketId: ticket?.id,
        message: messageInput.trim(),
        attachmentUrl: selectedAttachment?.url || null,
        attachmentName: selectedAttachment?.name || null,
      };

      const res = await api.post("/institution/support/messages", payload);
      if (res.data?.success) {
        const newMsg = res.data.data.message;
        const updatedTicket = res.data.data.ticket;

        setMessages((prev) => {
          if (prev.some((m) => m.id === newMsg.id)) return prev;
          return [...prev, newMsg];
        });
        setTicket(updatedTicket);
        setMessageInput("");
        setSelectedAttachment(null);
        scrollToBottom();
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to send message");
    } finally {
      setSending(false);
    }
  };

  const handleMarkResolved = async () => {
    if (!ticket?.id) return;
    try {
      const res = await api.post("/institution/support/resolve", {
        ticketId: ticket.id,
      });
      if (res.data?.success) {
        setTicket(res.data.data);
        toast.success("Ticket marked as resolved");
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to mark ticket resolved");
    }
  };

  const handleFileUpload = async (e) => {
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

      const res = await api.post("/institution/support/upload", formData);
      if (res.data?.success) {
        setSelectedAttachment({
          url: res.data.data.url,
          name: res.data.data.originalName,
        });
        toast.success("Attachment ready to send");
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to upload file");
    } finally {
      setUploadingAttachment(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const formatMessageTime = (isoDate) => {
    if (!isoDate) return "";
    const date = new Date(isoDate);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  return (
    <div className="max-w-4xl mx-auto h-[calc(100vh-12rem)] flex flex-col rounded-3xl bg-white border border-slate-200/80 shadow-xl overflow-hidden">
      {/* Top Header */}
      <div className="bg-[#0f4c81] text-white p-5 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center border border-white/20">
            <Headphones className="w-6 h-6 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-black text-base text-white">Priority Support Desk</h2>
              <span className="px-2.5 py-0.5 rounded-full bg-white/20 text-white text-[10px] font-black uppercase tracking-wider">
                Super Admin
              </span>
            </div>
            <p className="text-xs text-blue-100/80 font-medium mt-0.5">
              {superAdminOnline
                ? "Support Lead Online • Direct Live Desk"
                : "Support Desk Standby"}
            </p>
          </div>
        </div>

        {/* Ticket Status & Resolution Action */}
        <div className="flex items-center gap-3">
          <div className="bg-white/10 px-3 py-1.5 rounded-xl border border-white/20 flex items-center gap-2 text-xs">
            <span className="font-semibold text-white/80">Status:</span>
            <span
              className={cn(
                "px-2 py-0.5 rounded font-black text-[10px] uppercase",
                ticket?.status === "OPEN" && "bg-amber-400 text-slate-950",
                ticket?.status === "IN_PROGRESS" && "bg-blue-400 text-slate-950",
                ticket?.status === "RESOLVED" && "bg-emerald-400 text-slate-950"
              )}
            >
              {ticket?.status || "OPEN"}
            </span>
          </div>

          {ticket?.status !== "RESOLVED" ? (
            <button
              type="button"
              onClick={handleMarkResolved}
              className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center gap-1 transition-all cursor-pointer shadow-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Mark Resolved</span>
            </button>
          ) : (
            <span className="text-xs font-bold text-emerald-300 flex items-center gap-1">
              <CheckCircle2 className="w-4 h-4" />
              <span>Resolved</span>
            </span>
          )}
        </div>
      </div>

      {/* Message History */}
      <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-slate-50/50">
        <div className="max-w-xl mx-auto my-2">
          <div className="bg-slate-100 border border-slate-200/80 rounded-2xl p-4 text-center text-xs text-slate-600 leading-relaxed shadow-xs">
            Welcome to Priority Live Support! Our technical and operations team is here to assist{" "}
            <span className="font-bold text-slate-800">{institution?.name}</span>. Please describe
            your query, request, or issue.
          </div>
        </div>

        {loading ? (
          <div className="py-16 text-center text-xs text-slate-400">Loading conversation...</div>
        ) : (
          messages.map((msg) => {
            const isTenant = msg.senderType === "INSTITUTE_ADMIN";
            const isSystem = msg.senderType === "SYSTEM";

            if (isSystem) {
              return (
                <div key={msg.id} className="text-center my-2">
                  <span className="px-3 py-1 rounded-full bg-slate-200/80 text-slate-600 text-[11px] font-semibold">
                    {msg.message}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={msg.id}
                className={cn("flex flex-col space-y-1", isTenant ? "items-end" : "items-start")}
              >
                {!isTenant && (
                  <span className="text-[11px] text-slate-400 font-bold px-1">
                    {msg.senderName} (Super Admin)
                  </span>
                )}

                <div
                  className={cn(
                    "max-w-[80%] rounded-2xl px-5 py-3 text-xs shadow-xs transition-all",
                    isTenant
                      ? "bg-[#0f4c81] text-white rounded-tr-xs"
                      : "bg-white text-slate-900 border border-slate-200 rounded-tl-xs"
                  )}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.message}</p>

                  {msg.attachmentUrl && (
                    <a
                      href={msg.attachmentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className={cn(
                        "mt-2 pt-2 border-t flex items-center gap-2 text-xs font-bold underline truncate",
                        isTenant ? "border-blue-400/40 text-blue-100" : "border-slate-100 text-blue-600"
                      )}
                    >
                      <Paperclip className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{msg.attachmentName || "View Attachment"}</span>
                    </a>
                  )}
                </div>

                <div
                  className={cn(
                    "flex items-center gap-1 text-[10px] text-slate-400 px-1 font-medium",
                    isTenant ? "justify-end" : "justify-start"
                  )}
                >
                  <span>{formatMessageTime(msg.createdAt)}</span>
                  {isTenant && <CheckCheck className="w-3.5 h-3.5 text-blue-600" />}
                </div>
              </div>
            );
          })
        )}

        {adminTyping && (
          <div className="flex items-center gap-2 text-xs text-slate-400 italic">
            <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse"></span>
            <span>Platform Super Admin is typing...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Quick Action Suggestion Chips */}
      <div className="px-5 py-2.5 bg-white border-t border-slate-100 flex items-center gap-2 overflow-x-auto text-xs shrink-0">
        {QUICK_TOPICS.map((topic, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setMessageInput(`Inquiry regarding: ${topic}`)}
            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold whitespace-nowrap transition-colors cursor-pointer border border-slate-200/60"
          >
            {topic}
          </button>
        ))}
      </div>

      {/* Attachment Preview */}
      {selectedAttachment && (
        <div className="px-5 py-2 bg-blue-50 border-t border-blue-100 flex items-center justify-between text-xs shrink-0">
          <span className="truncate text-blue-700 font-semibold">
            📎 {selectedAttachment.name}
          </span>
          <button
            type="button"
            onClick={() => setSelectedAttachment(null)}
            className="text-slate-400 hover:text-red-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Input Bar */}
      <form
        onSubmit={handleSendMessage}
        className="p-4 bg-white border-t border-slate-200 flex items-center gap-3 shrink-0"
      >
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
          className="p-3 rounded-2xl border border-slate-200 text-slate-500 hover:text-blue-600 hover:bg-slate-50 transition-colors cursor-pointer"
          title="Attach file"
        >
          <Paperclip className="w-5 h-5" />
        </button>

        <input
          type="text"
          placeholder="Type your issue or query..."
          value={messageInput}
          onChange={(e) => setMessageInput(e.target.value)}
          className="flex-1 px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#0f4c81] focus:bg-white transition-all"
        />

        <button
          type="submit"
          disabled={sending || (!messageInput.trim() && !selectedAttachment)}
          className="px-6 py-3 bg-[#0f4c81] hover:bg-[#0b3b64] disabled:opacity-50 text-white rounded-2xl font-bold text-xs flex items-center gap-2 shadow-md transition-all cursor-pointer"
        >
          <span>Send</span>
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
