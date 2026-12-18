// Re-export types from schemas
export type {
  JobMatchRecommendation,
  JobMatchScores,
  JobMatchResult,
  JobMatchData,
} from "./ai.schemas";

// AI MODEL

export interface AiModel {
  provider: AiProvider;
  model: string | undefined;
}

// Provider enum - extensible for future providers
export enum AiProvider {
  OLLAMA = "ollama",
  OPENAI = "openai",
  ANTHROPIC = "anthropic",
  DEEPSEEK = "deepseek",
  GEMINI = "gemini",
  OPENROUTER = "openrouter",
  OPENAI_COMPATIBLE = "openai-compatible",
}

// Default models per provider
export enum OllamaModel {
  QWEN3_5_9B = "qwen3.5:9b",
}

export enum OpenaiModel {
  GPT3_5 = "gpt-3.5-turbo",
  GPT4O = "gpt-4o",
  GPT4O_MINI = "gpt-4o-mini",
}

export enum AnthropicModel {
  CLAUDE_SONNET_5_5 = "claude-sonnet-5-5",
  CLAUDE_HAIKU_5_5 = "claude-haiku-5-5",
  CLAUDE_OPUS_5_5 = "claude-opus-5-5",
}

export enum DeepseekModel {
  DEEPSEEK_CHAT = "deepseek-chat",
  DEEPSEEK_REASONER = "deepseek-reasoner",
}

export enum GeminiModel {
  GEMINI_2_0_FLASH = "gemini-2.0-flash",
  GEMINI_2_0_FLASH_LITE = "gemini-2.0-flash-lite",
  GEMINI_1_5_PRO = "gemini-1.5-pro",
  GEMINI_1_5_FLASH = "gemini-1.5-flash",
}

export const defaultModel: AiModel = {
  provider: AiProvider.OLLAMA,
  model: OllamaModel.QWEN3_5_9B,
};
