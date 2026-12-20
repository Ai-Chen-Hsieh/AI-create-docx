/** 一個程式同時提供畫面（Vite）和 API，金鑰只留在這裡。 */
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { createServer as createVite } from "vite";
import { handleApi } from "./api.ts";
import { DailyLimit, parseLimit } from "./daily-limit.ts";
import { loadProvider } from "./provider.ts";

if (existsSync(".env")) process.loadEnvFile(".env");

function loadOptions() {
  try {
    const dailyLimit = new DailyLimit(parseLimit(process.env.DAILY_LIMIT), "data/usage.json");
    dailyLimit.remaining(); // 先確認次數紀錄讀得到
    return { provider: loadProvider(process.env), dailyLimit };
  } catch (e) {
    console.error(`設定錯誤：${(e as Error).message}`);
    process.exit(1);
  }
}
const options = loadOptions();
const port = Number(process.env.PORT) || 5180;

const server = createServer(async (req, res) => {
  if (!(await handleApi(req, res, options))) vite.middlewares(req, res);
});
const vite = await createVite({ server: { middlewareMode: true, hmr: { server } } });

server.on("error", (e: NodeJS.ErrnoException) => {
  console.error(e.code === "EADDRINUSE" ? `連接埠 ${port} 已被使用，請在 .env 換一個 PORT。` : e);
  process.exit(1);
});
server.listen(port, "127.0.0.1", () => {
  console.log(`\n  AI Word Playground：http://localhost:${port}`);
  console.log(`  ${options.provider ? `AI 模型：${options.provider.model}，每日上限 ${options.dailyLimit.limit} 次` : "還沒有設定金鑰，目前只能使用範例模式"}\n`);
});
