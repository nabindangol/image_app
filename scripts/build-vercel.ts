// Produces .vercel/output (Vercel Build Output API v3) after `pnpm build`:
//   static/                          the built app from dist/
//   functions/api/generate.func/     server/vercel.ts bundled into one plain-JS file
//   config.json                      security headers + asset caching
// Vercel deploys this directory as-is, so its own TypeScript handling never runs.

import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { build } from "vite";
import { SECURITY_HEADERS } from "../server/security-headers.ts";

const OUT = ".vercel/output";
const FUNCTION_DIR = `${OUT}/functions/api/generate.func`;

if (!existsSync("dist/index.html")) throw new Error("dist/ not found. Run `pnpm build` first.");

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await cp("dist", `${OUT}/static`, { recursive: true });

await build({
  configFile: false,
  logLevel: "warn",
  ssr: { noExternal: true }, // bundle everything; only node: built-ins stay external
  build: {
    ssr: "server/vercel.ts",
    outDir: FUNCTION_DIR,
    emptyOutDir: true,
    target: "node22",
    minify: false,
    rollupOptions: { output: { format: "es", entryFileNames: "index.mjs" } },
  },
});

await writeFile(
  `${FUNCTION_DIR}/.vc-config.json`,
  JSON.stringify(
    {
      runtime: "nodejs22.x",
      handler: "index.mjs",
      launcherType: "Nodejs",
      shouldAddHelpers: false, // keep the raw request stream; the handler parses multipart itself
      maxDuration: 150, // n8n timeout is 125 s
    },
    null,
    2,
  ),
);

await writeFile(
  `${OUT}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: "/(.*)", headers: SECURITY_HEADERS, continue: true },
        {
          src: "/assets/(.*)",
          headers: { "Cache-Control": "public, max-age=31536000, immutable" },
          continue: true,
        },
        { handle: "filesystem" },
      ],
    },
    null,
    2,
  ),
);

console.log(`Vercel output written to ${OUT}`);
