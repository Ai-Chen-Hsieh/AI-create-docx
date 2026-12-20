/** 每日次數上限。次數存在檔案裡，所以重新啟動不會歸零。 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export class DailyLimit {
  constructor(
    readonly limit: number,
    private readonly file: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private today() {
    return this.now().toLocaleDateString("sv-SE"); // 本機時區的 YYYY-MM-DD
  }

  private used(): number {
    let text: string;
    try {
      text = readFileSync(this.file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return 0;
      throw e;
    }
    // 檔案壞掉時直接報錯，不要當成 0 次，否則上限會失效。
    const { date, count } = JSON.parse(text);
    if (typeof date !== "string" || !Number.isInteger(count)) throw new Error(`${this.file} 內容錯誤`);
    return date === this.today() ? count : 0;
  }

  remaining(): number {
    return Math.max(0, this.limit - this.used());
  }

  /** 呼叫 AI 前先扣一次；已達上限時回傳 false。全程同步，所以同時送出多個請求也不會超過。 */
  take(): boolean {
    const used = this.used();
    if (used >= this.limit) return false;
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify({ date: this.today(), count: used + 1 }));
    return true;
  }
}

export function parseLimit(value: string | undefined): number {
  if (!value?.trim()) return 20;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 0) throw new Error("DAILY_LIMIT 必須是 0 以上的整數");
  return limit;
}
