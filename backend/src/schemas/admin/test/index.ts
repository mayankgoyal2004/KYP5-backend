import { z } from "zod";

export const createTestSchema = z.object({
  title: z.string().min(1, "Title is required").max(255),
  duration: z.coerce.number().min(1),
  instructions: z.string().optional(),
  termsConditions: z.string().optional(),
  image: z.string().min(1, "Banner image is required"),

  isActive: z.coerce.boolean().optional().default(true),
  startDate: z.string().datetime().optional().nullable(),
  endDate: z.string().datetime().optional().nullable(),
  allowedAttempts: z.coerce.number().min(1).max(50).default(1),
  shuffleQuestions: z.coerce.boolean().optional().default(true),
  questionsToDisplay: z.coerce.number().min(1).optional().nullable(),
  minAnswersRequired: z.coerce.number().min(1).default(1),
  languageIds: z.array(z.string().min(1)).optional().default([]),
  groupIds: z.array(z.string().min(1)).optional().default([]),
  
  // Assessment fields - using Prisma enums directly (Problem 7)
  reportTemplateId: z.string().optional().nullable(),
  resultFormat: z.string().optional().default("PIE"),
  price: z.coerce.number().min(0).optional().default(0),
  isFree: z.coerce.boolean().optional().default(true),
});

export const updateTestSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  duration: z.coerce.number().min(1).optional(),

  instructions: z.string().optional(),
  termsConditions: z.string().optional(),
  isActive: z.coerce.boolean().optional(),
  startDate: z.string().datetime().optional().nullable(),
  endDate: z.string().datetime().optional().nullable(),
  allowedAttempts: z.coerce.number().min(1).max(50).optional(),
  image: z.string().optional().nullable(),

  shuffleQuestions: z.coerce.boolean().optional().default(true),
  questionsToDisplay: z.coerce.number().min(1).optional().nullable(),
  minAnswersRequired: z.coerce.number().min(1).optional(),
  languageIds: z.array(z.string().min(1)).optional(),
  groupIds: z.array(z.string().min(1)).optional(),
  
  // Assessment fields - using Prisma enums directly (Problem 7)
  reportTemplateId: z.string().optional().nullable(),
  resultFormat: z.string().optional(),
  price: z.coerce.number().min(0).optional(),
  isFree: z.coerce.boolean().optional(),
});