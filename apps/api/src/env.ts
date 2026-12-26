import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootEnv = path.resolve(here, "../../../.env");
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
  // The OpenAI SDK's default export reads these at import time and rejects empty strings.
  for (const key of ["OPENAI_BASE_URL", "OPENAI_API_KEY", "OPENROUTER_BASE_URL", "OPENROUTER_API_KEY"]) {
    if (process.env[key]?.trim() === "") delete process.env[key];
  }
}

const rawSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  APP_ORIGIN: z.string().min(1, "APP_ORIGIN is required"),
  CLERK_PUBLISHABLE_KEY: z.string().optional().default(""),
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z.string().optional().default(""),
  CLERK_SECRET_KEY: z.string().optional().default(""),
  OPENAI_API_KEY: z.string().optional().default(""),
  OPENAI_MODEL: z.string().min(1).default("gpt-5.2"),
  OPENAI_BASE_URL: z.string().optional().default(""),
  OPENROUTER_API_KEY: z.string().optional().default(""),
  OPENROUTER_MODEL: z.string().min(1).default("openrouter/auto"),
  OPENROUTER_BASE_URL: z.string().optional().default("https://openrouter.ai/api/v1"),
  AI_PROVIDER: z.enum(["openrouter", "openai", "mock"]).default("openrouter"),
  AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(32000),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(360000),
  AI_LOCK_STALE_MS: z.coerce.number().int().positive().default(480000),
  AI_DAILY_CHAT_LIMIT: z.coerce.number().int().positive().default(50),
  CHAT_BURST_PER_MINUTE: z.coerce.number().int().positive().default(6),
  API_BURST_PER_MINUTE: z.coerce.number().int().positive().default(180),
  WORKSPACE_DAILY_LIMIT: z.coerce.number().int().positive().default(20),
  PRD_AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(1024).max(32000).default(16000),
  PRD_AI_TIMEOUT_MS: z.coerce.number().int().min(10000).max(600000).default(360000),
  PRD_AI_LOCK_STALE_MS: z.coerce.number().int().min(60000).max(1200000).default(480000),
  PRD_AI_DAILY_CHAT_LIMIT: z.coerce.number().int().min(1).max(1000).default(20),
  PRD_CHAT_BURST_PER_MINUTE: z.coerce.number().int().min(1).max(60).default(3),
  PRD_DAILY_PROJECT_LIMIT: z.coerce.number().int().min(1).max(1000).default(20),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

const parsed = rawSchema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => `- ${issue.path.join(".") || "env"}: ${issue.message}`).join("\n");
  console.error(`Invalid API configuration:\n${issues}`);
  process.exit(1);
}
const raw = parsed.data;

function normalizeOrigin(value: string, name: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    console.error(`Invalid API configuration: ${name} must be a valid URL.`);
    process.exit(1);
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    console.error(`Invalid API configuration: ${name} must be an origin without a path or trailing slash.`);
    process.exit(1);
  }
  return url.origin;
}

const appOrigin = normalizeOrigin(raw.APP_ORIGIN, "APP_ORIGIN");
const isProd = raw.NODE_ENV === "production";
const clerkPublishableKey = (raw.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || raw.CLERK_PUBLISHABLE_KEY).trim();
const clerkSecretKey = raw.CLERK_SECRET_KEY.trim();
const hasClerkPublishableKey = Boolean(clerkPublishableKey);
const hasClerkSecretKey = Boolean(clerkSecretKey);
const clerkConfigured = hasClerkPublishableKey && hasClerkSecretKey;

if (hasClerkPublishableKey !== hasClerkSecretKey) {
  console.error(
    "Invalid API configuration: NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY must be configured together.",
  );
  process.exit(1);
}
if (clerkConfigured && !clerkPublishableKey.startsWith("pk_")) {
  console.error("Invalid API configuration: NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY is not a Clerk publishable key.");
  process.exit(1);
}
if (clerkConfigured && !clerkSecretKey.startsWith("sk_")) {
  console.error("Invalid API configuration: CLERK_SECRET_KEY is not a Clerk secret key.");
  process.exit(1);
}
if (raw.AI_TIMEOUT_MS >= raw.AI_LOCK_STALE_MS) {
  console.error("Invalid API configuration: AI_LOCK_STALE_MS must be greater than AI_TIMEOUT_MS.");
  process.exit(1);
}
if (raw.PRD_AI_LOCK_STALE_MS <= raw.PRD_AI_TIMEOUT_MS) {
  console.error("Invalid API configuration: PRD_AI_LOCK_STALE_MS must be greater than PRD_AI_TIMEOUT_MS.");
  process.exit(1);
}

