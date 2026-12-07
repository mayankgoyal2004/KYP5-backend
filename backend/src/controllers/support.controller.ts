import { Request, Response } from "express";
import prisma from "../lib/prisma.js";
import { emitTicketMessage, emitTicketStatusChanged } from "../lib/socket.js";
import logger from "../utils/logger.js";
import { TenantRequest } from "../middleware/tenantContext.js";

// ─────────────────────────────────────────────────────────────
// SUPER ADMIN ENDPOINTS
// ─────────────────────────────────────────────────────────────

/**
 * Get all support tickets with status filtering, search, and summary counts
 */
export const getAdminTickets = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, search, priority } = req.query as {
      status?: string;
      search?: string;
      priority?: string;
    };

    const where: any = {};

    if (status && status !== "ALL") {
      where.status = status.toUpperCase();
    }

    if (priority && priority !== "ALL") {
      where.priority = priority.toUpperCase();
    }

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { subject: { contains: q, mode: "insensitive" } },
        { lastMessageText: { contains: q, mode: "insensitive" } },
        {
          institution: {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { referralCode: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
            ],
          },
        },
      ];
    }

    // Parallel fetch for tickets and status counts
    const [tickets, openCount, inProgressCount, resolvedCount, totalCount] = await Promise.all([
      prisma.supportTicket.findMany({
        where,
        include: {
          institution: {
            select: {
              id: true,
              name: true,
              referralCode: true,
              email: true,
              phone1: true,
              logoUrl: true,
              isActive: true,
              subscription: {
                select: {
                  status: true,
                  seatLimit: true,
                  usedSeats: true,
                  currentPeriodEnd: true,
                  plan: {
                    select: {
                      name: true,
                      code: true,
                    },
                  },
                },
              },
              _count: {
                select: {
                  users: true,
                  tests: true,
                },
              },
            },
          },
          assignedAdmin: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: {
          lastMessageAt: "desc",
        },
      }),
      prisma.supportTicket.count({ where: { status: "OPEN" } }),
      prisma.supportTicket.count({ where: { status: "IN_PROGRESS" } }),
      prisma.supportTicket.count({ where: { status: "RESOLVED" } }),
      prisma.supportTicket.count(),
    ]);

    res.json({
      success: true,
      data: {
        tickets,
        counts: {
          openCount,
          inProgressCount,
          resolvedCount,
          totalCount,
        },
      },
    });
  } catch (error: any) {
    logger.error("Error in getAdminTickets:", error);
    res.status(500).json({ success: false, message: error.message || "Failed to load support tickets" });
  }
};

/**
 * Get ticket details and conversation message history (Marks super admin unread as 0)
 */
export const getAdminTicketMessages = async (req: Request, res: Response): Promise<void> => {
  try {
    const ticketId = String(req.params.ticketId);

    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        institution: {
          include: {
            subscription: true,
            _count: {
              select: { users: true, tests: true },
            },
          },
        },
        assignedAdmin: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    if (!ticket) {
      res.status(404).json({ success: false, message: "Support ticket not found" });
      return;
    }

    // Reset super admin unread counter
    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: { unreadSuperAdmin: 0 },
    });

    await prisma.supportMessage.updateMany({
      where: { ticketId, senderType: "INSTITUTE_ADMIN", isRead: false },
      data: { isRead: true },
    });

    const messages = await prisma.supportMessage.findMany({
      where: { ticketId },
      orderBy: { createdAt: "asc" },
    });

    res.json({
      success: true,
      data: {
        ticket: { ...ticket, unreadSuperAdmin: 0 },
        messages,
      },
    });
  } catch (error: any) {
    logger.error("Error in getAdminTicketMessages:", error);
    res.status(500).json({ success: false, message: error.message || "Failed to load ticket messages" });
  }
};

/**
 * Super Admin sends a message to an institution ticket
 */
export const sendAdminMessage = async (req: Request, res: Response): Promise<void> => {
  try {
    const ticketId = String(req.params.ticketId);
    const { message, attachmentUrl, attachmentName } = req.body;
    const adminUser = (req as any).user;

    if (!message && !attachmentUrl) {
      res.status(400).json({ success: false, message: "Message content or attachment is required" });
      return;
    }

    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: { institution: true },
    });

    if (!ticket) {
      res.status(404).json({ success: false, message: "Support ticket not found" });
      return;
    }

    const newMessage = await prisma.supportMessage.create({
      data: {
        ticketId,
        senderType: "SUPER_ADMIN",
        senderId: adminUser?.id || null,
        senderName: adminUser?.name || "Platform Super Admin",
        message: message ? message.trim() : "Attached file",
        attachmentUrl: attachmentUrl || null,
        attachmentName: attachmentName || null,
        isRead: false,
      },
    });

    const updatedTicket = await prisma.supportTicket.update({
      where: { id: ticketId },
      data: {
        lastMessageAt: new Date(),
        lastMessageText: message ? message.trim() : "Attached file",
        unreadInstitution: { increment: 1 },
        // If resolved, move to in-progress
        status: ticket.status === "RESOLVED" ? "IN_PROGRESS" : ticket.status,
      },
      include: {
        institution: {
          select: { id: true, name: true, referralCode: true, logoUrl: true, email: true },
        },
      },
    });

    // Real-time broadcast
    emitTicketMessage(ticketId, ticket.institutionId, newMessage, updatedTicket);

    res.json({
      success: true,
      data: {
        message: newMessage,
        ticket: updatedTicket,
      },
    });
  } catch (error: any) {
    logger.error("Error in sendAdminMessage:", error);
    res.status(500).json({ success: false, message: error.message || "Failed to send message" });
  }
};

