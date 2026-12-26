import { z } from "zod";
import { AppError } from "./errors";

export const uuidSchema = z.uuid();

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidSchema.safeParse(value).success;
}

export function charLength(value: string): number {
  return Array.from(value).length;
}

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body);
  if (!result.success) {
    const issues = result.error.issues.slice(0, 20).map((issue) => ({
      path: issue.path.join("."),
      code: issue.code,
      message: issue.message,
    }));
    throw new AppError("VALIDATION_ERROR", issues[0]?.message ?? "Check the request and try again.", { issues });
  }
  return result.data;
}

export const workspaceTitleSchema = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => charLength(value) >= 1 && charLength(value) <= 80, {
    message: "Title must be between 1 and 80 characters.",
  });

export const chatTextSchema = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => charLength(value) >= 1 && charLength(value) <= 4000, {
    message: "Messages must be between 1 and 4,000 characters.",
  });
