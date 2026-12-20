import { useEffect, useRef, useState } from "react";
import { MAX_PROMPT, type ConfigResponse, type GenerateRequest, type GenerateResponse } from "../shared/api.ts";
import { checkDraft, type Draft } from "../shared/draft.ts";
import { SAMPLE_EDITS, SAMPLES } from "../shared/samples.ts";
import { draftToDocx } from "../shared/to-docx.ts";
import { WordEditor, type WordEditorHandle } from "./WordEditor.tsx";

interface Version {
  id: number;
  prompt: string;
  response: GenerateResponse;
  /** 檢查並修補後的草稿，也就是實際轉成 Word 的內容。 */
  draft: Draft;
  warnings: string[];
}

async function callApi(body: GenerateRequest, signal: AbortSignal): Promise<GenerateResponse> {
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

function download(bytes: ArrayBuffer, name: string) {
  const type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.replace(/[\\/:*?"<>|]/g, "_") || "文件"}.docx`;
  link.click();
  URL.revokeObjectURL(url);
}

export function App() {
  const editor = useRef<WordEditorHandle>(null);
  const request = useRef<AbortController | null>(null);
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [mode, setMode] = useState<GenerateRequest["mode"]>("sample");
  const [prompt, setPrompt] = useState("");
  const [versions, setVersions] = useState<Version[]>([]);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [edited, setEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"word" | "json">("word");

  const current = versions.find((v) => v.id === currentId) ?? null;
  const suggestions = current ? SAMPLE_EDITS : SAMPLES.map((s) => s.prompt);
  const ai = config?.ai ?? null;
  const canSend = !busy && prompt.trim() !== "";

  const loadConfig = async () => {
    const c = (await (await fetch("/api/config")).json()) as ConfigResponse;
    setConfig(c);
    return c;
  };

  useEffect(() => {
    loadConfig()
      .then((c) => {
        if (c.ai) setMode("ai");
      })
      .catch(() => setError("連不上後端，請確認 npm run dev 還在執行。"));
  }, []);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setError(e instanceof TypeError ? "連不上後端，請確認 npm run dev 還在執行。" : (e as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function show(version: Version, scrollToTop: boolean) {
    await editor.current!.apply(await draftToDocx(version.draft), scrollToTop);
    setCurrentId(version.id);
    setEdited(false);
  }

  const send = (previous: Draft | null) =>
    run(async () => {
      request.current = new AbortController();
      const response = await callApi({ mode, prompt, previous }, request.current.signal).finally(() => {
        // 失敗或取消也會扣次數，所以不論結果都重新讀取。
        if (mode === "ai") loadConfig().catch(() => {});
      });
      const version = { id: versions.length + 1, prompt, response, ...checkDraft(response.draft) };
      await show(version, previous === null);
      setVersions((all) => [...all, version]);
      setPrompt("");
    });

  const save = () => run(async () => download(await editor.current!.save(), current?.draft.title ?? "文件"));

  return (
    <div className="app">
      <aside className="panel">
        <h1>AI Word Playground</h1>

        <div className="segmented" role="group" aria-label="產生方式">
          <button aria-pressed={mode === "sample"} onClick={() => setMode("sample")}>範例模式</button>
          <button aria-pressed={mode === "ai"} disabled={!ai} onClick={() => setMode("ai")}>真正的 AI</button>
        </div>
        <p className="hint">
          {mode === "ai"
            ? `使用 ${ai?.model}，今天還能用 ${ai?.remaining} 次（每日上限 ${ai?.dailyLimit} 次）。`
            : config && !ai
              ? "使用預先寫好的內容，不會產生費用。在 .env 填入金鑰後，就能使用真正的 AI。"
              : "使用預先寫好的內容，不會產生費用。"}
        </p>
        {mode === "ai" && (
          <p className="notice">
            {ai?.provider === "gemini"
              ? "Gemini 免費方案的內容會被 Google 用來改進產品，也可能由人工審閱。請只輸入虛構內容。"
              : "每次送出都會產生 API 費用。"}
          </p>
        )}

        <label htmlFor="prompt">{current ? "想怎麼修改？" : "想做什麼文件？"}</label>
        <textarea
          id="prompt"
          rows={4}
          maxLength={MAX_PROMPT}
          value={prompt}
          placeholder={suggestions[0]}
          onChange={(e) => setPrompt(e.target.value)}
        />
        <div className="chips">
          {suggestions.map((s) => (
            <button key={s} onClick={() => setPrompt(s)}>{s}</button>
          ))}
        </div>

        {current && edited && (
          <p className="notice">Word 內容已和第 {current.id} 版草稿不同。再次送出會以草稿為準，蓋掉手動修改；之後可以按復原找回來。</p>
        )}
        <div className="actions">
          {current && (
            <button className="primary" disabled={!canSend} onClick={() => send(current.draft)}>修改這份文件</button>
          )}
          <button className={current ? "" : "primary"} disabled={!canSend} onClick={() => send(null)}>
            {current ? "產生新文件" : "產生文件"}
          </button>
          {busy && <button onClick={() => request.current?.abort()}>取消</button>}
        </div>
        <p role="status" className="hint">{busy ? "處理中…" : ""}</p>
        {error && <p role="alert" className="error">{error}</p>}

        {versions.length > 0 && (
          <section>
            <h2>版本</h2>
            <ol className="versions">
              {versions.toReversed().map((v) => (
                <li key={v.id}>
                  <button aria-current={v.id === currentId} disabled={busy} onClick={() => run(() => show(v, true))}>
                    <strong>第 {v.id} 版</strong> {v.prompt}
                  </button>
                  {v.response.note && <p className="notice">{v.response.note}</p>}
                  {v.warnings.map((w) => <p key={w} className="notice">{w}</p>)}
                  {v.response.usage && (
                    <p className="hint">
                      輸入 {v.response.usage.inputTokens.toLocaleString()}、輸出 {v.response.usage.outputTokens.toLocaleString()} tokens
                      {v.response.usage.costUsd !== null && `，約 US$${v.response.usage.costUsd.toFixed(4)}`}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}
      </aside>

      <main>
        <div className="bar">
          <div className="segmented" role="group" aria-label="檢視">
            <button aria-pressed={tab === "word"} onClick={() => setTab("word")}>Word</button>
            <button aria-pressed={tab === "json"} onClick={() => setTab("json")}>AI 原始輸出</button>
          </div>
          <button disabled={busy || !current} onClick={save}>下載 .docx</button>
        </div>
        {/* 切換分頁時只隱藏編輯器，不移除，才不會失去編輯內容。 */}
        <div className="stage" style={{ visibility: tab === "word" ? "visible" : "hidden" }}>
          <WordEditor ref={editor} title={current?.draft.title ?? "未命名文件"} onUserEdit={() => setEdited(true)} />
        </div>
        {tab === "json" && (
          <pre className="json" tabIndex={0}>
            {current ? JSON.stringify(current.response.draft, null, 2) : "產生文件後，這裡會顯示 AI 回傳的 JSON。"}
          </pre>
        )}
      </main>
    </div>
  );
}
