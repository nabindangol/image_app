// Vercel Function entry for POST /api/generate. scripts/build-vercel.ts bundles this
// into .vercel/output/functions/api/generate.func/index.mjs (Build Output API v3).
// Environment variables come from the Vercel project settings, not .env.

import type { IncomingMessage, ServerResponse } from "node:http";
import { createGenerateHandler, readGenerateConfig } from "./generate.ts";

let handleGenerate: ReturnType<typeof createGenerateHandler> | null = null;

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!handleGenerate) {
    try {
      // Vercel sets X-Forwarded-For to the real client IP, so it is safe to trust.
      handleGenerate = createGenerateHandler(
        readGenerateConfig({ ...process.env, TRUST_PROXY: "1" }),
      );
    } catch (err) {
      console.error("[generate] configuration error:", err);
      res.writeHead(500, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: "The server is not configured yet. Please try again later." }));
      return;
    }
  }
  await handleGenerate(req, res);
}
