// POST /api/generate: validates the upload, forwards it to the n8n webhook, and
// returns the generated image. This is the only code that knows the webhook URL;
// it runs inside the Vite dev/preview server and the production server (server/index.ts).
// Callers must be signed in and have paid: the Supabase access token and the caller's
// purchases row are checked before anything else runs.

import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { EXTENSIONS, MAX_FILE_BYTES, sniffImageType, type ImageType } from "../shared/images.ts";

export interface GenerateConfig {
  webhookUrl: string;
  webhookSecret: string | undefined;
  trustProxy: boolean;
  /** Supabase project URL and publishable key, used to check the caller's session. */
  supabaseUrl: string;
  supabaseKey: string;
}

const FIELDS = ["image1", "image2"] as const;
const MAX_REQUEST_BYTES = FIELDS.length * MAX_FILE_BYTES + 1024 * 1024; // files + multipart overhead
const MAX_RESPONSE_BYTES = 25 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 125_000; // the browser gives up at 130 s, so it sees our 504 first
const RATE_LIMIT = 10; // generations per client IP per window
const RATE_WINDOW_MS = 15 * 60_000;
const MAX_CONCURRENT = 3; // generations in flight across all clients
const SECRET_HEADER = "X-Webhook-Secret";
const AUTH_TIMEOUT_MS = 10_000; // Supabase session check

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Reads a required https URL from env (http is allowed only for localhost test servers). */
export function readHttpsUrl(env: Record<string, string | undefined>, name: string): URL {
  const raw = env[name];
  if (!raw) throw new Error(`${name} is not set. Copy .env.example to .env and fill it in.`);
  const url = new URL(raw);
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !isLocal) throw new Error(`${name} must use https.`);
  return url;
}

export function readGenerateConfig(env: Record<string, string | undefined>): GenerateConfig {
  const url = readHttpsUrl(env, "N8N_WEBHOOK_URL");
  const supabaseUrl = readHttpsUrl(env, "VITE_SUPABASE_URL").origin;
  const supabaseKey = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseKey) {
    throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY is not set. Copy .env.example to .env and fill it in.");
  }
  const webhookSecret = env.N8N_WEBHOOK_SECRET || undefined;
  if (!webhookSecret) {
    console.warn(
      `[generate] N8N_WEBHOOK_SECRET is not set: the webhook is called without the ${SECRET_HEADER} header.`,
    );
  }
  return {
    webhookUrl: url.href,
    webhookSecret,
    trustProxy: env.TRUST_PROXY === "1",
    supabaseUrl,
    supabaseKey,
  };
}

