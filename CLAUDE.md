# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

"Virtual Try-On" (Vite + React 19 + TypeScript 7 + Tailwind v4 + lucide-react + Supabase Auth, plus a small Node server). Users sign in with email and password through Supabase (project `hrclhheibrdoqyzvyhpr`). The user uploads `image1` (a person) and `image2` (an item). The browser POSTs them to the app's own `/api/generate`, which forwards them to an n8n webhook and returns the generated image.

This folder is its own git repo. The parent directory's `CLAUDE.md` is about an unrelated book manuscript and does not apply here.

## Commands

Use **pnpm**. The machine's global npm is broken (`Class extends value undefined is not a constructor or null`).

```sh
pnpm install
pnpm dev       # Vite dev server; /api/generate is mounted by a plugin in vite.config.ts
pnpm build     # tsc --noEmit (covers src/, server/, shared/) then vite build
pnpm start     # node server/index.ts: serves dist/ + /api/generate (needs a build first)
pnpm build:vercel  # build, then scripts/build-vercel.ts writes .vercel/output (what Vercel deploys)
```

`dev`, `preview` and `start` all fail at startup unless `.env` sets `N8N_WEBHOOK_URL`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Copy `.env.example`. `build:vercel` also needs `VITE_SUPABASE_URL` (for the CSP).

There is no linter and no test suite. `pnpm build` is the correctness check. Node (22.18+, developed on 24) runs `server/*.ts` directly through type stripping, so server code must use erasable syntax only (no enums, no parameter properties); `erasableSyntaxOnly` in tsconfig enforces this. Relative imports in server and shared code use explicit `.ts` extensions.

## Architecture

**Trust boundary.** `server/generate.ts` is the only code that knows the webhook URL. It reads `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET`, `TRUST_PROXY`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from the environment. The same `createGenerateHandler` runs in three places:
- the Vite dev and preview servers, through the `generateApi` plugin in `vite.config.ts`, which loads `.env` with `loadEnv(mode, cwd, "")`;
- the production server, `server/index.ts`, which loads `.env` with `process.loadEnvFile`;
- Vercel, through `server/vercel.ts`, which reads Vercel's project env vars at runtime, forces `TRUST_PROXY`, and builds its config lazily so a missing variable returns a 500 JSON error instead of crashing.

**Vercel deployment.** `vercel.json` sets the build command to `build:vercel`. Then `scripts/build-vercel.ts` writes Build Output API v3 into `.vercel/output` (git-ignored):
- `static/`, copied from `dist/`;
- `functions/api/generate.func/index.mjs`, which is `server/vercel.ts` bundled by Vite into one plain-JS file with only `node:` imports;
- `.vc-config.json`, with `shouldAddHelpers: false` so the raw request stream reaches our multipart parser, and `maxDuration` 150;
- `config.json`, which carries the headers from `securityHeaders()` in `server/security-headers.ts` (shared with `server/index.ts`).

