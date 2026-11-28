// Production server: serves the built app from dist/ and handles POST /api/generate.
// Run with `pnpm start` (Node 24 runs this TypeScript directly). Build first with `pnpm build`.

import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sirv from "sirv";
import { createGenerateHandler, readGenerateConfig } from "./generate.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const envFile = `${root}.env`;
if (existsSync(envFile)) process.loadEnvFile(envFile);

const distDir = `${root}dist`;
if (!existsSync(distDir)) {
  console.error("dist/ not found. Run `pnpm build` first.");
  process.exit(1);
}

const handleGenerate = createGenerateHandler(readGenerateConfig(process.env));
const serveStatic = sirv(distDir, { etag: true });

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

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
