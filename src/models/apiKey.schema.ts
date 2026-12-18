import { z } from "zod";
import { aiBaseUrlProblem } from "@/lib/ai/baseUrl";

export const apiKeySaveSchema = z.object({
  provider: z.enum(["openai", "deepseek", "openrouter", "ollama", "gemini", "openai-compatible"]),
  key: z.string().min(1, "API key is required"),
  label: z.string().optional(),
  sensitive: z.boolean().default(true),
}).superRefine(({ provider, key }, ctx) => {
  if (provider !== "ollama" && provider !== "openai-compatible") return;
  const problem = aiBaseUrlProblem(key);
  if (problem) ctx.addIssue({ code: "custom", path: ["key"], message: problem });
});

export type ApiKeySaveInput = z.infer<typeof apiKeySaveSchema>;
