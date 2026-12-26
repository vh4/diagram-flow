import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { env } from "../../env";

export type AssistantProviderOptions = NonNullable<
  Parameters<typeof import("ai").streamText>[0]["providerOptions"]
>;

export interface AssistantModelHandle {
  model: LanguageModel;
  providerOptions?: AssistantProviderOptions;
}

// These free NVIDIA endpoints accept reasoning_effort=none; without it they can spend the whole output budget reasoning.
const FREE_NO_REASONING_MODEL_IDS = new Set([
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "nvidia/nemotron-3.5-super-vl:free",
]);

export function createAssistantModel(modelId: string): AssistantModelHandle {
  if (env.aiProvider === "openai") {
    const provider = createOpenAI({
      apiKey: env.openaiApiKey,
      ...(env.openaiBaseUrl ? { baseURL: env.openaiBaseUrl } : {}),
    });
    return {
      model: provider.responses(modelId),
      providerOptions: {
        openai: {
          textVerbosity: "high",
          store: false,
        },
      },
    };
  }

  if (env.aiProvider === "openrouter") {
    const provider = createOpenAI({
      apiKey: env.openrouterApiKey,
      baseURL: env.openrouterBaseUrl,
      name: "openrouter",
      headers: {
        "HTTP-Referer": env.appOrigin,
        "X-OpenRouter-Title": "Workflow Builder",
      },
    });
    return {
      model: provider.chat(modelId),
      ...(FREE_NO_REASONING_MODEL_IDS.has(modelId)
        ? { providerOptions: { openai: { reasoningEffort: "none" } } }
        : {}),
    };
  }

  throw new Error("AI provider is not configured for live requests.");
}
