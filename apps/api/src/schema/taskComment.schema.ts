import { z } from "zod";
import { taskCommentRichTextDocumentSchema } from "./rich-text.schema.js";

const taskCommentContentSchema = z
  .object({
    content: z
      .string()
      .trim()
      .min(1, "Comment cannot be empty")
      .max(2_000, "Comment cannot exceed 2000 characters")
      .optional(),
    contentContent: taskCommentRichTextDocumentSchema.optional(),
  })
  .strict()
  .superRefine((data, context) => {
    if ((data.content === undefined) === (data.contentContent === undefined)) {
      context.addIssue({
        code: "custom",
        path: ["contentContent"],
        message: "Provide exactly one of content or contentContent",
      });
    }
  });

export const createTaskCommentSchema = taskCommentContentSchema;
export const updateTaskCommentSchema = taskCommentContentSchema;

export type CreateTaskCommentInput = z.infer<typeof createTaskCommentSchema>;
export type UpdateTaskCommentInput = z.infer<typeof updateTaskCommentSchema>;
