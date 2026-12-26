import express from "express";
import { clerkMiddlewareHandler } from "./clerk";
import { env } from "./env";
import {
  apiRateLimit,
  errorHandler,
  notFoundHandler,
  originCheck,
  requestId,
  requestLogger,
  requireAuth,
  securityHeaders,
} from "./lib/middleware";
import { aiRouter } from "./routes/ai";
import { healthRouter } from "./routes/health";
import { meRouter } from "./routes/me";
import { prdProjectsRouter } from "./routes/prd-projects";
import { proposalsRouter } from "./routes/proposals";
import { workspacesRouter } from "./routes/workspaces";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  if (env.isProd) {
    app.set("trust proxy", 1);
  }

  app.use(securityHeaders);
  app.use(requestId);
  app.use(requestLogger);
  app.use(originCheck);

  if (clerkMiddlewareHandler) {
    app.use(clerkMiddlewareHandler);
  }

  const chatJson = express.json({ limit: "16kb" });
  const apiJson = express.json({ limit: "256kb" });
  app.use((req, res, next) => {
    if (!req.path.startsWith("/api/v1/")) {
      next();
      return;
    }
    if (
      req.method === "POST" &&
      (/^\/api\/v1\/workspaces\/[^/]+\/chat\/?$/.test(req.path) ||
        /^\/api\/v1\/prd-projects\/[^/]+\/chat\/?$/.test(req.path))
    ) {
      chatJson(req, res, next);
      return;
    }
    apiJson(req, res, next);
  });

  app.use("/api", healthRouter);

  const apiRouter = express.Router();
  apiRouter.use(requireAuth, apiRateLimit);
  apiRouter.use("/me", meRouter);
  apiRouter.use("/ai", aiRouter);
  apiRouter.use("/workspaces", workspacesRouter);
  apiRouter.use("/prd-projects", prdProjectsRouter);
  apiRouter.use("/proposals", proposalsRouter);
  app.use("/api/v1", apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
