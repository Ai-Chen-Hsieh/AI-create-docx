/** AI 的輸出格式。AI 只決定內容，Word 的樣式由 to-docx.ts 負責。 */
import { z } from "zod";

// 用 z.union 而不是 z.discriminatedUnion：前者會轉成 anyOf，各家模型的支援度較好。
export const BlockSchema = z.union([
  z.object({
    type: z.literal("heading"),
    level: z.union([z.literal(1), z.literal(2)]),
    text: z.string(),
  }),
  z.object({ type: z.literal("paragraph"), text: z.string() }),
  z.object({ type: z.literal("list"), ordered: z.boolean(), items: z.array(z.string()) }),
  z.object({
    type: z.literal("fields").describe("給使用者填寫的欄位"),
    items: z.array(
      z.object({
        label: z.string(),
        kind: z.enum(["text", "textarea", "date", "checkbox"]),
        options: z.array(z.string()).nullable().describe("只有 checkbox 需要，其他類型填 null"),
      }),
    ),
  }),
  z.object({
    type: z.literal("table"),
    headers: z.array(z.string()),
    rows: z.array(z.array(z.string())).describe("每列的格數要和 headers 相同，留白填空字串"),
  }),
]);

export const DraftSchema = z.object({ title: z.string(), blocks: z.array(BlockSchema) });

export type Block = z.infer<typeof BlockSchema>;
export type Draft = z.infer<typeof DraftSchema>;

/** 格式正確不代表內容合理，所以另外檢查，並把小問題修好。 */
export function checkDraft(draft: Draft): { draft: Draft; warnings: string[] } {
  const warnings: string[] = [];
  if (!draft.title.trim()) warnings.push("文件沒有標題");
  if (draft.blocks.length === 0) warnings.push("文件沒有內容");

  const blocks = draft.blocks.map((block, i): Block => {
    const where = `第 ${i + 1} 個區塊`;
    if (block.type === "table") {
      const width = Math.max(1, block.headers.length, ...block.rows.map((r) => r.length));
      const fit = (cells: string[]) => [...cells, ...Array<string>(width - cells.length).fill("")];
      if (block.headers.length !== width || block.rows.some((r) => r.length !== width)) {
        warnings.push(`${where}的表格每列格數不同，已補上空白格`);
      }
      return { ...block, headers: fit(block.headers), rows: block.rows.map(fit) };
    }
    if (block.type === "fields") {
      const items = block.items.map((f) => {
        if (f.kind !== "checkbox" || f.options?.length) return f;
        warnings.push(`「${f.label}」是勾選欄位但沒有選項，已改成文字欄位`);
        return { ...f, kind: "text" as const, options: null };
      });
      const labels = items.map((f) => f.label);
      const repeated = [...new Set(labels.filter((l, n) => labels.indexOf(l) !== n))];
      if (repeated.length) warnings.push(`${where}有重複的欄位：${repeated.join("、")}`);
      return { ...block, items };
    }
    return block;
  });
  return { draft: { ...draft, blocks }, warnings };
}
