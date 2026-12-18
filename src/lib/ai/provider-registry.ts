export type CredentialType = "api-key" | "base-url";
export type ProviderCategory = "cloud" | "local";

export interface ProviderRegistryEntry {
  id: string;
  displayName: string;
  credentialType: CredentialType;
  category: ProviderCategory;
  envVar?: string;
  defaultCredential?: string;
  modelsEndpoint?: string;
  parseModelsResponse?: (data: any) => string[];
  requiresRunningCheck: boolean;
  supportsKeepAlive: boolean;
  keyConfig: {
    placeholder: string;
    inputType: "password" | "text";
    description: string;
    sensitive: boolean;
  };
}

export const PROVIDER_REGISTRY: Record<string, ProviderRegistryEntry> = {
  ollama: {
    id: "ollama",
    displayName: "Ollama",
    credentialType: "base-url",
    category: "local",
    envVar: "OLLAMA_BASE_URL",
    defaultCredential: "http://127.0.0.1:11434",
    modelsEndpoint: "ollama/tags",
    parseModelsResponse: (data) => data.models?.map((m: any) => m.name) ?? [],
    requiresRunningCheck: false,
    supportsKeepAlive: true,
    keyConfig: {
      placeholder: "http://127.0.0.1:11434",
      inputType: "text",
      description: "Base URL for your Ollama instance",
      sensitive: false,
    },
  },

  openai: {
    id: "openai",
    displayName: "OpenAI",
    credentialType: "api-key",
    category: "cloud",
    envVar: "OPENAI_API_KEY",
    modelsEndpoint: "openai/models",
    parseModelsResponse: (data) =>
      (data.data?.map((m: any) => m.id) ?? [])
        .filter((id: string) => id.startsWith("gpt-") || id.startsWith("o"))
        .sort(),
    requiresRunningCheck: false,
    supportsKeepAlive: false,
    keyConfig: {
      placeholder: "sk-...",
      inputType: "password",
      description: "Used for GPT models in resume review and job matching",
      sensitive: true,
    },
  },

  deepseek: {
    id: "deepseek",
    displayName: "DeepSeek",
    credentialType: "api-key",
    category: "cloud",
    envVar: "DEEPSEEK_API_KEY",
    modelsEndpoint: "deepseek/models",
    parseModelsResponse: (data) => data.data?.map((m: any) => m.id) ?? [],
    requiresRunningCheck: false,
    supportsKeepAlive: false,
    keyConfig: {
      placeholder: "sk-...",
      inputType: "password",
      description: "Used for DeepSeek models in resume review and job matching",
      sensitive: true,
    },
  },
  anthropic: {
    id: "anthropic",
    displayName: "Anthropic",
    credentialType: "api-key",
    category: "cloud",
    envVar: "ANTHROPIC_API_KEY",
    modelsEndpoint: "anthropic/models",
    parseModelsResponse: (data) =>
      (data.data?.map((m: any) => m.id) ?? []).filter((id: string) =>
        id.startsWith("claude-"),
      ),
    requiresRunningCheck: false,
    supportsKeepAlive: false,
    keyConfig: {
      placeholder: "sk-ant-...",
      inputType: "password",
      description: "Used for Claude models in resume review, job matching and the assistant",
      sensitive: true,
    },
  },
  openrouter: {
    id: "openrouter",
    displayName: "OpenRouter",
    credentialType: "api-key",
    category: "cloud",
    envVar: "OPENROUTER_API_KEY",
    modelsEndpoint: "openrouter/models",
    parseModelsResponse: (data) =>
      (data.data?.map((m: any) => m.id) ?? []).sort(),
    requiresRunningCheck: false,
    supportsKeepAlive: false,
    keyConfig: {
      placeholder: "sk-or-...",
      inputType: "password",
      description: "Access 200+ models from multiple providers via OpenRouter",
      sensitive: true,
    },
  },

  "openai-compatible": {
    id: "openai-compatible",
    displayName: "OpenAI-compatible",
    credentialType: "base-url",
    category: "local",
    envVar: "OPENAI_COMPATIBLE_BASE_URL",
    modelsEndpoint: "openai-compatible/models",
    parseModelsResponse: (data) =>
      data.data?.map((model: { id: string }) => model.id).filter((id: string) => !/embed/i.test(id)) ?? [],
    requiresRunningCheck: false,
    supportsKeepAlive: false,
    keyConfig: {
      placeholder: "http://host.docker.internal:1234",
      inputType: "text",
      description: "Base URL of an LM Studio, oMLX, llama.cpp or vLLM server. Load models with at least 16k context (chat needs it).",
      sensitive: false,
    },
  },

  gemini: {
    id: "gemini",
    displayName: "Google Gemini",
    credentialType: "api-key",
    category: "cloud",
    envVar: "GEMINI_API_KEY",
    modelsEndpoint: "gemini/models",
    parseModelsResponse: (data) =>
      data.models?.map((m: any) => m.name?.replace("models/", "")) ?? [],
    requiresRunningCheck: false,
    supportsKeepAlive: false,
    keyConfig: {
      placeholder: "AIza...",
      inputType: "password",
      description: "Used for Gemini models in resume review and job matching",
      sensitive: true,
    },
  },
};

export const AI_PROVIDERS = ["ollama", "openai", "anthropic", "deepseek", "openrouter", "gemini", "openai-compatible"] as const;
export type AiProviderId = (typeof AI_PROVIDERS)[number];

export function isLocalProvider(id: string): boolean {
  return PROVIDER_REGISTRY[id]?.category === "local";
}

export function getAiProviders(): ProviderRegistryEntry[] {
  return AI_PROVIDERS.map((id) => PROVIDER_REGISTRY[id]);
}