/**
 * Update ticket status (OPEN | IN_PROGRESS | RESOLVED)
 */
export const updateTicketStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const ticketId = String(req.params.ticketId);
    const { status } = req.body;

    if (!["OPEN", "IN_PROGRESS", "RESOLVED"].includes(status)) {
      res.status(400).json({ success: false, message: "Invalid status value" });
      return;
    }

    const updatedTicket = await prisma.supportTicket.update({
      where: { id: ticketId },
      data: { status },
      include: {
        institution: {
          select: { id: true, name: true, referralCode: true, logoUrl: true, email: true },
        },
      },
    });

    // Create system message notification
    const systemMsg = await prisma.supportMessage.create({
      data: {
        ticketId,
        senderType: "SYSTEM",
        senderName: "System",
        message: `Ticket status updated to ${status} by Platform Super Admin.`,
        isRead: true,
      },
    });

    emitTicketStatusChanged(ticketId, updatedTicket.institutionId, updatedTicket);
    emitTicketMessage(ticketId, updatedTicket.institutionId, systemMsg, updatedTicket);

    res.json({
      success: true,
      data: updatedTicket,
    });
  } catch (error: any) {
    logger.error("Error in updateTicketStatus:", error);
    res.status(500).json({ success: false, message: error.message || "Failed to update ticket status" });
  }
};

/**
 * Update ticket priority (LOW | MEDIUM | HIGH | URGENT)
 */
export const updateTicketPriority = async (req: Request, res: Response): Promise<void> => {
  try {
    const ticketId = String(req.params.ticketId);
    const { priority } = req.body;

    if (!["LOW", "MEDIUM", "HIGH", "URGENT"].includes(priority)) {
      res.status(400).json({ success: false, message: "Invalid priority value" });
      return;
    }

    const updatedTicket = await prisma.supportTicket.update({
      where: { id: ticketId },
      data: { priority },
      include: {
        institution: {
          select: { id: true, name: true, referralCode: true, logoUrl: true, email: true },
        },
      },
    });

    emitTicketStatusChanged(ticketId, updatedTicket.institutionId, updatedTicket);

    res.json({
      success: true,
      data: updatedTicket,
    });
  } catch (error: any) {
    logger.error("Error in updateTicketPriority:", error);
    res.status(500).json({ success: false, message: error.message || "Failed to update ticket priority" });
  }
};

// ─────────────────────────────────────────────────────────────
// INSTITUTION PORTAL ENDPOINTS
// ─────────────────────────────────────────────────────────────

/**
 * Get or auto-initialize active support ticket for the logged-in institution
 */
export const getInstitutionTicket = async (req: TenantRequest, res: Response): Promise<void> => {
  try {
    const institutionId = req.tenant?.institutionId;
    if (!institutionId) {
      res.status(400).json({ success: false, message: "Institution context missing" });
      return;
    }

    // Find latest active ticket (or create one)
    let ticket = await prisma.supportTicket.findFirst({
      where: {
        institutionId,
      },
      orderBy: { createdAt: "desc" },
      include: {
        institution: {
          select: { id: true, name: true, referralCode: true, logoUrl: true },
        },
      },
    });

    // Auto-create initial ticket if none exists
    if (!ticket) {
      ticket = await prisma.supportTicket.create({
        data: {
          institutionId,
          subject: "Priority Live Support",
          status: "OPEN",
          priority: "MEDIUM",
          lastMessageAt: new Date(),
          lastMessageText: "Conversation initiated",
        },
        include: {
          institution: {
            select: { id: true, name: true, referralCode: true, logoUrl: true },
          },
        },
      });

      // Insert initial welcome system message
      await prisma.supportMessage.create({
        data: {
          ticketId: ticket.id,
          senderType: "SYSTEM",
          senderName: "Priority Desk Bot",
          message: `Welcome to Priority Live Support! Our technical and operations team is here to assist ${ticket.institution.name}. Please describe your query, request, or issue.`,
          isRead: true,
        },
      });
    }

    // Reset unread count for institution
    await prisma.supportTicket.update({
      where: { id: ticket.id },
      data: { unreadInstitution: 0 },
    });

    await prisma.supportMessage.updateMany({
      where: { ticketId: ticket.id, senderType: "SUPER_ADMIN", isRead: false },
      data: { isRead: true },
    });

    const messages = await prisma.supportMessage.findMany({
      where: { ticketId: ticket.id },
      orderBy: { createdAt: "asc" },
    });

    res.json({
      success: true,
      data: {
        ticket: { ...ticket, unreadInstitution: 0 },
        messages,
      },
    });
  } catch (error: any) {
    logger.error("Error in getInstitutionTicket:", error);
    res.status(500).json({ success: false, message: error.message || "Failed to load institution support desk" });
  }
};

