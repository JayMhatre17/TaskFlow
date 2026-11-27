import { z } from "zod";

export const initialSetupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(100, "Name cannot exceed 100 characters"),
  email: z.email("Enter a valid email address").max(254).trim().toLowerCase(),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128),
});

export type InitialSetupFormValues = z.infer<typeof initialSetupSchema>;