export function createGenerateHandler(config: GenerateConfig) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  let active = 0;

  function clientIp(req: IncomingMessage): string {
    if (config.trustProxy) {
      // With one reverse proxy in front, its appended (last) entry is the real client.
      const header = req.headers["x-forwarded-for"];
      const last = (Array.isArray(header) ? header.join(",") : (header ?? ""))
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .at(-1);
      if (last) return last;
    }
    return req.socket.remoteAddress ?? "unknown";
  }

  function allowRequest(ip: string): boolean {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
    const entry = hits.get(ip);
    if (!entry) {
      hits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
      return true;
    }
    if (entry.count >= RATE_LIMIT) return false;
    entry.count++;
    return true;
  }

  /** GET from Supabase as the caller (publishable key + their token); network failure → 503. */
  async function supabaseGet(path: string, token: string): Promise<Response> {
    try {
      return await fetch(`${config.supabaseUrl}${path}`, {
        headers: { apikey: config.supabaseKey, Authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
      });
    } catch (err) {
      console.error(`[generate] Supabase unreachable (${path}):`, err);
      throw new HttpError(503, "The sign-in service is unavailable. Please try again.");
    }
  }

  /**
   * Rejects the request unless it carries a live Supabase session (checked with Supabase itself)
   * for a user who has paid. The purchases row is read with the user's own token, so RLS applies;
   * only the stripe-webhook edge function writes that table.
   */
  async function verifyPaidUser(req: IncomingMessage): Promise<void> {
    const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "");
    if (!match) throw new HttpError(401, "Please sign in to generate images.");
    const token = match[1];

    const userResponse = await supabaseGet("/auth/v1/user", token);
    if (userResponse.status === 401 || userResponse.status === 403) {
      await userResponse.body?.cancel();
      throw new HttpError(401, "Your session has expired. Please sign in again.");
    }
    const user = userResponse.ok ? ((await userResponse.json().catch(() => null)) as { id?: unknown } | null) : null;
    if (!user || typeof user.id !== "string") {
      await userResponse.body?.cancel().catch(() => {});
      console.error(`[generate] Supabase auth HTTP ${userResponse.status}`);
      throw new HttpError(503, "The sign-in service is unavailable. Please try again.");
    }

    const purchaseResponse = await supabaseGet(
      `/rest/v1/purchases?select=user_id&user_id=eq.${encodeURIComponent(user.id)}`,
      token,
    );
    const rows = purchaseResponse.ok ? await purchaseResponse.json().catch(() => null) : null;
    if (!Array.isArray(rows)) {
      await purchaseResponse.body?.cancel().catch(() => {});
      console.error(`[generate] Supabase purchases HTTP ${purchaseResponse.status}`);
      throw new HttpError(503, "The payment check is unavailable. Please try again.");
    }
    if (rows.length === 0) {
      throw new HttpError(402, "Payment required. Please complete checkout to start generating.");
    }
  }

  async function callWebhook(files: File[], signal: AbortSignal) {
    const body = new FormData();
    FIELDS.forEach((name, i) => body.append(name, files[i]));
    const headers: Record<string, string> = {};
    if (config.webhookSecret) headers[SECRET_HEADER] = config.webhookSecret;

    const timeout = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
    let upstream: Response;
    try {
      upstream = await fetch(config.webhookUrl, {
        method: "POST",
        body,
        headers,
        redirect: "error",
        signal: AbortSignal.any([signal, timeout]),
      });
    } catch (err) {
      if (timeout.aborted) throw new HttpError(504, "The image service timed out. Please try again.");
      if (signal.aborted) throw err; // client went away; nothing to answer
      console.error("[generate] webhook unreachable:", err);
      throw new HttpError(502, "Could not reach the image service. Please try again.");
    }

    if (!upstream.ok) {
      const detail = (await upstream.text().catch(() => "")).slice(0, 500);
      console.error(`[generate] webhook HTTP ${upstream.status}: ${detail}`);
      throw new HttpError(502, "The image service returned an error. Please try again.");
    }

    const bytes = await readCapped(upstream.body, MAX_RESPONSE_BYTES);
    const type = sniffImageType(bytes);
    if (!type) {
      const preview = new TextDecoder().decode(bytes.subarray(0, 300));
      console.error(`[generate] webhook returned a non-image (${bytes.length} bytes): ${preview}`);
      throw new HttpError(502, "The image service did not return an image.");
    }
    return { bytes, type };
  }

  return async function handleGenerate(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
      if (!allowRequest(clientIp(req))) {
        throw new HttpError(429, "Too many requests. Please wait a few minutes and try again.");
      }
      await verifyPaidUser(req);
      if (active >= MAX_CONCURRENT) {
        throw new HttpError(503, "The server is busy. Please try again shortly.");
      }

      active++;
      try {
        const files = await readUpload(req);
        const clientGone = new AbortController();
        res.on("close", () => {
          if (!res.writableEnded) clientGone.abort();
        });
        const image = await callWebhook(files, clientGone.signal);
        res.writeHead(200, {
          "Content-Type": image.type,
          "Content-Length": image.bytes.byteLength,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        res.end(image.bytes);
      } finally {
        active--;
      }
    } catch (err) {
      sendError(res, err);
    }
  };
}

/** Parse and strictly validate the multipart upload; returns re-built files safe to forward. */
async function readUpload(req: IncomingMessage): Promise<File[]> {
  const contentType = req.headers["content-type"] ?? "";
  if (!contentType.startsWith("multipart/form-data")) {
    throw new HttpError(415, "Expected a multipart/form-data upload.");
  }
  const length = Number(req.headers["content-length"]);
  if (!Number.isFinite(length) || length <= 0) throw new HttpError(411, "Content-Length is required.");
  if (length > MAX_REQUEST_BYTES) throw new HttpError(413, "Upload is too large.");

  let form: FormData;
  try {
    // Node caps the body at Content-Length, which was checked above.
    form = await new Request("http://localhost/", {
      method: "POST",
      headers: { "content-type": contentType },
      body: Readable.toWeb(req) as unknown as ReadableStream<Uint8Array>,
      duplex: "half",
    } as RequestInit).formData();
  } catch {
    throw new HttpError(400, "Malformed upload.");
  }

  const files: File[] = [];
  for (const name of FIELDS) {
    const value = form.get(name);
    if (!(value instanceof File)) throw new HttpError(400, `${name} is missing.`);
    if (value.size === 0) throw new HttpError(400, `${name} is empty.`);
    if (value.size > MAX_FILE_BYTES) throw new HttpError(413, `${name} is larger than 10 MB.`);
    const bytes = new Uint8Array(await value.arrayBuffer());
    const type: ImageType | null = sniffImageType(bytes);
    if (!type) throw new HttpError(415, `${name} must be a JPEG, PNG or WebP image.`);
    // Fresh file: verified type, no client-controlled file name.
    files.push(new File([bytes], `${name}.${EXTENSIONS[type]}`, { type }));
  }
  return files;
}

async function readCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<Uint8Array> {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new HttpError(502, "The generated image is too large.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function sendError(res: ServerResponse, err: unknown): void {
  if (res.headersSent || res.destroyed) {
    res.destroy();
    return;
  }
  if (!(err instanceof HttpError)) console.error("[generate] unexpected error:", err);
  const status = err instanceof HttpError ? err.status : 500;
  const message = err instanceof HttpError ? err.message : "Unexpected server error.";
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    Connection: "close", // the request body may be unread
  });
  res.end(JSON.stringify({ error: message }));
}
