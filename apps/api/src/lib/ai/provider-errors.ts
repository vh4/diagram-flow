import { APICallError } from "ai";

export type ProviderFailureReason =
  | "insufficient_credits"
  | "rate_limited"
  | "model_unavailable"
  | "bad_request"
  | "auth"
  | "upstream"
  | "network"
  | "unknown";

export interface ProviderFailure {
  errorName: string;
  statusCode: number | null;
  reason: ProviderFailureReason;
  retryableWithFallback: boolean;
  detail: string;
  userMessage: string;
}

const RETRYABLE_STATUS_CODES = new Set([400, 402, 404, 408, 409, 425, 429, 500, 502, 503, 504, 529]);
const NETWORK_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ENOTFOUND",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

function cleanDetail(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 320);
}

function unwrapError(error: unknown): unknown {
  let current = error;
  for (let depth = 0; depth < 4; depth += 1) {
    if (!current || typeof current !== "object") break;
    const candidate = current as { lastError?: unknown; cause?: unknown };
    if (candidate.lastError && typeof candidate.lastError === "object") {
      current = candidate.lastError;
      continue;
    }
    break;
  }
  return current;
}

function statusOf(error: unknown): number | null {
  if (APICallError.isInstance(error)) {
    return typeof error.statusCode === "number" ? error.statusCode : null;
  }
  if (error && typeof error === "object") {
    const candidate = error as { statusCode?: unknown; status?: unknown };
    for (const value of [candidate.statusCode, candidate.status]) {
      if (typeof value === "number" && Number.isInteger(value)) return value;
    }
  }
  return null;
}

function bodyOf(error: unknown): string {
  if (APICallError.isInstance(error)) {
    return typeof error.responseBody === "string" ? error.responseBody : "";
  }
  if (error && typeof error === "object") {
    const candidate = error as { responseBody?: unknown; body?: unknown };
    if (typeof candidate.responseBody === "string") return candidate.responseBody;
    if (typeof candidate.body === "string") return candidate.body;
  }
  return "";
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const candidate = error as { message?: unknown };
    if (typeof candidate.message === "string") return candidate.message;
  }
  return "";
}

function errorCodeOf(error: unknown): string {
  let current: unknown = error;
  for (let depth = 0; depth < 4; depth += 1) {
    if (!current || typeof current !== "object") break;
    const candidate = current as { code?: unknown; cause?: unknown };
    if (typeof candidate.code === "string") return candidate.code;
    current = candidate.cause;
  }
  return "";
}

function detailFromBody(body: string, message: string): string {
  if (body) {
    try {
      const parsed = JSON.parse(body) as {
        error?: { message?: unknown; metadata?: { provider_name?: unknown } };
      };
      const parts: string[] = [];
      if (typeof parsed.error?.message === "string" && parsed.error.message.trim()) {
        parts.push(parsed.error.message);
      }
      if (typeof parsed.error?.metadata?.provider_name === "string" && parsed.error.metadata.provider_name) {
        parts.push(`provider: ${parsed.error.metadata.provider_name}`);
      }
      if (parts.length > 0) return cleanDetail(parts.join(" | "));
    } catch {
      const cleaned = cleanDetail(body);
      if (cleaned) return cleaned;
    }
  }
  return cleanDetail(message) || "Unknown provider error";
}

function reasonFor(statusCode: number | null, text: string, code: string): ProviderFailureReason {
  if (statusCode === 402 || /credits|afford|insufficient.{0,20}balance/i.test(text)) {
    return "insufficient_credits";
  }
  if (statusCode === 429 || /rate.?limit|too many requests/i.test(text)) return "rate_limited";
  if (statusCode === 404 || /not found for account|model.{0,20}not found|no endpoints found/i.test(text)) {
    return "model_unavailable";
  }
  if (statusCode === 401 || statusCode === 403) return "auth";
  if (statusCode !== null && statusCode >= 500) return "upstream";
  if (
    NETWORK_ERROR_CODES.has(code) ||
    /fetch failed|socket hang up|network|econnreset|timed out|timeout/i.test(text)
  ) {
    return "network";
  }
  if (statusCode === 400) return "bad_request";
  if (statusCode !== null) return "upstream";
  return "unknown";
}

function userMessageFor(reason: ProviderFailureReason): string {
  switch (reason) {
    case "insufficient_credits":
      return "OpenRouter doesn't have enough credits for this request. Add credits or switch to a free or cheaper model.";
    case "rate_limited":
      return "The selected model is rate-limited right now. Wait a moment or choose another model.";
    case "model_unavailable":
      return "The selected model is unavailable from its provider. Choose another model or try again.";
    case "auth":
      return "The AI provider rejected the request credentials. Check the OpenRouter API key on the server.";
    case "bad_request":
      return "The selected model rejected this request. Try another model.";
    case "upstream":
      return "The AI provider had a temporary problem. Try again or choose another model.";
    case "network":
      return "The AI provider took too long or couldn't be reached. Try again or choose another model.";
    case "unknown":
      return "The assistant couldn't finish that response. Try again.";
  }
}

export function describeProviderFailure(error: unknown): ProviderFailure {
  const root = unwrapError(error);
  const errorName = error instanceof Error ? error.name : "UnknownError";
  const statusCode = statusOf(root);
  const body = bodyOf(root);
  const message = messageOf(root);
  const code = errorCodeOf(root);
  const detail = detailFromBody(body, message);
  const reason = reasonFor(statusCode, `${message} ${body}`, code);
  const retryableWithFallback =
    statusCode !== null
      ? RETRYABLE_STATUS_CODES.has(statusCode)
      : reason === "network" || reason === "upstream";
  return {
    errorName,
    statusCode,
    reason,
    retryableWithFallback,
    detail,
    userMessage: userMessageFor(reason),
  };
}
