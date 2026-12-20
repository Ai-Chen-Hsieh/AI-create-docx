# AI Word Playground

輸入一句話，由 AI 產生 Word 文件，再用 [docx-editor](https://www.docx-editor.dev) 直接編輯和下載。

```bash
npm install
npm run dev        # 開啟 http://localhost:5180
npm test           # 測試，不會呼叫真正的 AI
npm run typecheck
```

## 範例模式與真正的 AI

沒有金鑰時只能用**範例模式**：內容是預先寫好的，只認得畫面上的三種文件和三種修改說法，不會產生費用。

要用真正的 AI，請把 `.env.example` 複製成 `.env`，填入其中一個金鑰後重新啟動。金鑰只留在後端。

| 供應商 | 設定 | 費用 |
|---|---|---|
| Gemini | `GEMINI_API_KEY`（[建立金鑰](https://aistudio.google.com/api-keys)） | 專案沒有啟用付費就免費 |
| Claude | `ANTHROPIC_API_KEY` | 依用量收費，畫面會顯示估計費用 |

- **Gemini 免費方案的內容會被 Google 用來改進產品，也可能由人工審閱**，只能輸入虛構內容。
- 兩個金鑰都有時使用 Gemini，可以用 `PROVIDER=claude` 改掉。
- 每天最多呼叫 20 次，所有使用者合計，失敗和取消也會算。用 `DAILY_LIMIT` 調整；次數記在 `data/usage.json`。
- Gemini 自己的免費上限可以在 [AI Studio](https://aistudio.google.com/rate-limit) 查看，有可能比 20 次更早用完。

## 運作方式

```
需求 → server/generate.ts  AI 產生符合格式的草稿（JSON）
     → shared/draft.ts     檢查格數、選項等問題並修補
     → shared/to-docx.ts   程式把草稿轉成 Word 檔
     → src/WordEditor.tsx  放進編輯器，留下一個可復原的步驟
```

## 建議的練習順序

1. 產生一份文件，切到「AI 原始輸出」，對照 JSON 和 Word。
2. 在 `shared/to-docx.ts` 改標題顏色或欄寬。存檔後點左側的版本就會重新轉檔，不必重新呼叫 AI。
3. 在 `shared/draft.ts` 加一種新區塊，例如「簽名欄」，再到 `to-docx.ts` 補上畫法。TypeScript 會指出漏掉的地方。
4. 填入金鑰，修改 `server/generate.ts` 的 `INSTRUCTIONS`，比較輸出有什麼不同。

`src/` 和 `to-docx.ts` 存檔後會自動更新；改了 `server/`、`draft.ts` 或 `.env` 之後，要重新執行 `npm run dev`。

## 已知限制

- AI 每次都會重寫整份草稿，所以再次送出會蓋掉在 Word 裡的手動修改（可以復原）。只改局部需要 `@docx-editor.dev/editor-api`，它是商業授權，免費範圍只限內部非正式環境評估。
- 版本紀錄只存在畫面上，重新整理就會消失。
- 中文字型可能從 Google Fonts 下載，離線時會改用電腦裡的字型。
- 編輯器選單是英文，套件沒有內建繁體中文。
- 這是本機練習用的工具，沒有登入，也不能分別限制每個人的次數，不要直接放到網路上。
