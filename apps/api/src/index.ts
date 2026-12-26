import { app } from "./app";
import { pool } from "./db";
import { env } from "./env";
import { logger } from "./lib/logger";

const server = app.listen(env.apiPort, () => {
  logger.info(
    {
      port: env.apiPort,
      nodeEnv: env.nodeEnv,
      aiProvider: env.aiProvider,
      aiModel: env.aiModel,
      authProvider: "clerk",
      clerkConfigured: env.clerkConfigured,
    },
    "wb api listening",
  );
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down");
  const force = setTimeout(() => process.exit(0), 5000);
  force.unref();
  server.close(() => {
    pool
      .end()
      .catch(() => undefined)
      .finally(() => process.exit(0));
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
