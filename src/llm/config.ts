import { LlmError } from "./errors.ts";

export const LLM_PROVIDERS = ["openrouter"] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];

const DEFAULT_BASE_URLS: Record<LlmProvider, string> = {
  openrouter: "https://openrouter.ai/api/v1"
};

const modelPattern = /^[A-Za-z0-9][A-Za-z0-9._:/@~-]{0,199}$/;
const apiKeyPattern = /^\S{1,500}$/;

export type LlmConfig = {
  provider: LlmProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
};

function isProvider(value: string): value is LlmProvider {
  return (LLM_PROVIDERS as readonly string[]).includes(value);
}

/**
 * Reads and validates server-side LLM settings lazily. Call this only when an
 * LLM request is about to run, so commerce and MCP endpoints keep working
 * without LLM environment variables.
 */
export function resolveLlmConfig(env: Record<string, string | undefined> = process.env): LlmConfig {
  const providerValue = env.LLM_PROVIDER?.trim().toLowerCase();
  if (!providerValue) {
    throw new LlmError("CONFIG_MISSING", "LLM_PROVIDER is not set. Set it to openrouter in the server environment.");
  }
  if (!isProvider(providerValue)) {
    throw new LlmError("UNSUPPORTED_PROVIDER", "LLM_PROVIDER must be openrouter. Other providers are not supported in Phase 4.1.");
  }
  const provider = providerValue;

  const apiKey = env.LLM_API_KEY?.trim();
  if (!apiKey) {
    throw new LlmError("CONFIG_MISSING", "LLM_API_KEY is not set. Add it to the server environment; never use the NEXT_PUBLIC_ prefix for LLM settings.");
  }
  if (!apiKeyPattern.test(apiKey)) {
    throw new LlmError("CONFIG_INVALID", "LLM_API_KEY has an invalid format.");
  }

  const model = env.LLM_MODEL?.trim();
  if (!model) {
    throw new LlmError("CONFIG_MISSING", "LLM_MODEL is not set. Set a free model ID, for example nvidia/nemotron-3.5-super-vl:free.");
  }
  if (!modelPattern.test(model)) {
    throw new LlmError("CONFIG_INVALID", "LLM_MODEL must be a plain model ID without spaces.");
  }

  const baseValue = env.LLM_BASE_URL?.trim() || DEFAULT_BASE_URLS[provider];
  let url: URL;
  try {
    url = new URL(baseValue);
  } catch {
    throw new LlmError("CONFIG_INVALID", "LLM_BASE_URL must be a valid URL.");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!(url.protocol === "https:" || (local && url.protocol === "http:"))) {
    throw new LlmError("CONFIG_INVALID", "LLM_BASE_URL must use HTTPS, or HTTP only for localhost.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new LlmError("CONFIG_INVALID", "LLM_BASE_URL must not contain credentials, a query string or a fragment.");
  }

  return {
    provider,
    baseUrl: url.href.replace(/\/+$/, ""),
    apiKey,
    model
  };
}
