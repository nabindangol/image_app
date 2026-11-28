/** Same-origin endpoint; the server forwards to n8n (see server/generate.ts). */
export const GENERATE_URL = "/api/generate";

/** Slightly longer than the server's upstream timeout, so its 504 arrives first. */
export const TIMEOUT_MS = 130_000;
