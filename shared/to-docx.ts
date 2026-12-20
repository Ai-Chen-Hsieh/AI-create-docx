/** 把草稿轉成 Word 檔。同一份草稿一定得到同樣的版面，和 AI 無關。 */
import {
  AlignmentType, CheckBox, Document, HeadingLevel, LevelFormat, Packer, Paragraph,
  ShadingType, Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType,
} from "docx";
import type { Block, Draft } from "./draft.ts";

const PAGE_WIDTH = 9026; // A4 扣掉左右各 2.54 公分，單位是 1/20 點
const LABEL_WIDTH = 2400;
const BORDER = { style: "single", size: 4, color: "A3ABB5" } as const;
const BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };

function cell(children: Paragraph[], width: number, shaded = false) {
  return new TableCell({
    children,
    width: { size: width, type: WidthType.DXA },
    borders: BORDERS,
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 90, bottom: 90, left: 130, right: 130 },
    ...(shaded && { shading: { type: ShadingType.CLEAR, color: "auto", fill: "EDF1F5" } }),
  });
}

const line = (text: string, bold = false) => new Paragraph({ children: [new TextRun({ text, bold })] });

function table(widths: number[], rows: TableRow[]) {
  return new Table({ width: { size: PAGE_WIDTH, type: WidthType.DXA }, columnWidths: widths, rows });
}

const gap = () => new Paragraph({ spacing: { before: 0, after: 80 }, children: [] });

type Field = Extract<Block, { type: "fields" }>["items"][number];

function fieldInput(field: Field): Paragraph[] {
  switch (field.kind) {
    case "checkbox":
      return [
        new Paragraph({
          children: (field.options ?? []).flatMap((option) => [
            new CheckBox({ alias: option }),
            new TextRun(` ${option}　　`),
          ]),
        }),
      ];
    case "date":
      return [line("　　　年　　月　　日")];
    case "textarea":
      return [line(""), line(""), line("")];
    case "text":
      return [line("")];
  }
}

function render(block: Block, listInstance: number): (Paragraph | Table)[] {
  switch (block.type) {
    case "heading":
      return [
        new Paragraph({
          text: block.text,
          heading: block.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2,
        }),
      ];
    case "paragraph":
      return block.text.split("\n").map((text) => new Paragraph({ text, spacing: { after: 140 } }));
    case "list":
      return block.items.map(
        (text) =>
          new Paragraph({
            text,
            spacing: { after: 60 },
            numbering: { reference: block.ordered ? "ordered" : "bullet", level: 0, instance: listInstance },
          }),
      );
    case "fields":
      if (!block.items.length) return [];
      return [
        table(
          [LABEL_WIDTH, PAGE_WIDTH - LABEL_WIDTH],
          block.items.map(
            (f) =>
              new TableRow({
                cantSplit: true,
                children: [
                  cell([line(f.label, true)], LABEL_WIDTH, true),
                  cell(fieldInput(f), PAGE_WIDTH - LABEL_WIDTH),
                ],
              }),
          ),
        ),
        gap(),
      ];
    case "table": {
      const width = Math.floor(PAGE_WIDTH / block.headers.length);
      const row = (cells: string[], header: boolean) =>
        new TableRow({
          tableHeader: header,
          cantSplit: true,
          children: cells.map((text) => cell([line(text, header)], width, header)),
        });
      return [
        table(block.headers.map(() => width), [row(block.headers, true), ...block.rows.map((r) => row(r, false))]),
        gap(),
      ];
    }
  }
}

const FONT = { ascii: "Calibri", hAnsi: "Calibri", cs: "Calibri", eastAsia: "Microsoft JhengHei" };
const indent = { paragraph: { indent: { left: 480, hanging: 360 } } };

/** 請先用 checkDraft() 檢查過再傳進來。 */
export function draftToDocx(draft: Draft): Promise<ArrayBuffer> {
  const heading = (size: number, before: number) => ({
    run: { font: FONT, size, bold: true, color: "1F3A5F" },
    paragraph: { spacing: { before, after: 120 }, keepNext: true },
  });
  const doc = new Document({
    title: draft.title,
    creator: "AI Word Playground",
    styles: {
      default: {
        document: { run: { font: FONT, size: 22, language: { value: "en-US", eastAsia: "zh-TW" } } },
        title: {
          run: { font: FONT, size: 36, bold: true, color: "1F3A5F" },
          paragraph: { alignment: AlignmentType.CENTER, spacing: { after: 280 } },
        },
        heading1: heading(28, 280),
        heading2: heading(24, 200),
      },
    },
    numbering: {
      config: [
        {
          reference: "ordered",
          levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: indent }],
        },
        {
          reference: "bullet",
          levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: indent }],
        },
      ],
    },
    sections: [
      {
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
        children: [
          new Paragraph({ text: draft.title, heading: HeadingLevel.TITLE }),
          ...draft.blocks.flatMap((block, i) => render(block, i)),
        ],
      },
    ],
  });
  return Packer.toArrayBuffer(doc);
}
