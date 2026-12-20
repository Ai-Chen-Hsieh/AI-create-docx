import { useEffect, useImperativeHandle, useRef, type Ref, type RefObject } from "react";
import { packagedFonts } from "@docx-editor.dev/fonts";
import { googleFonts } from "@docx-editor.dev/fonts/google";
import { createDocumentRefresh, DocxEditor, useDocxEditor, useFonts } from "@docx-editor.dev/react";
import "@docx-editor.dev/core/styles/editor.css";

type EditorInstance = ReturnType<typeof useDocxEditor>;

export interface WordEditorHandle {
  /** 把新的 Word 檔換進編輯器，並留下一個可復原的步驟。換成另一份文件時，捲回第一頁。 */
  apply(bytes: ArrayBuffer, scrollToTop: boolean): Promise<void>;
  save(): Promise<ArrayBuffer>;
}

interface Props {
  ref: Ref<WordEditorHandle>;
  title: string;
  /** 使用者自己改了內容（包含復原）。 */
  onUserEdit(): void;
}

/** 完整的編輯器物件只能在 <DocxEditor> 內部取得，所以用這個元件帶出來。 */
function EditorBridge({ target }: { target: RefObject<EditorInstance> }) {
  const editor = useDocxEditor();
  useEffect(() => {
    target.current = editor;
  }, [editor, target]);
  return null;
}

export function WordEditor({ ref, title, onUserEdit }: Props) {
  // 繁體中文字型由 Google Fonts 提供，第一次開啟時需要網路。
  const fonts = useFonts(packagedFonts(), googleFonts({ cjk: true }));
  const editorRef = useRef<EditorInstance>(null);

  useImperativeHandle(ref, () => ({
    async apply(bytes, scrollToTop) {
      const editor = editorRef.current;
      if (!editor) throw new Error("編輯器還沒準備好，請稍後再試。");
      const refresh = createDocumentRefresh(editor);
      const submission = await refresh.capture();
      try {
        let result = await refresh.applyUpdate({ submission, sequence: 1, bytes, mode: "edit" });
        // 少數差異無法當成編輯套用，改為重新載入（會失去復原紀錄）。
        if (!result.ok && result.code === "edit-unsupported") {
          result = await refresh.applyUpdate({ submission, sequence: 1, bytes });
        }
        if (!result.ok) throw new Error(`編輯器無法顯示新文件（${result.code}）`);
        if (scrollToTop) editor.scrollToPage(1);
      } finally {
        refresh.finish(submission);
      }
    },
    async save() {
      const bytes = await editorRef.current?.save();
      if (!bytes) throw new Error("編輯器還沒準備好，請稍後再試。");
      return bytes;
    },
  }), []);

  return (
    <DocxEditor
      document="blank"
      title={title}
      fonts={fonts}
      locale="zh-TW"
      mode="edit"
      onChange={(change) => {
        // 由 apply() 換進來的內容，source 是 refresh；其他都是使用者造成的。
        if (change.source !== "refresh" && change.source !== "recovery") onUserEdit();
      }}
    >
      <EditorBridge target={editorRef} />
    </DocxEditor>
  );
}