if (isProd) {
  if (appOrigin.startsWith("http://")) {
    console.error("Invalid API configuration: production requires HTTPS origins.");
    process.exit(1);
  }
  if (!clerkConfigured) {
    console.error(
      "Invalid API configuration: NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY are required in production.",
    );
    process.exit(1);
  }
  if (raw.AI_PROVIDER === "mock") {
    console.error("Invalid API configuration: AI_PROVIDER=mock is not allowed in production.");
    process.exit(1);
  }
} else if (!clerkConfigured) {
  console.warn(
    "[config] Clerk is not configured; authenticated API routes will return 503 until NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY are set.",
  );
}
let aiProvider: "openrouter" | "openai" | "mock" = raw.AI_PROVIDER;
if (raw.AI_PROVIDER === "openrouter" && !raw.OPENROUTER_API_KEY) {
  if (isProd) {
    console.error("Invalid API configuration: OPENROUTER_API_KEY is required when AI_PROVIDER=openrouter.");
    process.exit(1);
  }
  aiProvider = "mock";
  console.warn(
    "[config] OPENROUTER_API_KEY is not set; using the local mock assistant (non-production fallback). Add OPENROUTER_API_KEY to enable OpenRouter models.",
  );
}
if (raw.AI_PROVIDER === "openai" && !raw.OPENAI_API_KEY) {
  if (isProd) {
    console.error("Invalid API configuration: OPENAI_API_KEY is required when AI_PROVIDER=openai.");
    process.exit(1);
  }
  aiProvider = "mock";
  console.warn(
    "[config] OPENAI_API_KEY is not set; using the local mock assistant (non-production fallback). Add OPENAI_API_KEY to enable OpenAI models.",
  );
}
const openrouterBaseUrl = (raw.OPENROUTER_BASE_URL.trim() || "https://openrouter.ai/api/v1").replace(/\/+$/, "");
try {
  const parsedOpenRouterUrl = new URL(openrouterBaseUrl);
  if (parsedOpenRouterUrl.protocol !== "https:" && parsedOpenRouterUrl.protocol !== "http:") {
    throw new Error("protocol");
  }
} catch {
  console.error("Invalid API configuration: OPENROUTER_BASE_URL must be a valid HTTP(S) URL.");
  process.exit(1);
}
const aiModel =
  aiProvider === "mock"
    ? "mock"
    : aiProvider === "openrouter"
      ? raw.OPENROUTER_MODEL.trim()
      : raw.OPENAI_MODEL.trim();

export const env = {
  nodeEnv: raw.NODE_ENV,
  isProd,
  apiPort: raw.API_PORT,
  databaseUrl: raw.DATABASE_URL,
  databasePoolMax: raw.DATABASE_POOL_MAX,
  appOrigin,
  clerkConfigured,
  clerkPublishableKey,
  clerkSecretKey,
  openaiApiKey: raw.OPENAI_API_KEY,
  openaiModel: raw.OPENAI_MODEL,
  openaiBaseUrl: raw.OPENAI_BASE_URL,
  openrouterApiKey: raw.OPENROUTER_API_KEY,
  openrouterModel: raw.OPENROUTER_MODEL,
  openrouterBaseUrl,
  aiProvider,
  aiModel,
  aiMaxOutputTokens: raw.AI_MAX_OUTPUT_TOKENS,
  aiTimeoutMs: raw.AI_TIMEOUT_MS,
  aiLockStaleMs: raw.AI_LOCK_STALE_MS,
  aiDailyChatLimit: raw.AI_DAILY_CHAT_LIMIT,
  chatBurstPerMinute: raw.CHAT_BURST_PER_MINUTE,
  apiBurstPerMinute: raw.API_BURST_PER_MINUTE,
  workspaceDailyLimit: raw.WORKSPACE_DAILY_LIMIT,
  prdAiMaxOutputTokens: raw.PRD_AI_MAX_OUTPUT_TOKENS,
  prdAiTimeoutMs: raw.PRD_AI_TIMEOUT_MS,
  prdAiLockStaleMs: raw.PRD_AI_LOCK_STALE_MS,
  prdAiDailyChatLimit: raw.PRD_AI_DAILY_CHAT_LIMIT,
  prdChatBurstPerMinute: raw.PRD_CHAT_BURST_PER_MINUTE,
  prdDailyProjectLimit: raw.PRD_DAILY_PROJECT_LIMIT,
  logLevel: raw.LOG_LEVEL,
} as const;