Vercel env vars: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are needed at build time (Vite inlines them, and the CSP uses the URL), so a missing URL fails the build with `VITE_SUPABASE_URL is not set` — that is intended, not a bug. They must not be marked Sensitive (the build can't read those). The n8n vars are runtime only. Vercel reads vars when a build starts, so changes need a redeploy. The README's "Deploying to Vercel" table is the user-facing list; keep it in sync.

Don't add an `api/` folder. Vercel's `@vercel/node` TypeScript pipeline fails on our `.ts` import specifiers and TypeScript 7.

**Vercel limits.** Vercel caps request and response bodies at 4.5 MB. That is why `src/prepareImage.ts` re-encodes every upload in the browser, called from `generateImage` in `src/api.ts`. Each image is capped at 2048 px and 2 MB, using JPEG, or WebP when the image has transparency. Re-encoding also applies EXIF rotation and strips GPS and other metadata. Keep that step for every deploy target.

Never expose the n8n variables as `VITE_*`, because Vite embeds `VITE_*` values in the public bundle. The two `VITE_SUPABASE_*` values are the exception: they are public by design (project URL and publishable key). Never put a Supabase secret or service-role key anywhere in this app. After building, `grep -r n8n dist/` should find nothing.

**What the handler enforces.**
- POST only.
- A per-IP rate limit, then a signed-in user: the `Authorization: Bearer` access token is checked with Supabase (`GET /auth/v1/user`, 10 s timeout). Missing or rejected → 401; Supabase unreachable → 503.
- A cap on concurrent requests.
- A multipart body with a `Content-Length` header and a size cap.
- Exactly the fields `image1` and `image2`. Each must be at most 10 MB and identified by its bytes as JPEG, PNG or WebP. Each is re-packed as a new `File` with a generated name before forwarding.
- The optional secret is sent as the `X-Webhook-Secret` header.
- The webhook's response must be a real raster image by its bytes, at most 25 MB. SVG is rejected because a blob URL of an SVG on this origin could run script.
- Upstream errors are logged on the server, and the client only gets a generic `{error}` JSON message.
- Timeouts are layered: the server gives up on n8n at 125 s and the client at 130 s, so the server's 504 reaches the client first.

The limits (rate, concurrency, sizes, timeouts) are constants at the top of `server/generate.ts` and in `shared/images.ts`. The README's "Limits and errors" table mirrors them, so update both together.

**Outstanding security steps (owned by the user).**
- The original webhook URL is in commit `6526189`, so it should be rotated in n8n. Don't rewrite history for it.
- `N8N_WEBHOOK_SECRET` is not set yet, which needs Header Auth configured on the n8n Webhook node.
- Supabase dashboard: Site URL set to the Vercel URL, `http://localhost:5173` in Redirect URLs, Confirm email kept on, and custom SMTP before real users sign up.

The README's "Deployment checklist" tracks these. Update it when one is done.

**Payments.** Access costs a one-off £9.99 through a Stripe Payment Link (`VITE_STRIPE_PAYMENT_LINK`, which is public). `src/components/PaidAccess.tsx` wraps `TryOn`. It reads the user's `public.purchases` row with the Supabase client. Without a row it shows the paywall, whose link carries `client_reference_id=<user id>` and `prefilled_email`. On return (`?checkout=success`) it polls for up to 30 s. The server enforces the same rule: `verifyPaidUser` in `server/generate.ts` reads `/rest/v1/purchases` with the user's own token and answers 402 when there is no row. Only the Supabase Edge Function `stripe-webhook` (`supabase/functions/`, Deno, outside tsconfig, deployed with verify_jwt off) writes `purchases`, using the built-in service-role key after verifying the Stripe signature and checking the Payment Link id (secrets `STRIPE_WEBHOOK_SECRET` and `STRIPE_PAYMENT_LINK_ID`). RLS on `purchases` allows select of a user's own row to `authenticated` only. This project doesn't auto-grant table privileges, so new tables need an explicit `grant`. The Stripe account in the MCP is test mode only; the README's "Payments" section lists the object ids. A real checkout charges a card, so in test mode use `4242 4242 4242 4242`.

**Shared rules.** `shared/images.ts` (accepted types, the 10 MB limit, byte sniffing, file extensions) is imported by both the client and the server. The client's checks in `validateFile` and `UploadSlot` are only for user experience; the server's checks are the ones that are enforced.

**Auth.** `src/supabase.ts` holds the client. `App` reads the session (`getSession` + `onAuthStateChange`) and shows `AuthForm` until there is one, then `TryOn`; signing out unmounts `TryOn`, which clears the uploads. Sign-up passes `emailRedirectTo: location.origin`. `server/security-headers.ts` exports `securityHeaders(supabaseOrigin)`, which adds that origin to `connect-src`.

**Client.** `App` → `TryOn` → `generateImage()` in `src/api.ts` → `GENERATE_URL` (`/api/generate`) with the session's access token as `Authorization: Bearer`. Never set `Content-Type` on the fetch. The server's `{error}` text is shown to the user as-is, and an aborted request or a `TypeError` shows a fixed network/timeout message. Errors never clear the uploaded inputs.

**Object URLs.** State holds `File` and `Blob` objects only. The `useObjectUrl` hook in `App.tsx` derives each URL and revokes it when its input changes or the page unmounts.

## Styling

- Tailwind v4 through `@tailwindcss/vite`, with theme tokens in `@theme` in `src/index.css`.
- The Jost font is self-hosted through `@fontsource/jost`, imported in `main.tsx`. The production Content-Security-Policy (`server/security-headers.ts`) allows only `'self'` plus the Supabase origin for `connect-src`, so don't add CDN fonts, scripts or inline scripts and styles.
- The design reference `Screenshot 2026-11-28 191915.png` is a real retailer's (Rinascente) page. Copy its visual language but never its name, logo or navigation, and keep the screenshot out of commits.

## Verifying changes

- A real POST to n8n runs the user's AI workflow, which may cost credits. Don't send one without asking. A real sign-up creates a Supabase user and sends an email; ask first too.
- To test the handler end to end, point `createGenerateHandler(readGenerateConfig({ N8N_WEBHOOK_URL: "http://127.0.0.1:<port>/...", VITE_SUPABASE_URL: "http://127.0.0.1:<port>", VITE_SUPABASE_PUBLISHABLE_KEY: "x" }))` at a local fake webhook and a fake `/auth/v1/user` (200 for a good token, 401 otherwise) (http is allowed only for localhost). When importing it from a script outside the repo on Windows, use a `file:///` URL with `%20` for the space in the folder name.
- To check routing against the real `.env` safely, send a GET to `/api/generate`. It should return 405 from our handler and never reach n8n.
- For visual checks, headless Edge works:
  `"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --window-size=1440,1300 --virtual-time-budget=4000 --screenshot=<out.png> http://localhost:<port>/`.
  Widths below about 500px get clamped and the image cropped.
