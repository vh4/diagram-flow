import { z } from "zod";
import { env } from "../../env";
import { AppError } from "../errors";
import { logger } from "../logger";

export type PublicAiProvider = "openrouter" | "openai" | "mock";

export interface AiModelOption {
  id: string;
  name: string;
  provider: string;
  contextLength: number | null;
  maxCompletionTokens: number | null;
  pricing: {
    promptPerMillion: number | null;
    completionPerMillion: number | null;
  } | null;
  recommended: boolean;
}

export interface AiModelCatalogResponse {
  provider: PublicAiProvider;
  defaultModel: string;
  models: AiModelOption[];
}

export interface ResolvedAiModel {
  id: string;
  maxCompletionTokens: number | null;
}

interface CatalogResult {
  models: AiModelOption[];
  source: "remote" | "fallback";
}

const MODEL_ID_MAX = 80;
const MODEL_ID_RE = /^[A-Za-z0-9~][A-Za-z0-9._:/@+~-]{0,79}$/;
const EXCLUDED_VARIANT_RE = /:batch$/i;
const CATALOG_TTL_MS = 10 * 60_000;
const CATALOG_TIMEOUT_MS = 10_000;

const AUTO_MODEL_ID = "openrouter/auto";

// OpenRouter free models fail independently, so retry another healthy free model before surfacing an error.
const FREE_FALLBACK_MODEL_IDS = [
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "z-ai/glm-5.3:free",
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
  "prime-intellect/intellect-4:free",
  "particle-ai/particle-1:free",
  "nvidia/nemotron-3.5-super-vl:free",
];
const BROKEN_FREE_MODEL_IDS = new Set([
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "scaledown/toolcall:free",
]);
const AUTO_MODEL_OPTION: AiModelOption = {
  id: AUTO_MODEL_ID,
  name: "Auto Router",
  provider: "openrouter",
  contextLength: 2_000_000,
  maxCompletionTokens: 65_536,
  pricing: null,
  recommended: true,
};

const RECOMMENDED_MODEL_IDS = [
  AUTO_MODEL_ID,
  "deepseek/deepseek-v3.2",
  "deepseek/deepseek-chat",
  "openai/gpt-5.2",
  "openai/gpt-4o",
  "anthropic/claude-sonnet-4.5",
  "anthropic/claude-haiku-4.5",
  "google/gemini-2.5-pro-preview",
  "google/gemini-3-flash-preview",
  "x-ai/grok-4.6",
  "qwen/qwen3-coder",
  "meta-llama/llama-4-maverick",
];

const FALLBACK_MODEL_DEFS: Array<[string, string]> = [
  [AUTO_MODEL_ID, "Auto Router"],
  ["deepseek/deepseek-v3.2", "DeepSeek: DeepSeek V3.2"],
  ["deepseek/deepseek-chat", "DeepSeek: DeepSeek V3"],
  ["deepseek/deepseek-v4.1-flash", "DeepSeek: DeepSeek V4.1 Flash"],
  ["openai/gpt-5.2", "OpenAI: GPT-5.2"],
  ["openai/gpt-4o", "OpenAI: GPT-4o"],
  ["anthropic/claude-sonnet-4.5", "Anthropic: Claude Sonnet 4.5"],
  ["anthropic/claude-haiku-4.5", "Anthropic: Claude Haiku 4.5"],
  ["google/gemini-2.5-pro-preview", "Google: Gemini 2.5 Pro Preview"],
  ["google/gemini-3-flash-preview", "Google: Gemini 3 Flash Preview"],
  ["x-ai/grok-4.6", "xAI: Grok 4.6"],
  ["qwen/qwen3-coder", "Qwen: Qwen3 Coder"],
  ["meta-llama/llama-4-maverick", "Meta: Llama 4 Maverick"],
];

const rawModelSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().optional(),
  context_length: z.number().int().positive().nullable().optional(),
  pricing: z
    .object({
      prompt: z.string().optional(),
      completion: z.string().optional(),
    })
    .optional(),
  top_provider: z
    .object({
      max_completion_tokens: z.number().int().positive().nullable().optional(),
    })
    .optional(),
  supported_parameters: z.array(z.string()).optional(),
});

const rawCatalogSchema = z.object({
  data: z.array(z.unknown()),
});

