import { Server as HttpServer } from "http";
import { Server, Socket } from "socket.io";
import prisma from "./prisma.js";
import logger from "../utils/logger.js";

let io: Server | null = null;

// Track active connections
const onlineInstitutions = new Set<string>();
let superAdminOnlineCount = 0;

export const initSocket = (server: HttpServer): Server => {
  io = new Server(server, {
    cors: {
      origin: "*",
      methods: ["GET", "POST", "PATCH"],
      credentials: true,
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  io.on("connection", (socket: Socket) => {
    logger.info(`[Socket.IO] Client connected: ${socket.id}`);

    // Register user/role and institute context
    socket.on("register", (data: { role?: string; institutionId?: string; userName?: string }) => {
      const { role, institutionId, userName } = data || {};
      socket.data = { role, institutionId, userName };

      if (role === "SUPER_ADMIN" || role === "ADMIN") {
        socket.join("super_admin_support");
        superAdminOnlineCount++;
        logger.info(`[Socket.IO] Super Admin registered: ${socket.id} (${userName || "Admin"})`);
      }

      if (institutionId) {
        socket.join(`institution_${institutionId}`);
        onlineInstitutions.add(institutionId);
        logger.info(`[Socket.IO] Institution registered: ${socket.id} (${institutionId})`);
      }

      // Broadcast updated online presence
      broadcastOnlineStatus();
    });

    // Join specific ticket room
    socket.on("join_ticket", async (data: { ticketId: string; userRole?: string }) => {
      if (!data?.ticketId) return;
      const room = `ticket_${data.ticketId}`;
      socket.join(room);
      logger.info(`[Socket.IO] Socket ${socket.id} joined room ${room}`);

      // Reset unread count in DB depending on who joined
      try {
        if (data.userRole === "SUPER_ADMIN" || data.userRole === "ADMIN") {
          await prisma.supportTicket.updateMany({
            where: { id: data.ticketId },
            data: { unreadSuperAdmin: 0 },
          });
          await prisma.supportMessage.updateMany({
            where: { ticketId: data.ticketId, senderType: "INSTITUTE_ADMIN", isRead: false },
            data: { isRead: true },
          });
        } else {
          await prisma.supportTicket.updateMany({
            where: { id: data.ticketId },
            data: { unreadInstitution: 0 },
          });
          await prisma.supportMessage.updateMany({
            where: { ticketId: data.ticketId, senderType: "SUPER_ADMIN", isRead: false },
            data: { isRead: true },
          });
        }
      } catch (err) {
        logger.error(`[Socket.IO] Error resetting unread count on join_ticket:`, err);
      }
    });

    // Leave ticket room
    socket.on("leave_ticket", (data: { ticketId: string }) => {
      if (!data?.ticketId) return;
      socket.leave(`ticket_${data.ticketId}`);
    });

    // Typing indicator
    socket.on("typing", (data: { ticketId: string; senderName: string; isTyping: boolean }) => {
      if (!data?.ticketId) return;
      socket.to(`ticket_${data.ticketId}`).emit("user_typing", {
        ticketId: data.ticketId,
        senderName: data.senderName,
        isTyping: data.isTyping,
      });
    });

    // Disconnect cleanup
    socket.on("disconnect", () => {
      if (socket.data?.role === "SUPER_ADMIN" || socket.data?.role === "ADMIN") {
        superAdminOnlineCount = Math.max(0, superAdminOnlineCount - 1);
      }
      if (socket.data?.institutionId) {
        // Check if other sockets still active for this institution
        const activeSockets = io?.sockets.adapter.rooms.get(`institution_${socket.data.institutionId}`);
        if (!activeSockets || activeSockets.size === 0) {
          onlineInstitutions.delete(socket.data.institutionId);
        }
      }
      broadcastOnlineStatus();
      logger.info(`[Socket.IO] Client disconnected: ${socket.id}`);
    });
  });

  return io;
};

export const getIO = (): Server => {
  if (!io) {
    throw new Error("Socket.IO has not been initialized. Call initSocket first.");
  }
  return io;
};

export const broadcastOnlineStatus = () => {
  if (!io) return;
  io.emit("online_status", {
    superAdminOnline: superAdminOnlineCount > 0,
    onlineInstitutions: Array.from(onlineInstitutions),
  });
};

export const emitTicketMessage = (ticketId: string, institutionId: string, message: any, ticketUpdate: any) => {
  if (!io) return;
  // 1. Send to ticket room
  io.to(`ticket_${ticketId}`).emit("new_message", { ticketId, message });

  // 2. Broadcast ticket update to Super Admin desk
  io.to("super_admin_support").emit("ticket_updated", {
    ticketId,
    ticket: ticketUpdate,
    message,
  });

  // 3. Broadcast ticket update to specific Institution room
  io.to(`institution_${institutionId}`).emit("ticket_updated", {
    ticketId,
    ticket: ticketUpdate,
    message,
  });
};

export const emitTicketStatusChanged = (ticketId: string, institutionId: string, ticket: any) => {
  if (!io) return;
  io.to(`ticket_${ticketId}`).emit("status_changed", { ticketId, ticket });
  io.to("super_admin_support").emit("ticket_updated", { ticketId, ticket });
  io.to(`institution_${institutionId}`).emit("ticket_updated", { ticketId, ticket });
};
