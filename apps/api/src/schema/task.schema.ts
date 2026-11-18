import z from "zod";
import {
  extractRichTextPlainText,
  normalizeRichTextDocument,
  taskRichTextDocumentSchema,
} from "./rich-text.schema.js";

const taskDescriptionFields = {
  description: z
    .string()
    .trim()
    .max(2000, "Description cannot exceed 2000 characters")
    .optional(),
  descriptionContent: taskRichTextDocumentSchema.nullable().optional(),
};

const validateDescriptionInput = (
  data: { description?: string; descriptionContent?: unknown },
  context: z.RefinementCtx,
) => {
  if (data.description !== undefined && data.descriptionContent !== undefined) {
    context.addIssue({
      code: "custom",
      path: ["descriptionContent"],
      message: "Send either description or descriptionContent, not both",
    });
  }
};

const taskDescriptionOutput = <T extends { description?: string; descriptionContent?: unknown }>(data: T) => {
  if (data.descriptionContent !== undefined) {
    const descriptionContent = normalizeRichTextDocument(data.descriptionContent, "task");
    const projection = descriptionContent
      ? extractRichTextPlainText(descriptionContent)
      : "";

    return {
      ...data,
      description: projection.trim() ? projection : null,
      descriptionContent,
    };
  }

  if (data.description !== undefined) {
    return {
      ...data,
      description: data.description || null,
      descriptionContent: null,
    };
  }

  return data;
};

export const createTaskSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Task title is required")
    .max(200, "Task title cannot exceed 200 characters"),

  ...taskDescriptionFields,

  status: z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "COMPLETED"], {
    message: "Invalid task status",
  }),

  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"], {
    message: "Invalid task priority",
  }),

  dueDate: z.iso.date("Due date must be a valid date").optional(),

  projectId: z.number().int().positive("Project ID must be a positive integer"),
}).superRefine(validateDescriptionInput).transform(taskDescriptionOutput);

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export const updateTaskSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Task title is required")
      .max(200, "Task title cannot exceed 200 characters")
      .optional(),

    ...taskDescriptionFields,

    status: z
      .enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "COMPLETED"], {
        message: "Invalid task status",
      })
      .optional(),

    priority: z
      .enum(["LOW", "MEDIUM", "HIGH", "URGENT"], {
        message: "Invalid task priority",
      })
      .optional(),

    dueDate: z.iso.date("Due date must be a valid date").optional(),

    projectId: z
      .number()
      .int()
      .positive("Project ID must be a positive integer")
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  })
  .superRefine(validateDescriptionInput)
  .transform(taskDescriptionOutput);

export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const taskQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),

  limit: z.coerce.number().int().min(1).max(100).default(10),

  search: z.string().trim().optional(),

  status: z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "COMPLETED"]).optional(),

  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),

  projectId: z.coerce.number().int().positive().optional(),

  dashboardFilter: z
    .enum(["myTasks", "overdue", "dueToday", "completedThisMonth"])
    .optional(),

  sortBy: z
    .enum(["title", "status", "priority", "dueDate", "createdAt", "updatedAt"])
    .default("createdAt"),

  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export type TaskQueryInput = z.infer<typeof taskQuerySchema>;

export const assignTaskSchema = z.object({
  assigneeId: z
    .number()
    .int()
    .positive("Assignee ID must be a positive integer")
    .nullable(),
  reason: z
    .string()
    .trim()
    .max(500, "Reason cannot exceed 500 characters")
    .optional(),
});

export type AssignTaskInput = z.infer<typeof assignTaskSchema>;
