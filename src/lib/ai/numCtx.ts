import { APP_CONSTANTS } from "@/lib/constants";

const contextSizes = {
  chat: APP_CONSTANTS.AGENT_CHAT_NUM_CTX,
  chat_nested: APP_CONSTANTS.AGENT_CHAT_NUM_CTX,
  analyze: undefined,
  automation_match: undefined,
  // Chat's size, so moving between chat and the extension never reloads Ollama
  api_match: APP_CONSTANTS.AGENT_CHAT_NUM_CTX,
};

export type AiSurface = keyof typeof contextSizes;

export function numCtxFor<S extends AiSurface>(surface: S) {
  return contextSizes[surface];
}
