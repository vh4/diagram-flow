import type { Response } from "express";

export type ErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHENTICATED"
  | "ORIGIN_REJECTED"
  | "NOT_FOUND"
  | "EDIT_MODE_REQUIRED"
  | "REVISION_CONFLICT"
  | "CHAT_IN_PROGRESS"
  | "PROPOSAL_STALE"
  | "PROPOSAL_NOT_PENDING"
  | "PROPOSAL_INVALID"
  | "DUPLICATE_MESSAGE"
  | "PAYLOAD_TOO_LARGE"
  | "VALIDATION_ERROR"
  | "RATE_LIMITED"
  | "AI_PROVIDER_ERROR"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR";

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHENTICATED: 401,
  ORIGIN_REJECTED: 403,
  NOT_FOUND: 404,
  EDIT_MODE_REQUIRED: 409,
  REVISION_CONFLICT: 409,
  CHAT_IN_PROGRESS: 409,
  PROPOSAL_STALE: 409,
  PROPOSAL_NOT_PENDING: 409,
  PROPOSAL_INVALID: 409,
  DUPLICATE_MESSAGE: 409,
  PAYLOAD_TOO_LARGE: 413,
  VALIDATION_ERROR: 422,
  RATE_LIMITED: 429,
  AI_PROVIDER_ERROR: 502,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.details = details;
  }
}

export function errorEnvelope(
  code: ErrorCode,
  message: string,
  requestId: string,
  details?: Record<string, unknown>,
) {
  return {
    error: {
      code,
      message,
      ...(details ? { details } : {}),
      requestId,
    },
  };
}

export function sendErrorEnvelope(
  res: Response,
  status: number,
  code: ErrorCode,
  message: string,
  requestId: string,
  details?: Record<string, unknown>,
): void {
  res.status(status).json(errorEnvelope(code, message, requestId, details));
}

export function isDbUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; message?: unknown; cause?: unknown };
  const codes = new Set(["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET", "57P01", "57P02", "57P03", "08000", "08001", "08003", "08004", "08006"]);
  if (typeof candidate.code === "string" && codes.has(candidate.code)) return true;
  if (candidate.cause && typeof candidate.cause === "object") {
    const causeCode = (candidate.cause as { code?: unknown }).code;
    if (typeof causeCode === "string" && codes.has(causeCode)) return true;
  }
  return false;
}