/**
 * Institution Admin sends a message to Super Admin
 */
export const sendInstitutionMessage = async (req: TenantRequest, res: Response): Promise<void> => {
  try {
    const institutionId = req.tenant?.institutionId;
    const { ticketId, message, attachmentUrl, attachmentName } = req.body;
    const user = req.user;

    if (!institutionId) {
      res.status(400).json({ success: false, message: "Institution context missing" });
      return;
    }

    if (!message && !attachmentUrl) {
      res.status(400).json({ success: false, message: "Message content or attachment is required" });
      return;
    }

    let activeTicketId = ticketId;
    if (activeTicketId) {
      const ownedTicket = await prisma.supportTicket.findFirst({
        where: { id: activeTicketId, institutionId },
        select: { id: true },
      });
      if (!ownedTicket) {
        res.status(404).json({ success: false, message: "Support ticket not found for this institution" });
        return;
      }
    } else {
      const activeTicket = await prisma.supportTicket.findFirst({
        where: { institutionId },
        orderBy: { createdAt: "desc" },
      });
      activeTicketId = activeTicket?.id;
    }

    if (!activeTicketId) {
      res.status(404).json({ success: false, message: "No active support ticket found" });
      return;
    }

    const newMessage = await prisma.supportMessage.create({
      data: {
        ticketId: activeTicketId,
        senderType: "INSTITUTE_ADMIN",
        senderId: user?.id || null,
        senderName: user?.name || "Institute Admin",
        message: message ? message.trim() : "Attached file",
        attachmentUrl: attachmentUrl || null,
        attachmentName: attachmentName || null,
        isRead: false,
      },
    });

    const updatedTicket = await prisma.supportTicket.update({
      where: { id: activeTicketId },
      data: {
        lastMessageAt: new Date(),
        lastMessageText: message ? message.trim() : "Attached file",
        unreadSuperAdmin: { increment: 1 },
        // If resolved, reopening automatically
        status: "OPEN",
      },
      include: {
        institution: {
          select: { id: true, name: true, referralCode: true, logoUrl: true, email: true },
        },
      },
    });

    // Real-time broadcast
    emitTicketMessage(activeTicketId, institutionId, newMessage, updatedTicket);

    res.json({
      success: true,
      data: {
        message: newMessage,
        ticket: updatedTicket,
      },
    });
  } catch (error: any) {
    logger.error("Error in sendInstitutionMessage:", error);
    res.status(500).json({ success: false, message: error.message || "Failed to send message" });
  }
};

/**
 * Mark issue resolved by institution
 */
export const resolveInstitutionTicket = async (req: TenantRequest, res: Response): Promise<void> => {
  try {
    const institutionId = req.tenant?.institutionId;
    const { ticketId } = req.body;

    if (!institutionId || !ticketId) {
      res.status(400).json({ success: false, message: "Missing ticket or institution context" });
      return;
    }

    const updatedTicket = await prisma.supportTicket.update({
      where: { id: ticketId, institutionId },
      data: { status: "RESOLVED" },
      include: {
        institution: {
          select: { id: true, name: true, referralCode: true, logoUrl: true, email: true },
        },
      },
    });

    // System notification message
    const systemMsg = await prisma.supportMessage.create({
      data: {
        ticketId,
        senderType: "SYSTEM",
        senderName: "System",
        message: "Ticket marked as RESOLVED by the Institution Administrator.",
        isRead: true,
      },
    });

    emitTicketStatusChanged(ticketId, institutionId, updatedTicket);
    emitTicketMessage(ticketId, institutionId, systemMsg, updatedTicket);

    res.json({
      success: true,
      data: updatedTicket,
    });
  } catch (error: any) {
    logger.error("Error in resolveInstitutionTicket:", error);
    res.status(500).json({ success: false, message: error.message || "Failed to resolve ticket" });
  }
};
