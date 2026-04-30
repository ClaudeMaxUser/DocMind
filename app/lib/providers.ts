// Central type definitions for the configurable LLM provider system.

export type ProviderId = "anthropic" | "openai" | "ollama";

export interface ProviderConfig {
  provider: ProviderId;
  /** API key for cloud providers; ignored for Ollama */
  apiKey: string;
  /** Ollama model name, e.g. "llama3" */
  ollamaModel: string;
  /** Ollama base URL, e.g. "http://localhost:11434" */
  ollamaBaseUrl: string;
}

export const PROVIDER_DEFAULTS: ProviderConfig = {
  provider: "anthropic",
  apiKey: "",
  ollamaModel: "llama3",
  ollamaBaseUrl: "http://localhost:11434",
};

export interface ProviderMeta {
  id: ProviderId;
  label: string;
  description: string;
  badge: string;
  badgeColor: "gold" | "blue" | "green";
  requiresKey: boolean;
  keyPlaceholder?: string;
  keyLabel?: string;
}

export const PROVIDERS: ProviderMeta[] = [
  {
    id: "anthropic",
    label: "Anthropic Claude",
    description: "Best quality · claude-sonnet-4",
    badge: "Cloud",
    badgeColor: "gold",
    requiresKey: true,
    keyLabel: "Anthropic API Key",
    keyPlaceholder: "sk-ant-…",
  },
  {
    id: "openai",
    label: "OpenAI GPT-4",
    description: "Alternative cloud · gpt-4o",
    badge: "Cloud",
    badgeColor: "blue",
    requiresKey: true,
    keyLabel: "OpenAI API Key",
    keyPlaceholder: "sk-…",
  },
  {
    id: "ollama",
    label: "Local via Ollama",
    description: "Private · no cost · runs on your machine",
    badge: "Local",
    badgeColor: "green",
    requiresKey: false,
  },
];

// ---------------------------------------------------------------------------
// LocalStorage persistence helpers (browser-only)
// ---------------------------------------------------------------------------
const STORAGE_KEY = "docmind_provider_config";

export function loadProviderConfig(): ProviderConfig {
  if (typeof window === "undefined") return { ...PROVIDER_DEFAULTS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...PROVIDER_DEFAULTS };
    return { ...PROVIDER_DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...PROVIDER_DEFAULTS };
  }
}

export function saveProviderConfig(cfg: ProviderConfig): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
}
