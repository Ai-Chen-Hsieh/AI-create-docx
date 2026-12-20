import type { IncomingMessage, ServerResponse } from "node:http";
import { APICallError, RetryError } from "ai";
import { GenerateRequest, type ConfigResponse, type GenerateResponse } from "../shared/api.ts";
import { sampleGenerate, sampleRevise } from "../shared/samples.ts";
import type { DailyLimit } from "./daily-limit.ts";
import { costOf, generateDraft, GenerateError } from "./generate.ts";
import type { Provider } from "./provider.ts";

const MAX_BODY = 500_000;

export interface ApiOptions {
  /** 沒有金鑰時是 null，只能使用範例模式。 */
  provider: Provider | null;
  dailyLimit: DailyLimit;
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  // 只收 JSON：其他網站無法在沒有 CORS 許可的情況下送出這種請求，避免盜用你的 API 額度。
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new HttpError(415, "只接受 JSON");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "文件內容太大");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "JSON 格式錯誤");
  }
}

async function generate(req: IncomingMessage, options: ApiOptions, signal: AbortSignal): Promise<GenerateResponse> {
  const parsed = GenerateRequest.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "輸入格式錯誤");
  const { mode, prompt, previous } = parsed.data;

  if (mode === "sample") {
    return { ...(previous ? sampleRevise(prompt, previous) : sampleGenerate(prompt)), usage: null };
  }
  const { provider, dailyLimit } = options;
  if (!provider) throw new HttpError(400, "還沒有設定 API 金鑰，請先使用範例模式。");
  if (!dailyLimit.take()) {
    throw new HttpError(429, `今天的 ${dailyLimit.limit} 次 AI 額度已用完，明天會重新計算。現在可以改用範例模式。`);
  }
  const { draft, inputTokens, outputTokens } = await generateDraft(provider.languageModel, prompt, previous, signal);
  const costUsd = costOf(provider.model, inputTokens, outputTokens);
  return { draft, note: null, usage: { model: provider.model, inputTokens, outputTokens, costUsd } };
}

function describe(e: unknown): [number, string] {
  if (e instanceof HttpError) return [e.status, e.message];
  if (e instanceof GenerateError) return [502, e.message];
  const cause = RetryError.isInstance(e) ? e.lastError : e;
  if (APICallError.isInstance(cause)) {
    // Gemini 的金鑰錯誤是 400，不是 401。
    if (cause.statusCode === 401 || /api key not valid/i.test(cause.message)) return [502, "API 金鑰無效，請檢查 .env。"];
    if (cause.statusCode === 429) return [502, "AI 服務的免費額度已用完，或呼叫太頻繁。請稍後再試，或改用範例模式。"];
    if (/credit balance/i.test(cause.message)) return [502, "API 帳號的餘額不足。"];
    return [502, `AI 服務發生錯誤（${cause.statusCode ?? "無法連線"}）。`];
  }
  console.error(e);
  return [500, "伺服器發生錯誤，詳情請看終端機。"];
}

/** 處理 /api/*；不是 API 的請求回傳 false。 */
export async function handleApi(req: IncomingMessage, res: ServerResponse, options: ApiOptions): Promise<boolean> {
  const path = req.url?.split("?")[0] ?? "";
  if (!path.startsWith("/api/")) return false;
  const send = (status: number, body: unknown) => {
    if (res.destroyed) return;
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(body));
  };
  // 使用者按「取消」時，也停止呼叫 AI。
  const abort = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) abort.abort();
  });
  try {
    const host = req.headers.host?.replace(/:\d+$/, "");
    if (host !== "localhost" && host !== "127.0.0.1") throw new HttpError(403, "只能從本機使用");
    if (req.method === "GET" && path === "/api/config") {
      const { provider, dailyLimit } = options;
      const ai = provider && {
        provider: provider.name,
        model: provider.model,
        dailyLimit: dailyLimit.limit,
        remaining: dailyLimit.remaining(),
      };
      send(200, { ai } satisfies ConfigResponse);
    } else if (req.method === "POST" && path === "/api/generate") {
      send(200, await generate(req, options, abort.signal));
    } else {
      throw new HttpError(404, "找不到這個 API");
    }
  } catch (e) {
    if (!abort.signal.aborted) {
      const [status, error] = describe(e);
      send(status, { error });
    }
  }
  return true;
}
