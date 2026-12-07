import React, { useState, useEffect, useRef } from "react";
import {
  Headphones,
  X,
  Send,
  Paperclip,
  CheckCheck,
  Check,
  CheckCircle2,
  Maximize2,
  Minimize2,
  AlertCircle,
  FileText,
  Sparkles,
} from "lucide-react";
import { io } from "socket.io-client";
import api from "../../lib/api";
import { useTenantAuth } from "../../contexts/TenantAuthContext";
import { toast } from "sonner";
import { cn } from "../../lib/utils";

const QUICK_TOPICS = [
  "DNS & Custom Domain Setup",
  "Question Bank & Scoring",
  "Billing or Subscription",
  "Passcode & Anti-cheat",
  "Student Seat Quota Top-up",
];

export function InstitutionLiveSupportWidget() {
  const { user, institution } = useTenantAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  const [socket, setSocket] = useState(null);
  const [superAdminOnline, setSuperAdminOnline] = useState(true);

  const [ticket, setTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [messageInput, setMessageInput] = useState("");
  const [sending, setSending] = useState(false);
  const [adminTyping, setAdminTyping] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [selectedAttachment, setSelectedAttachment] = useState(null);

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);

  const socketBaseUrl =
    import.meta.env.VITE_SOCKET_URL ||
    (import.meta.env.VITE_API_URL
      ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "")
      : "http://localhost:7777");

  // 1. Initialize Socket.IO connection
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

    // Handle real-time ticket updates
    newSocket.on("ticket_updated", (data) => {
      if (data?.ticket) {
        setTicket((prev) => ({ ...prev, ...data.ticket }));
      }
    });

    // Handle new message arrival
    newSocket.on("new_message", (data) => {
      if (data?.message) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === data.message.id)) return prev;
          return [...prev, data.message];
        });
        scrollToBottom();

        // Increment unread if drawer is closed
        if (!isOpen && data.message.senderType === "SUPER_ADMIN") {
          setUnreadCount((c) => c + 1);
        }
      }
    });

    // Handle typing status from Super Admin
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
  }, [institution?.id, user?.name, isOpen]);

  // 2. Load or initialize Ticket on Open
  useEffect(() => {
    if (!isOpen || !institution?.id) return;

    const fetchTicketData = async () => {
      try {
        setLoading(true);
        const res = await api.get("/institution/support/ticket");
        if (res.data?.success) {
          const ticketData = res.data.data.ticket;
          const msgList = res.data.data.messages || [];
          setTicket(ticketData);
          setMessages(msgList);
          setUnreadCount(0);
          scrollToBottom();

          // Join ticket room on socket
          if (ticketData?.id) {
            socket?.emit("join_ticket", {
              ticketId: ticketData.id,
              userRole: "INSTITUTION_ADMIN",
            });
          }
        }
      } catch (err) {
        console.error("Failed to load institution support ticket:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchTicketData();
  }, [isOpen, institution?.id, socket]);

  const scrollToBottom = () => {
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 100);
  };

  // 3. Send Message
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

  // 4. Mark Ticket Resolved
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

  // 5. File Upload Handler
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

  // Listen to custom event to open widget from sidebar
  useEffect(() => {
    const handleOpenSupport = () => {
      setIsOpen(true);
    };
    window.addEventListener("open-institution-support", handleOpenSupport);
    return () => {
      window.removeEventListener("open-institution-support", handleOpenSupport);
    };
  }, []);

  return (
    <>
      {/* ─── Floating Launcher Trigger Button (Bottom Right) ────────── */}
      <div className="fixed bottom-6 right-6 z-50">
        <button
          type="button"
          onClick={() => {
            setIsOpen(!isOpen);
            if (!isOpen) setUnreadCount(0);
          }}
          className={cn(
            "w-14 h-14 rounded-full bg-[#0f4c81] text-white flex items-center justify-center shadow-2xl hover:scale-105 transition-all cursor-pointer relative",
            isOpen && "rotate-90 bg-slate-900"
          )}
          title="Priority Live Support Desk"
        >
          {isOpen ? (
            <X className="w-6 h-6 text-white" />
          ) : (
            <Headphones className="w-6 h-6 text-white" />
          )}

          {/* Unread count badge */}
          {!isOpen && unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-500 text-white font-black text-[10px] flex items-center justify-center border-2 border-white animate-bounce shadow-md">
              {unreadCount}
            </span>
          )}

          {/* Online status indicator dot */}
          {!isOpen && unreadCount === 0 && (
            <span
              className={cn(
                "absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-white",
                superAdminOnline ? "bg-emerald-400" : "bg-slate-400"
              )}
            ></span>
          )}
        </button>
      </div>

      {/* ─── Floating Support Window (Matches Image 2) ────────────────── */}
      {isOpen && (
        <div
          className={cn(
            "fixed right-6 z-50 rounded-3xl bg-white shadow-2xl border border-slate-200/80 flex flex-col overflow-hidden transition-all duration-200 animate-in fade-in slide-in-from-bottom-5",
            isExpanded
              ? "bottom-6 w-[560px] max-w-[calc(100vw-2rem)] h-[760px] max-h-[calc(100vh-3rem)]"
              : "bottom-24 w-[420px] max-w-[calc(100vw-2rem)] h-[620px] max-h-[calc(100vh-7rem)]"
          )}
        >
          {/* Header Bar (Navy Blue Theme, exactly matching Image 2) */}
          <div className="bg-[#0f4c81] text-white p-4 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center border border-white/20">
                  <Headphones className="w-5 h-5 text-white" />
                </div>
                <span
                  className={cn(
                    "w-2.5 h-2.5 rounded-full border-2 border-[#0f4c81] absolute -bottom-0.5 -right-0.5",
                    superAdminOnline ? "bg-emerald-400 animate-pulse" : "bg-slate-400"
                  )}
                ></span>
              </div>

              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-sm text-white">Priority Support Desk</h3>
                  <span className="px-2 py-0.5 rounded-md bg-white/20 text-white text-[10px] font-black uppercase tracking-wider">
                    Super Admin
                  </span>
                </div>
                <p className="text-[11px] text-blue-100/80 font-medium">
                  {superAdminOnline ? "Support Lead Online • Direct Desk" : "Support Desk Standby"}
                </p>
              </div>
            </div>

            {/* Window controls */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIsExpanded(!isExpanded)}
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title={isExpanded ? "Restore" : "Expand"}
              >
                {isExpanded ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title="Minimize Desk"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Subheader: Ticket Status Bar */}
          <div className="px-4 py-2 bg-white border-b border-slate-100 flex items-center justify-between text-xs shrink-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-500">Ticket Status:</span>
              <span
                className={cn(
                  "px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider",
                  ticket?.status === "OPEN" && "bg-amber-100 text-amber-800",
                  ticket?.status === "IN_PROGRESS" && "bg-blue-100 text-blue-800",
                  ticket?.status === "RESOLVED" && "bg-emerald-100 text-emerald-800"
                )}
              >
                {ticket?.status || "OPEN"}
              </span>
            </div>

            {ticket?.status !== "RESOLVED" ? (
              <button
                type="button"
                onClick={handleMarkResolved}
                className="text-xs font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>Mark Resolved</span>
              </button>
            ) : (
              <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Issue Resolved</span>
              </span>
            )}
          </div>

          {/* Messages Feed (Scrollable) */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/50">
            {/* Greeting Card */}
            <div className="bg-slate-100 border border-slate-200/80 rounded-2xl p-3 text-center text-xs text-slate-600 leading-relaxed shadow-xs">
              Welcome to Priority Live Support! Our technical and operations team is here to
              assist <span className="font-bold">{institution?.name}</span>. Please describe your
              query, request, or issue.
            </div>

            {loading ? (
              <div className="py-12 text-center text-xs text-slate-400">Loading conversation...</div>
            ) : (
              messages.map((msg) => {
                const isTenant = msg.senderType === "INSTITUTE_ADMIN";
                const isSystem = msg.senderType === "SYSTEM";

                if (isSystem) {
                  return (
                    <div key={msg.id} className="text-center my-1.5">
                      <span className="px-2.5 py-0.5 rounded-full bg-slate-200/80 text-slate-600 text-[10px] font-semibold">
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
                      <span className="text-[10px] text-slate-400 font-bold px-1">
                        {msg.senderName} (Super Admin)
                      </span>
                    )}

                    <div
                      className={cn(
                        "max-w-[85%] rounded-2xl px-4 py-2.5 text-xs shadow-xs transition-all",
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
                            "mt-2 pt-1.5 border-t flex items-center gap-1.5 text-[10px] font-bold underline truncate",
                            isTenant ? "border-blue-400/40 text-blue-100" : "border-slate-100 text-blue-600"
                          )}
                        >
                          <Paperclip className="w-3 h-3 shrink-0" />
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
                      {isTenant && <CheckCheck className="w-3 h-3 text-blue-600" />}
                    </div>
                  </div>
                );
              })
            )}

            {adminTyping && (
              <div className="flex items-center gap-2 text-xs text-slate-400 italic">
                <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse"></span>
                <span>Support Lead is typing...</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Quick Action Suggestion Chips (Matches Image 2) */}
          <div className="px-3 py-2 bg-white border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto text-[11px] shrink-0">
            {QUICK_TOPICS.map((topic, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setMessageInput(`Inquiry regarding: ${topic}`)}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium whitespace-nowrap transition-colors cursor-pointer border border-slate-200/60"
              >
                {topic}
              </button>
            ))}
          </div>

          {/* Attachment Preview */}
          {selectedAttachment && (
            <div className="px-3 py-1 bg-blue-50 border-t border-blue-100 flex items-center justify-between text-xs shrink-0">
              <span className="truncate text-blue-700 font-medium">
                📎 {selectedAttachment.name}
              </span>
              <button
                type="button"
                onClick={() => setSelectedAttachment(null)}
                className="text-slate-400 hover:text-red-500 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Input Footer Bar */}
          <form
            onSubmit={handleSendMessage}
            className="p-3 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0"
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
              className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-blue-600 hover:bg-slate-50 transition-colors cursor-pointer"
              title="Attach screenshot or document"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <input
              type="text"
              placeholder="Type your issue or query..."
              value={messageInput}
              onChange={(e) => setMessageInput(e.target.value)}
              className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#0f4c81] focus:bg-white transition-all"
            />

            <button
              type="submit"
              disabled={sending || (!messageInput.trim() && !selectedAttachment)}
              className="p-2.5 bg-[#0f4c81] hover:bg-[#0b3b64] disabled:opacity-50 text-white rounded-xl shadow-md transition-all cursor-pointer"
              title="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
