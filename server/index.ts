// Production server: serves the built app from dist/ and handles POST /api/generate.
// Run with `pnpm start` (Node 24 runs this TypeScript directly). Build first with `pnpm build`.

import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sirv from "sirv";
import { createGenerateHandler, readGenerateConfig } from "./generate.ts";
import { securityHeaders } from "./security-headers.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const envFile = `${root}.env`;
if (existsSync(envFile)) process.loadEnvFile(envFile);

const distDir = `${root}dist`;
if (!existsSync(distDir)) {
  console.error("dist/ not found. Run `pnpm build` first.");
  process.exit(1);
}

const config = readGenerateConfig(process.env);
const handleGenerate = createGenerateHandler(config);
const SECURITY_HEADERS = securityHeaders(config.supabaseUrl);
const serveStatic = sirv(distDir, { etag: true });

const port = Number(process.env.PORT) || 3000;

createServer((req, res) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  const path = (req.url ?? "/").split("?")[0];
  if (path === "/api/generate") {
    void handleGenerate(req, res);
    return;
  }
  serveStatic(req, res, () => {
    res.statusCode = 404;
    res.end("Not found");
  });
}).listen(port, () => {
  console.log(`Virtual Try-On listening on http://localhost:${port}`);
});
