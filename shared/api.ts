/** 前後端共用的 API 格式。 */
import { z } from "zod";
import { DraftSchema, type Draft } from "./draft.ts";

export const MAX_PROMPT = 2000;

export const GenerateRequest = z.object({
  mode: z.enum(["sample", "ai"]),
  prompt: z.string().trim().min(1, "請先輸入需求").max(MAX_PROMPT, `需求最多 ${MAX_PROMPT} 字`),
  /** 有值代表修改這份草稿；null 代表產生新文件。 */
  previous: DraftSchema.nullable(),
});
export type GenerateRequest = z.infer<typeof GenerateRequest>;

export interface GenerateResponse {
  /** 模型原本的輸出，尚未經過 checkDraft()。 */
  draft: Draft;
  /** 補充說明，例如範例模式看不懂修改指令。 */
  note: string | null;
  usage: { model: string; inputTokens: number; outputTokens: number; costUsd: number | null } | null;
}

export type ProviderName = "gemini" | "claude";

export interface ConfigResponse {
  /** 沒有設定金鑰時是 null，只能使用範例模式。 */
  ai: { provider: ProviderName; model: string; dailyLimit: number; remaining: number } | null;
}
