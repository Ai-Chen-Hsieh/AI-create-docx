/** 範例模式：用預先寫好的草稿代替 AI，不需要金鑰，也不會產生費用。 */
import type { Draft } from "./draft.ts";

export const SAMPLES: { prompt: string; keywords: string[]; draft: Draft }[] = [
  {
    prompt: "幫我做一份員工請假申請單，要有假別、請假期間和職務代理人",
    keywords: ["請假", "假別"],
    draft: {
      title: "員工請假申請單",
      blocks: [
        { type: "paragraph", text: "請於請假前三個工作天提出申請；病假可於返回工作後兩天內補件。" },
        { type: "heading", level: 1, text: "申請人資料" },
        {
          type: "fields",
          items: [
            { label: "姓名", kind: "text", options: null },
            { label: "部門", kind: "text", options: null },
            { label: "申請日期", kind: "date", options: null },
          ],
        },
        { type: "heading", level: 1, text: "請假內容" },
        {
          type: "fields",
          items: [
            { label: "假別", kind: "checkbox", options: ["特休", "事假", "病假", "其他"] },
            { label: "開始日期", kind: "date", options: null },
            { label: "結束日期", kind: "date", options: null },
            { label: "請假事由", kind: "textarea", options: null },
            { label: "職務代理人", kind: "text", options: null },
          ],
        },
        { type: "heading", level: 1, text: "簽核" },
        { type: "table", headers: ["申請人", "直屬主管", "人資"], rows: [["", "", ""]] },
      ],
    },
  },
  {
    prompt: "幫我做一份採購申請單，要有採購明細表格",
    keywords: ["採購", "請購"],
    draft: {
      title: "採購申請單",
      blocks: [
        {
          type: "fields",
          items: [
            { label: "申請部門", kind: "text", options: null },
            { label: "申請人", kind: "text", options: null },
            { label: "需求日期", kind: "date", options: null },
            { label: "採購類別", kind: "checkbox", options: ["設備", "軟體", "耗材"] },
          ],
        },
        { type: "heading", level: 1, text: "採購明細" },
        {
          type: "table",
          headers: ["品名", "數量", "單價", "小計"],
          rows: [["", "", "", ""], ["", "", "", ""], ["", "", "", ""]],
        },
        { type: "heading", level: 1, text: "注意事項" },
        { type: "list", ordered: true, items: ["單筆超過新臺幣 10 萬元，請附三家報價單。", "軟體採購請先會簽資訊部門。"] },
      ],
    },
  },
  {
    prompt: "幫我做一份專案會議紀錄，要有決議和待辦事項",
    keywords: ["會議", "紀錄"],
    draft: {
      title: "專案會議紀錄",
      blocks: [
        {
          type: "fields",
          items: [
            { label: "會議日期", kind: "date", options: null },
            { label: "主持人", kind: "text", options: null },
            { label: "出席人員", kind: "textarea", options: null },
          ],
        },
        { type: "heading", level: 1, text: "討論重點" },
        { type: "list", ordered: false, items: ["專案目前進度", "需要協助的事項", "下一階段的時程"] },
        { type: "heading", level: 1, text: "決議" },
        { type: "paragraph", text: "（請填寫會議決議）" },
        { type: "heading", level: 1, text: "待辦事項" },
        { type: "table", headers: ["事項", "負責人", "期限"], rows: [["", "", ""], ["", "", ""]] },
      ],
    },
  },
];

export const SAMPLE_EDITS = ["表格加一欄「備註」", "新增欄位「聯絡電話」", "標題改成「部門專用表單」"];

export function sampleGenerate(prompt: string): { draft: Draft; note: string | null } {
  const hit = SAMPLES.find((s) => s.keywords.some((k) => prompt.includes(k)));
  if (hit) return { draft: structuredClone(hit.draft), note: null };
  return {
    draft: structuredClone(SAMPLES[0]!.draft),
    note: "範例模式只有請假、採購、會議紀錄三種文件，這裡先顯示請假申請單。",
  };
}

/** 只認得 SAMPLE_EDITS 那三種說法；真正的理解要靠 AI。 */
export function sampleRevise(prompt: string, previous: Draft): { draft: Draft; note: string | null } {
  const draft = structuredClone(previous);
  const name = prompt.match(/[「"“]([^」"”]+)[」"”]/)?.[1]?.trim();
  const fail = (note: string) => ({ draft, note });

  if (name && /標題/.test(prompt)) {
    draft.title = name;
    return { draft, note: null };
  }
  if (name && /表格/.test(prompt) && /欄/.test(prompt)) {
    const table = draft.blocks.findLast((b) => b.type === "table");
    if (!table) return fail("這份文件沒有表格，所以沒有修改。");
    table.headers.push(name);
    table.rows.forEach((row) => row.push(""));
    return { draft, note: null };
  }
  if (name && /欄位/.test(prompt) && /加|增/.test(prompt)) {
    const fields = draft.blocks.find((b) => b.type === "fields");
    if (!fields) return fail("這份文件沒有填寫欄位，所以沒有修改。");
    fields.items.push({ label: name, kind: "text", options: null });
    return { draft, note: null };
  }
  return fail("範例模式只看得懂畫面上的三種修改說法，所以沒有修改。要自由描述，請改用真正的 AI。");
}
