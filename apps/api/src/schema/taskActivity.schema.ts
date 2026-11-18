import z from "zod";

export const taskActivityQuerySchema = z.object({
  cursor: z.string().max(256).regex(/^[A-Za-z0-9_-]+$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type TaskActivityQuery = z.infer<typeof taskActivityQuerySchema>;
