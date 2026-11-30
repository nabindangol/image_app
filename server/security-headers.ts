// Response headers for every page and asset. Used by the Node server (server/index.ts)
// and written into Vercel's routing config (scripts/build-vercel.ts).
// The browser talks to Supabase Auth directly, so its origin is allowed in connect-src.

export function securityHeaders(supabaseOrigin: string): Record<string, string> {
  return {
    "Content-Security-Policy": [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' blob: data:",
      "font-src 'self' data:",
      `connect-src 'self' ${supabaseOrigin}`,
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
}
