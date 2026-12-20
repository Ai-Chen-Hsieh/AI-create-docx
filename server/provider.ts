/** 依照 .env 裡的金鑰決定使用哪一家模型。 */
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import type { ProviderName } from "../shared/api.ts";

export interface Provider {
  name: ProviderName;
  model: string;
  languageModel: LanguageModel;
}

type Env = Record<string, string | undefined>;

function parseName(value: string | undefined): ProviderName | undefined {
  if (!value) return undefined;
  if (value !== "gemini" && value !== "claude") throw new Error("PROVIDER 只能填 gemini 或 claude");
  return value;
}

/** 兩家的金鑰都有時，優先使用有免費方案的 Gemini；可用 PROVIDER 指定。沒有金鑰時回傳 null。 */
export function loadProvider(env: Env): Provider | null {
  const keys = { gemini: env.GEMINI_API_KEY?.trim(), claude: env.ANTHROPIC_API_KEY?.trim() };
  const wanted = parseName(env.PROVIDER?.trim());
  if (wanted && !keys[wanted]) throw new Error(`PROVIDER 指定了 ${wanted}，但沒有填入對應的金鑰`);

  const name = wanted ?? (keys.gemini ? "gemini" : "claude");
  const apiKey = keys[name];
  if (!apiKey) return null;
  if (name === "gemini") {
    const model = env.GEMINI_MODEL?.trim() || "gemini-4-hydrogen";
    return { name, model, languageModel: createGoogle({ apiKey })(model) };
  }
  const model = env.CLAUDE_MODEL?.trim() || "claude-opus-5-5";
  return { name, model, languageModel: createAnthropic({ apiKey })(model) };
}