function isRecommended(id: string): boolean {
  return id === AUTO_MODEL_ID || id === env.aiModel || RECOMMENDED_MODEL_IDS.includes(id);
}

function providerOf(id: string): string {
  const normalized = id.startsWith("~") ? id.slice(1) : id;
  const slash = normalized.indexOf("/");
  return slash > 0 ? normalized.slice(0, slash) : "openrouter";
}

function cleanName(value: string, fallback: string): string {
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return (cleaned || fallback).slice(0, 120);
}

function pricePerMillion(value: string | undefined): number | null {
  if (value === undefined) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 1_000_000 * 1_000_000) / 1_000_000;
}

function positiveIntOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function parseCatalogModel(raw: unknown): AiModelOption | null {
  const parsed = rawModelSchema.safeParse(raw);
  if (!parsed.success) return null;
  const item = parsed.data;
  const id = item.id.trim();
  if (!MODEL_ID_RE.test(id) || EXCLUDED_VARIANT_RE.test(id)) return null;
  const supportsTools = (item.supported_parameters ?? []).includes("tools");
  if (!supportsTools) return null;

  const prompt = pricePerMillion(item.pricing?.prompt);
  const completion = pricePerMillion(item.pricing?.completion);
  return {
    id,
    name: cleanName(item.name ?? "", id),
    provider: providerOf(id),
    contextLength: positiveIntOrNull(item.context_length),
    maxCompletionTokens: positiveIntOrNull(item.top_provider?.max_completion_tokens),
    pricing: prompt === null && completion === null ? null : { promptPerMillion: prompt, completionPerMillion: completion },
    recommended: isRecommended(id),
  };
}

function sortModels(models: AiModelOption[]): AiModelOption[] {
  const order = [AUTO_MODEL_ID, env.aiModel, ...RECOMMENDED_MODEL_IDS];
  const rank = new Map<string, number>();
  order.forEach((id, index) => {
    if (!rank.has(id)) rank.set(id, index);
  });
  return models.slice().sort((a, b) => {
    const rankA = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const rankB = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
}

function fallbackModels(): AiModelOption[] {
  const seen = new Set<string>();
  const models: AiModelOption[] = [];
  const defs = [...FALLBACK_MODEL_DEFS];
  if (MODEL_ID_RE.test(env.aiModel) && !defs.some(([id]) => id === env.aiModel)) {
    defs.unshift([env.aiModel, env.aiModel]);
  }
  for (const [id, name] of defs) {
    if (seen.has(id) || !MODEL_ID_RE.test(id) || EXCLUDED_VARIANT_RE.test(id)) continue;
    seen.add(id);
    if (id === AUTO_MODEL_ID) {
      models.push(AUTO_MODEL_OPTION);
      continue;
    }
    models.push({
      id,
      name,
      provider: providerOf(id),
      contextLength: null,
      maxCompletionTokens: null,
      pricing: null,
      recommended: isRecommended(id),
    });
  }
  return sortModels(models);
}

async function fetchOpenRouterCatalog(): Promise<AiModelOption[]> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "HTTP-Referer": env.appOrigin,
    "X-OpenRouter-Title": "Workflow Builder",
  };
  if (env.openrouterApiKey) {
    headers.Authorization = `Bearer ${env.openrouterApiKey}`;
  }
  const res = await fetch(`${env.openrouterBaseUrl}/models`, {
    method: "GET",
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw Object.assign(new Error(`OpenRouter catalog request failed with status ${res.status}`), {
      status: res.status,
    });
  }
  const payload = await res.json();
  const parsed = rawCatalogSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error("OpenRouter catalog response had an unexpected shape.");
  }
  const byId = new Map<string, AiModelOption>();
  for (const raw of parsed.data.data) {
    const option = parseCatalogModel(raw);
    if (option) byId.set(option.id, option);
  }
  if (byId.size === 0) {
    throw new Error("OpenRouter catalog returned no tool-capable models.");
  }
  if (!byId.has(AUTO_MODEL_ID)) {
    byId.set(AUTO_MODEL_ID, AUTO_MODEL_OPTION);
  }
  return sortModels(Array.from(byId.values()));
}

let catalogCache: ({ models: AiModelOption[]; expiresAt: number } & CatalogResult) | null = null;
let catalogInFlight: Promise<CatalogResult> | null = null;

