import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { APICallError, type LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { SAMPLES } from "../shared/samples.ts";
import { handleApi } from "./api.ts";
import { DailyLimit, parseLimit } from "./daily-limit.ts";
import { loadProvider } from "./provider.ts";

const draft = SAMPLES[0]!.draft;
const closers: (() => void)[] = [];
const dir = mkdtempSync(join(tmpdir(), "playground-"));
let files = 0;
const newFile = () => join(dir, `${++files}.json`);
after(() => {
  closers.forEach((close) => close());
  rmSync(dir, { recursive: true });
});

async function start(languageModel: LanguageModel | null, limit = 20) {
  const provider = languageModel && { name: "claude" as const, model: "claude-opus-5-5", languageModel };
  const options = { provider, dailyLimit: new DailyLimit(limit, newFile()) };
  const server = createServer((req, res) => void handleApi(req, res, options));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  closers.push(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return async (body: unknown, type = "application/json") => {
    const res = await fetch(`${base}/api/generate`, { method: "POST", headers: { "content-type": type }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as any };
  };
}

function fake(text: string, reason: "stop" | "length" = "stop") {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text }],
      finishReason: { unified: reason, raw: reason },
      usage: {
        inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 2000, text: 2000, reasoning: 0 },
      },
      warnings: [],
    }),
  });
}

test("AI 模式回傳草稿、用量和費用", async () => {
  const model = fake(JSON.stringify(draft));
  const { status, body } = await (await start(model))({ mode: "ai", prompt: "請假單", previous: null });
  assert.equal(status, 200);
  assert.deepEqual(body.draft, draft);
  assert.equal(body.usage.costUsd, 0.044);
});

test("修改時會把前一版草稿交給 AI", async () => {
  const model = fake(JSON.stringify(draft));
  await (await start(model))({ mode: "ai", prompt: "加一欄備註", previous: draft });
  const sent = JSON.stringify(model.doGenerateCalls[0]!.prompt);
  assert.match(sent, /職務代理人/);
  assert.match(sent, /加一欄備註/);
});

test("範例模式不會呼叫 AI", async () => {
  const model = fake("{}");
  const { body } = await (await start(model))({ mode: "sample", prompt: "請假單", previous: null });
  assert.equal(body.usage, null);
  assert.equal(model.doGenerateCalls.length, 0);
});

test("錯誤會變成看得懂的訊息", async () => {
  const ask = { mode: "ai", prompt: "請假單", previous: null };
  const denied = new MockLanguageModelV4({
    doGenerate: async () => {
      throw new APICallError({ message: "invalid x-api-key", url: "", requestBodyValues: {}, statusCode: 401 });
    },
  });
  assert.match((await (await start(null))(ask)).body.error, /還沒有設定/);
  assert.match((await (await start(denied))(ask)).body.error, /金鑰無效/);
  assert.match((await (await start(fake('{"title":"', "length")))(ask)).body.error, /太長/);
  assert.match((await (await start(fake('{"a":1}')))(ask)).body.error, /格式不正確/);
  const call = await start(null);
  assert.equal((await call({ ...ask, prompt: "  " })).body.error, "請先輸入需求");
  assert.equal((await call(ask, "text/plain")).status, 415);
});

test("達到每日上限後不再呼叫 AI，範例模式仍可使用", async () => {
  const model = fake(JSON.stringify(draft));
  const call = await start(model, 2);
  const ask = { mode: "ai", prompt: "請假單", previous: null };
  // 同時送出，確認不會超過上限。
  const results = await Promise.all([call(ask), call(ask), call(ask), call(ask)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 200, 429, 429]);
  assert.equal(model.doGenerateCalls.length, 2);
  assert.match((await call(ask)).body.error, /改用範例模式/);
  assert.equal((await call({ ...ask, mode: "sample" })).status, 200);
});

test("輸入錯誤不會扣次數", async () => {
  const call = await start(fake(JSON.stringify(draft)), 1);
  await call({ mode: "ai", prompt: "", previous: null });
  assert.equal((await call({ mode: "ai", prompt: "請假單", previous: null })).status, 200);
});

test("Gemini 的金鑰錯誤和額度用完都有清楚的訊息", async () => {
  const failing = (statusCode: number, message: string) =>
    new MockLanguageModelV4({
      doGenerate: async () => {
        throw new APICallError({ message, url: "", requestBodyValues: {}, statusCode, isRetryable: false });
      },
    });
  const ask = { mode: "ai", prompt: "請假單", previous: null };
  const badKey = await start(failing(400, "API key not valid. Please pass a valid API key."));
  assert.match((await badKey(ask)).body.error, /金鑰無效/);
  const noQuota = await start(failing(429, "You exceeded your current quota"));
  assert.match((await noQuota(ask)).body.error, /免費額度已用完/);
});

test("每日次數重新啟動後保留，隔天歸零，檔案損壞時不會放行", () => {
  const file = newFile();
  let now = new Date(2026, 11, 20, 23, 59);
  const create = () => new DailyLimit(2, file, () => now);
  assert.ok(create().take());
  assert.equal(create().remaining(), 1);
  assert.ok(create().take());
  assert.equal(create().take(), false);
  now = new Date(2026, 11, 21, 0, 0);
  assert.equal(create().remaining(), 2);
  writeFileSync(file, "壞掉");
  assert.throws(() => create().take());
  assert.equal(parseLimit(""), 20);
  assert.equal(parseLimit("0"), 0);
  assert.throws(() => parseLimit("abc"));
});

test("依照金鑰選擇模型", () => {
  const pick = (env: Record<string, string>) => {
    const p = loadProvider(env);
    return p && `${p.name}:${p.model}`;
  };
  assert.equal(pick({ GEMINI_API_KEY: "", ANTHROPIC_API_KEY: "" }), null);
  assert.equal(pick({ GEMINI_API_KEY: "a", ANTHROPIC_API_KEY: "b" }), "gemini:gemini-4-hydrogen");
  assert.equal(pick({ ANTHROPIC_API_KEY: "b", CLAUDE_MODEL: "claude-haiku-5-5" }), "claude:claude-haiku-5-5");
  assert.equal(pick({ GEMINI_API_KEY: "a", ANTHROPIC_API_KEY: "b", PROVIDER: "claude" }), "claude:claude-opus-5-5");
  assert.throws(() => loadProvider({ PROVIDER: "openai", GEMINI_API_KEY: "a" }));
  assert.throws(() => loadProvider({ PROVIDER: "claude", GEMINI_API_KEY: "a" }));
});
