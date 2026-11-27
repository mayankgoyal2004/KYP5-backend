import { Router, Request, Response } from "express";
import {
  getAdminTickets,
  getAdminTicketMessages,
  sendAdminMessage,
  updateTicketStatus,
  updateTicketPriority,
} from "../../../controllers/support.controller.js";
import { createUploader } from "../../../lib/upload.js";

const router = Router();
const attachmentUploader = createUploader("attachments");

// Support Ticket Management
router.get("/tickets", getAdminTickets);
router.get("/tickets/:ticketId/messages", getAdminTicketMessages);
router.post("/tickets/:ticketId/messages", sendAdminMessage);
router.patch("/tickets/:ticketId/status", updateTicketStatus);
router.patch("/tickets/:ticketId/priority", updateTicketPriority);

// File attachment upload for Super Admin
router.post("/upload", attachmentUploader.single("file"), (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ success: false, message: "No file uploaded" });
    return;
  }
  const fileUrl = `/uploads/attachments/${req.file.filename}`;
  res.json({
    success: true,
    data: {
      url: fileUrl,
      filename: req.file.filename,
      originalName: req.file.originalname,
      size: req.file.size,
      mimetype: req.file.mimetype,
    },
  });
});

export default router;
