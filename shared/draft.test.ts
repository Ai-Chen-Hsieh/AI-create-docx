import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { checkDraft, DraftSchema } from "./draft.ts";
import { SAMPLE_EDITS, SAMPLES, sampleGenerate, sampleRevise } from "./samples.ts";
import { draftToDocx } from "./to-docx.ts";
import JSZip from "jszip";

async function xmlOf(draft: Parameters<typeof draftToDocx>[0]) {
  const zip = await JSZip.loadAsync(await draftToDocx(draft));
  return zip.file("word/document.xml")!.async("string");
}

test("格式不含 oneOf，避免部分模型不支援", () => {
  assert.doesNotMatch(JSON.stringify(z.toJSONSchema(DraftSchema)), /"oneOf"/);
});

test("所有範例都符合格式、沒有警告，文字都有寫進 Word", async () => {
  for (const { prompt, draft } of SAMPLES) {
    assert.deepEqual(sampleGenerate(prompt), { draft, note: null });
    assert.deepEqual(checkDraft(DraftSchema.parse(draft)), { draft, warnings: [] });
    const xml = await xmlOf(draft);
    for (const block of draft.blocks) {
      const texts =
        block.type === "fields" ? block.items.flatMap((f) => [f.label, ...(f.options ?? [])])
        : block.type === "table" ? block.headers
        : block.type === "list" ? block.items
        : [block.text];
      for (const text of texts) assert.ok(xml.includes(text), `${draft.title} 缺少：${text}`);
    }
  }
});

test("勾選欄位是真正的 Word 勾選框", async () => {
  assert.equal((await xmlOf(SAMPLES[0]!.draft)).match(/<w14:checkbox>/g)?.length, 4);
});

test("修補格數不同的表格和沒有選項的勾選欄位", () => {
  const { draft, warnings } = checkDraft({
    title: "測試",
    blocks: [
      { type: "table", headers: ["甲"], rows: [["1", "2"], []] },
      { type: "fields", items: [{ label: "同意", kind: "checkbox", options: [] }] },
    ],
  });
  assert.equal(warnings.length, 2);
  assert.deepEqual(draft.blocks[0], { type: "table", headers: ["甲", ""], rows: [["1", "2"], ["", ""]] });
  assert.equal(draft.blocks[1]!.type === "fields" && draft.blocks[1]!.items[0]!.kind, "text");
});

test("空白草稿和空表格也能轉檔", async () => {
  await xmlOf({ title: "", blocks: [] });
  await xmlOf(checkDraft({ title: "空", blocks: [{ type: "table", headers: [], rows: [] }, { type: "fields", items: [] }] }).draft);
});

test("範例模式的三種修改都有效，而且不會動到原本的草稿", () => {
  const before = structuredClone(SAMPLES[1]!.draft);
  for (const edit of SAMPLE_EDITS) {
    const { draft, note } = sampleRevise(edit, before);
    assert.equal(note, null);
    assert.notDeepEqual(draft, before);
    assert.deepEqual(checkDraft(draft).warnings, []);
  }
  assert.deepEqual(before, SAMPLES[1]!.draft);
  assert.match(sampleRevise("寫得活潑一點", before).note ?? "", /沒有修改/);
});
