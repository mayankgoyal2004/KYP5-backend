import { Request, Response, NextFunction } from "express";
import { prisma } from "../../../lib/prisma.js";

export const updateAssessmentOptionScore = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params;
    const { optionId, groupId, subGroupId, score } = req.body;

    const existing = await prisma.assessmentOptionScore.findUnique({
      where: { id: id as string },
    });

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "Assessment option score not found",
      });
    }

    // If optionId is being changed, verify the new option exists
    if (optionId && optionId !== existing.optionId) {
      const newOption = await prisma.option.findUnique({
        where: { id: optionId },
      });

      if (!newOption) {
        return res.status(400).json({
          success: false,
          message: "Option not found",
        });
      }
    }

    // If groupId is being changed, verify the new group exists
    if (groupId && groupId !== existing.groupId) {
      const newGroup = await prisma.assessmentGroup.findUnique({
        where: { id: groupId },
      });

      if (!newGroup || !newGroup.isActive || newGroup.isDeleted) {
        return res.status(400).json({
          success: false,
          message: "Assessment group is inactive or deleted",
        });
      }
    }

    // Determine resulting groupId and subGroupId and validate consistency
    const targetGroupId = groupId || existing.groupId;
    const resolvedSubGroupId =
      subGroupId !== undefined ? (subGroupId || null) : existing.subGroupId;

    if (resolvedSubGroupId) {
      const targetSubGroup = await prisma.assessmentSubGroup.findUnique({
        where: { id: resolvedSubGroupId },
      });

      if (!targetSubGroup || !targetSubGroup.isActive || targetSubGroup.isDeleted) {
        return res.status(400).json({
          success: false,
          message: "Assessment sub-group is inactive or deleted",
        });
      }

      if (targetSubGroup.groupId !== targetGroupId) {
        return res.status(400).json({
          success: false,
          message: "Sub-group does not belong to the specified group",
        });
      }
    }

    const updated = await prisma.assessmentOptionScore.update({
      where: { id: id as string },
      data: {
        ...(optionId && { optionId }),
        ...(groupId && { groupId }),
        subGroupId: resolvedSubGroupId,
        score: score !== undefined ? Number(score) : existing.score,
      },
    });

    res.json({
      success: true,
      data: updated,
      message: "Assessment option score updated successfully",
    });
  } catch (error) {
    next(error);
  }
};