async function getOpenRouterCatalog(): Promise<CatalogResult> {
  if (catalogCache && catalogCache.expiresAt > Date.now()) {
    return { models: catalogCache.models, source: catalogCache.source };
  }
  if (catalogInFlight) return catalogInFlight;

  const request = (async (): Promise<CatalogResult> => {
    try {
      const models = await fetchOpenRouterCatalog();
      catalogCache = { models, source: "remote", expiresAt: Date.now() + CATALOG_TTL_MS };
      return { models, source: "remote" };
    } catch (error) {
      const errorName = error instanceof Error ? error.name : "UnknownError";
      const status = (error as { status?: unknown } | null)?.status;
      logger.warn(
        { errorName, ...(typeof status === "number" ? { status } : {}) },
        "openrouter model catalog unavailable; using fallback list",
      );
      if (catalogCache) {
        return { models: catalogCache.models, source: catalogCache.source };
      }
      return { models: fallbackModels(), source: "fallback" };
    } finally {
      catalogInFlight = null;
    }
  })();
  catalogInFlight = request;
  return request;
}

export async function getPublicModelCatalog(): Promise<AiModelCatalogResponse> {
  if (env.aiProvider === "mock") {
    return { provider: "mock", defaultModel: "mock", models: [] };
  }
  if (env.aiProvider === "openai") {
    return {
      provider: "openai",
      defaultModel: env.openaiModel,
      models: [
        {
          id: env.openaiModel,
          name: env.openaiModel,
          provider: "openai",
          contextLength: null,
          maxCompletionTokens: null,
          pricing: null,
          recommended: true,
        },
      ],
    };
  }
  const catalog = await getOpenRouterCatalog();
  const models = catalog.models.slice();
  const defaultModel = env.aiModel;
  if (!models.some((model) => model.id === defaultModel) && MODEL_ID_RE.test(defaultModel)) {
    models.unshift({
      id: defaultModel,
      name: defaultModel,
      provider: providerOf(defaultModel),
      contextLength: null,
      maxCompletionTokens: null,
      pricing: null,
      recommended: true,
    });
  }
  return { provider: "openrouter", defaultModel, models };
}

export function isValidModelId(value: string): boolean {
  return value.length > 0 && value.length <= MODEL_ID_MAX && MODEL_ID_RE.test(value);
}

export async function getFreeFallbackModels(primary: ResolvedAiModel): Promise<ResolvedAiModel[]> {
  if (env.aiProvider !== "openrouter" || !isFreeModelId(primary.id)) return [];
  const catalog = await getOpenRouterCatalog();
  const byId = new Map(catalog.models.map((model) => [model.id, model]));
  const fallbacks: ResolvedAiModel[] = [];
  for (const id of FREE_FALLBACK_MODEL_IDS) {
    if (id === primary.id || BROKEN_FREE_MODEL_IDS.has(id)) continue;
    const option = byId.get(id);
    if (catalog.source === "remote" && !option) continue;
    fallbacks.push({ id, maxCompletionTokens: option?.maxCompletionTokens ?? null });
  }
  return fallbacks;
}

export function isFreeModelId(value: string): boolean {
  return value.endsWith(":free") || value === "openrouter/free";
}

export async function resolveRequestedModel(requestedModel?: string): Promise<ResolvedAiModel> {
  if (env.aiProvider === "mock") {
    return { id: "mock", maxCompletionTokens: null };
  }
  if (env.aiProvider === "openai") {
    return { id: env.openaiModel, maxCompletionTokens: null };
  }

  const requested = requestedModel?.trim() ?? "";
  if (!requested) {
    return { id: env.aiModel, maxCompletionTokens: null };
  }
  if (!isValidModelId(requested)) {
    throw new AppError("VALIDATION_ERROR", "Choose a valid model from the list.");
  }
  if (requested === env.aiModel) {
    return { id: env.aiModel, maxCompletionTokens: null };
  }

  const catalog = await getOpenRouterCatalog();
  const match = catalog.models.find((model) => model.id === requested);
  if (catalog.source === "remote" && !match) {
    throw new AppError(
      "VALIDATION_ERROR",
      "That model isn't available for tool calling. Choose another model from the list.",
    );
  }
  return {
    id: match?.id ?? requested,
    maxCompletionTokens: match?.maxCompletionTokens ?? null,
  };
}
