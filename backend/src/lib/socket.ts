import { Server as HttpServer } from "http";
import { Server, Socket } from "socket.io";
import prisma from "./prisma.js";
import { verifyAccessToken } from "./jwt.js";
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

  // Authenticate every Socket.IO handshake using verified JWT + database identity
  io.use(async (socket, next) => {
    try {
      const authToken =
        typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token.trim() : "";
      const headerAuth =
        typeof socket.handshake.headers?.authorization === "string"
          ? socket.handshake.headers.authorization
          : "";
      const bearerToken = headerAuth.startsWith("Bearer ") ? headerAuth.slice(7).trim() : "";
      const token = authToken || bearerToken;

      if (!token) {
        return next(new Error("Authentication required"));
      }

      const decoded = verifyAccessToken(token);
      const user = await prisma.user.findUnique({
        where: { id: decoded.id },
        select: {
          id: true,
          name: true,
          isActive: true,
          institutionId: true,
          role: { select: { name: true } },
          memberships: {
            where: { status: "ACTIVE" },
            select: { institutionId: true, role: true },
            take: 1,
          },
        },
      });

      if (!user || !user.isActive) {
        return next(new Error("Account inactive or not found"));
      }

      const dbRole = user.role?.name || decoded.role;
      const isAdmin = dbRole === "SUPER_ADMIN" || dbRole === "ADMIN";
      const institutionId = user.memberships[0]?.institutionId || user.institutionId || null;

      if (!isAdmin && !institutionId) {
        return next(new Error("Insufficient permissions for support socket"));
      }

      socket.data = {
        userId: user.id,
        role: isAdmin ? "SUPER_ADMIN" : user.memberships[0]?.role || "INSTITUTION_ADMIN",
        isAdmin,
        institutionId,
        userName: user.name || decoded.name || "User",
      };

      next();
    } catch (err: any) {
      logger.warn(`[Socket.IO] Handshake auth rejected: ${err?.message || "Invalid token"}`);
      next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", (socket: Socket) => {
    const { isAdmin, institutionId, userName } = socket.data as {
      isAdmin: boolean;
      institutionId: string | null;
      userName: string;
    };
    logger.info(`[Socket.IO] Authenticated client connected: ${socket.id} (${userName})`);

    // Auto-join verified rooms derived strictly from the authenticated user
    if (isAdmin) {
      socket.join("super_admin_support");
      superAdminOnlineCount++;
    }
    if (institutionId) {
      socket.join(`institution_${institutionId}`);
      onlineInstitutions.add(institutionId);
    }
    broadcastOnlineStatus();

    // Compatibility listener: never trust client-supplied role or institutionId
    socket.on("register", () => {
      broadcastOnlineStatus();
    });

    // Join specific ticket room only after verifying ticket ownership
    socket.on("join_ticket", async (data: { ticketId: string }) => {
      if (!data?.ticketId) return;

      try {
        const ticket = await prisma.supportTicket.findUnique({
          where: { id: data.ticketId },
          select: { id: true, institutionId: true },
        });

        if (!ticket) return;
        if (!isAdmin && ticket.institutionId !== institutionId) {
          logger.warn(
            `[Socket.IO] Blocked cross-tenant join_ticket attempt by ${socket.id} for ticket ${data.ticketId}`
          );
          return;
        }

        const room = `ticket_${data.ticketId}`;
        socket.join(room);
        logger.info(`[Socket.IO] Socket ${socket.id} joined room ${room}`);

        // Reset unread count in DB using verified server-side role
        if (isAdmin) {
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
            where: { id: data.ticketId, institutionId: institutionId! },
            data: { unreadInstitution: 0 },
          });
          await prisma.supportMessage.updateMany({
            where: { ticketId: data.ticketId, senderType: "SUPER_ADMIN", isRead: false },
            data: { isRead: true },
          });
        }
      } catch (err) {
        logger.error(`[Socket.IO] Error in join_ticket:`, err);
      }
    });

    // Leave ticket room
    socket.on("leave_ticket", (data: { ticketId: string }) => {
      if (!data?.ticketId) return;
      socket.leave(`ticket_${data.ticketId}`);
    });

    // Typing indicator (only for joined ticket rooms)
    socket.on("typing", (data: { ticketId: string; isTyping: boolean }) => {
      if (!data?.ticketId) return;
      const room = `ticket_${data.ticketId}`;
      if (!socket.rooms.has(room)) return;
      socket.to(room).emit("user_typing", {
        ticketId: data.ticketId,
        senderName: userName,
        isTyping: Boolean(data.isTyping),
      });
    });

    // Disconnect cleanup
    socket.on("disconnect", () => {
      if (isAdmin) {
        superAdminOnlineCount = Math.max(0, superAdminOnlineCount - 1);
      }
      if (institutionId) {
        const activeSockets = io?.sockets.adapter.rooms.get(`institution_${institutionId}`);
        if (!activeSockets || activeSockets.size === 0) {
          onlineInstitutions.delete(institutionId);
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
