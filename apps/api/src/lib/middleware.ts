import { randomUUID } from "node:crypto";
import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import { getAuth } from "@clerk/express";
import { clerkClient } from "../clerk";
import { env } from "../env";
import { resolveAuthUser } from "../services/users";
import { AppError, errorEnvelope, isDbUnavailable, sendErrorEnvelope } from "./errors";
import { logger } from "./logger";
import { SlidingWindowLimiter } from "./rate-limit";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export const securityHeaders: RequestHandler = (req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  if (env.isProd) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (req.path.startsWith("/api/")) {
    res.setHeader("Cache-Control", "no-store");
  }
  next();
};

export const requestId: RequestHandler = (req, res, next) => {
  const id = `req_${randomUUID()}`;
  req.requestId = id;
  res.locals.requestId = id;
  res.setHeader("X-Request-Id", id);
  next();
};

export const requestLogger: RequestHandler = (req, res, next) => {
  const startedAt = process.hrtime.bigint();
  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    logger.info(
      {
        requestId: req.requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Math.round(durationMs),
        userId: req.authUser?.id,
      },
      "request completed",
    );
  });
  next();
};

export const originCheck: RequestHandler = (req, _res, next) => {
  if (!req.path.startsWith("/api/v1") || !MUTATING_METHODS.has(req.method)) {
    next();
    return;
  }
  const origin = req.get("origin");
  if (!origin || origin !== env.appOrigin) {
    next(new AppError("ORIGIN_REJECTED", "This request did not come from the app origin."));
    return;
  }
  next();
};

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    if (!clerkClient) {
      next(new AppError("SERVICE_UNAVAILABLE", "Authentication is not configured."));
      return;
    }
    const auth = getAuth(req);
    if (!auth.isAuthenticated || !auth.userId) {
      next(new AppError("UNAUTHENTICATED", "Sign in to continue."));
      return;
    }
    req.authUser = await resolveAuthUser(auth.userId);
    next();
  } catch (error) {
    next(error);
  }
}

export const apiBurstLimiter = new SlidingWindowLimiter(env.apiBurstPerMinute, 60_000);

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const apiRateLimit: RequestHandler = (req, res, next) => {
  const userId = req.authUser?.id;
  if (!userId || READ_METHODS.has(req.method)) {
    next();
    return;
  }
  const result = apiBurstLimiter.consume(userId);
  if (!result.allowed) {
    res.setHeader("Retry-After", String(result.retryAfterSeconds));
    next(
      new AppError("RATE_LIMITED", `Too many requests. Try again in ${result.retryAfterSeconds} seconds.`, {
        retryAfterSeconds: result.retryAfterSeconds,
        scope: "api",
      }),
    );
    return;
  }
  next();
};

function isBodyParserError(error: unknown): error is { type: string; status?: number; statusCode?: number } {
  return Boolean(error && typeof error === "object" && typeof (error as { type?: unknown }).type === "string");
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError("NOT_FOUND", "Not found."));
  void req;
};

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const requestIdValue = req.requestId ?? `req_${randomUUID()}`;
  if (res.headersSent) {
    if (!res.writableEnded) {
      try {
        res.end();
      } catch {
        // Connection is already gone.
      }
    }
    return;
  }

  if (error instanceof AppError) {
    if (error.status >= 500 || error.code === "RATE_LIMITED") {
      logger.warn(
        { requestId: requestIdValue, code: error.code, status: error.status },
        "request failed",
      );
    }
    sendErrorEnvelope(res, error.status, error.code, error.message, requestIdValue, error.details);
    return;
  }

  if (isBodyParserError(error)) {
    if (error.type === "entity.too.large" || error.type === "request.size.invalid") {
      sendErrorEnvelope(res, 413, "PAYLOAD_TOO_LARGE", "Request body is too large.", requestIdValue);
      return;
    }
    if (
      error.type === "entity.parse.failed" ||
      error.type === "encoding.unsupported" ||
      error.type === "charset.unsupported" ||
      error.type === "request.aborted"
    ) {
      sendErrorEnvelope(res, 400, "BAD_REQUEST", "Request body is not valid JSON.", requestIdValue);
      return;
    }
  }

  const candidate = error as { status?: unknown; statusCode?: unknown } | null;
  const numericStatus = typeof candidate?.status === "number" ? candidate.status : candidate?.statusCode;
  if (numericStatus === 413) {
    sendErrorEnvelope(res, 413, "PAYLOAD_TOO_LARGE", "Request body is too large.", requestIdValue);
    return;
  }
  if (numericStatus === 400 && error instanceof SyntaxError) {
    sendErrorEnvelope(res, 400, "BAD_REQUEST", "Request body is not valid JSON.", requestIdValue);
    return;
  }

  if (isDbUnavailable(error)) {
    logger.error(
      { requestId: requestIdValue, errorName: (error as Error).name, errorCode: (error as { code?: string }).code },
      "database unavailable",
    );
    sendErrorEnvelope(
      res,
      503,
      "SERVICE_UNAVAILABLE",
      "The service is temporarily unavailable. Try again shortly.",
      requestIdValue,
    );
    return;
  }

  const err = error instanceof Error ? error : new Error("Unknown error");
  logger.error(
    {
      requestId: requestIdValue,
      errorName: err.name,
      errorMessage: err.message,
      ...(env.isProd ? {} : { stack: err.stack }),
    },
    "unhandled request error",
  );
  sendErrorEnvelope(
    res,
    500,
    "INTERNAL_ERROR",
    "Something went wrong on our side. Try again.",
    requestIdValue,
  );
};

export { errorEnvelope };
