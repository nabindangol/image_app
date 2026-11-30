# Virtual Try-On

Upload a person photo (`image1`) and an item photo (`image2`), such as a hat or jacket, and get back
one image of the person wearing the item. Users sign in with email and password (Supabase Auth)
and pay a one-off £9.99 through a Stripe Payment Link before they can generate (see
[Payments](#payments)). The browser sends both photos to this app's own
`/api/generate` endpoint. The server validates them, forwards them to an n8n webhook, and returns
the image n8n generates. You can then view or download it.

## Requirements

- Node.js 22.18 or later (developed on 24). The server's TypeScript runs directly through Node's
  built-in type stripping, with no compile step.
- pnpm. The global npm on the development machine is currently broken
  (`Class extends value undefined is not a constructor or null`), so the commands below use pnpm.
  Reinstalling Node through nvm fixes npm.

## Setup

```sh
pnpm install
cp .env.example .env   # then fill in the values below
```

| Variable | Required | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | yes | Supabase project URL. Public: the browser uses it to sign in, and the server uses it to check sessions. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | yes | Supabase publishable key (`sb_publishable_…`). Public by design. |
| `VITE_STRIPE_PAYMENT_LINK` | yes | Stripe Payment Link URL (`https://buy.stripe.com/…`). Public by design. Without it the paywall says payments aren't configured. |
| `N8N_WEBHOOK_URL` | yes | The n8n webhook that generates the image. Must be https (http is allowed only for localhost). |
| `N8N_WEBHOOK_SECRET` | recommended | Sent as the `X-Webhook-Secret` header. See [Webhook authentication](#webhook-authentication). |
| `PORT` | no | Port for `pnpm start` (default `3000`). |
| `TRUST_PROXY` | no | Set to `1` when running behind exactly one reverse proxy, so rate limiting uses the client IP from `X-Forwarded-For`. |

The three `VITE_*` values are meant to be public and end up in the bundle. The others are
read only by server code and are never sent to the browser. **Never rename them to `VITE_*`**,
because Vite embeds `VITE_*` values in the public JavaScript bundle.

## Run

```sh
pnpm dev       # development server with /api/generate: http://localhost:5173
pnpm build     # type-check (client + server) and production bundle in dist/
pnpm preview   # serve the built bundle with /api/generate, for a quick check
pnpm start     # production server: dist/ + /api/generate on PORT (run pnpm build first)
pnpm build:vercel  # build + Vercel Build Output in .vercel/output (used by Vercel)
```

## Deploying to Vercel

`vercel.json` makes Vercel run `pnpm run build:vercel`. That script writes `.vercel/output` in
Vercel's [Build Output API](https://vercel.com/docs/build-output-api/v3) format:
the static site, `/api/generate` as a Node.js function (`server/vercel.ts` bundled into one
plain-JS file), and the security headers. There is no `api/` folder on purpose, because Vercel's
own TypeScript handling breaks on this project's `.ts` import paths.

`.env` is not deployed. Before the first deploy, open **Settings → Environment Variables** in the
Vercel project and add the variables below for **Production** and **Preview**:

| Variable | Used | If missing |
|---|---|---|
| `VITE_SUPABASE_URL` | at build time (bundle and CSP) and at runtime | The build fails: `VITE_SUPABASE_URL is not set` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | at build time (bundle) and at runtime | Sign-in doesn't work; generation fails with "The server is not configured yet" |
| `VITE_STRIPE_PAYMENT_LINK` | at build time (bundle) | The paywall says "Payments are not configured yet" |
| `N8N_WEBHOOK_URL` | at runtime | Generation fails with "The server is not configured yet" (the function log says why) |
| `N8N_WEBHOOK_SECRET` | at runtime, optional | The webhook is called without the secret header |

Leave **Sensitive** off for the three `VITE_*` values: they are public, and Vercel doesn't
expose sensitive values to the build. Vercel reads variables when a build starts, so after adding
or changing one, redeploy (**Deployments → ⋯ → Redeploy**). `TRUST_PROXY` is not needed on Vercel.

Vercel limits that shape the app:
- **Request body ≤ 4.5 MB.** The browser re-encodes each photo before upload, so both fit
  (see [Limits and errors](#limits-and-errors)).
- **Response body ≤ 4.5 MB.** The n8n workflow's output image must stay under this size.
- **Duration:** the function allows 150 s (`maxDuration`), which needs Fluid compute (the default
  for new projects).
- Rate limiting is kept in memory per function instance, so on Vercel it is best-effort.

## How it works

```
Browser ──sign in (email + password)──▶ Supabase Auth ──▶ access token
Browser ──POST /api/generate (image1, image2, Bearer token)──▶ server/generate.ts ──POST + X-Webhook-Secret──▶ n8n
   ▲                                                   │ validates upload and response
   └──────────────── image/png|jpeg|webp ◀─────────────┘
```

- `src/`: React app (upload slots, result panel, request with a 130 s timeout).
- `src/components/AuthForm.tsx`, `src/supabase.ts`: sign-in and sign-up. `App` shows the form until
  there is a session.
- `src/components/PaidAccess.tsx`: the paywall. Signed-in users without a `purchases` row see a
  "Pay £9.99" button instead of the studio.
- `server/generate.ts`: the `/api/generate` handler, the only code that knows the webhook URL. It
  first checks the caller's access token with Supabase (`GET /auth/v1/user`), then that they have
  a `purchases` row (read with their own token, so RLS applies).
- `supabase/functions/stripe-webhook/`: Supabase Edge Function that records payments (see below).
  `vite.config.ts` mounts it for `dev`/`preview`, and `server/index.ts` mounts it for production.
- `server/index.ts`: production server that serves `dist/` with security headers.
- `shared/images.ts`: accepted image types, the size limit and byte checks, used by both sides.

## Limits and errors

| Rule | Limit | User sees |
|---|---|---|
| File types | JPEG, PNG, WebP, checked by file contents | "must be a JPEG, PNG or WebP image" |
| File size (selection) | 10 MB each | "File is too large" |
| Upload size | Before sending, each photo is re-encoded to ≤ 2048 px and ≤ 2 MB (JPEG, or WebP if it has transparency). This also applies EXIF rotation and strips metadata such as GPS location. | "too large to upload" (rare) |
| Server file size | 10 MB each (Vercel's 4.5 MB request limit applies first) | "larger than 10 MB" |
| Sign-in | A valid Supabase session is required | "Please sign in…" / "Your session has expired…" (HTTP 401) |
| Sign-in check | Supabase must answer within 10 s | "The sign-in service is unavailable…" (HTTP 503) |
| Payment | A `purchases` row for the user | "Payment required…" (HTTP 402); "The payment check is unavailable…" (HTTP 503) if Supabase fails |
| Rate limit | 10 generations per IP per 15 min | "Too many requests…" (HTTP 429) |
| Concurrency | 3 generations at once, server-wide | "The server is busy…" (HTTP 503) |
| n8n timeout | 125 s | "The image service timed out…" (HTTP 504) |
| n8n error or a non-image reply | n/a | Generic message (HTTP 502); details go to the server log only |

The limits are constants at the top of `server/generate.ts`, `src/prepareImage.ts` and
`shared/images.ts`.

## Security

- The webhook URL and secret live only in `.env` (git-ignored). Building and then running
  `grep -r n8n dist/` should find nothing.
- Uploads are checked on the server and re-packed with generated file names before forwarding.
- Only real PNG, JPEG or WebP images (up to 25 MB) are returned to the browser. SVG and other
  types are rejected.
- The production server sends a strict Content-Security-Policy (`'self'`, plus the Supabase
  project origin in `connect-src` for sign-in), plus
  `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy`.
  Fonts are self-hosted; the only third-party requests go to Supabase Auth.
- **Login**: `/api/generate` rejects requests without a valid Supabase session. Anyone can create
  an account, so the email-confirmation setting below is what stops throwaway sign-ups.

## Payments

Access is a one-off £9.99 (no VAT added by Stripe), sold through a Stripe Payment Link.

```
sign up → confirm email → sign in → paywall ──Pay £9.99──▶ Stripe Payment Link
   (?client_reference_id=<user id>&prefilled_email=…)            │
                                                                  ├─ checkout.session.completed ─▶ Supabase Edge Function stripe-webhook
                                                                  │                                  verifies signature, inserts public.purchases
   studio unlocked ◀── app polls purchases (up to 30 s) ◀── redirect to <site>/?checkout=success
```

- **Table `public.purchases`**: one row per paying user (`user_id`, `stripe_session_id`,
  `stripe_customer_id`, `amount_total`, `currency`, `paid_at`). RLS lets a signed-in user read
  only their own row; users can't write it. Only the edge function writes it, with the
  service-role key Supabase gives edge functions. That key never enters this app.
- **Edge function `stripe-webhook`** (`supabase/functions/stripe-webhook/index.ts`, deployed with
  JWT verification off because Stripe signs the request). It records a purchase only when the
  signature is valid, `payment_status` is `paid`, the session came from the configured Payment
  Link, and `client_reference_id` is a user id. Secrets, under **Supabase → Edge Functions →
  Secrets**:
  - `STRIPE_WEBHOOK_SECRET`: the webhook endpoint's signing secret (`whsec_…`).
  - `STRIPE_PAYMENT_LINK_ID`: the Payment Link id (`plink_…`).
- **Stripe objects (test mode):** product "Try-On Studio access" (`prod_Vj2MsKN6p22KWs`), price
  £9.99 (`price_1UhaHW2ee3DEDhonFOn6OnBy`), Payment Link `plink_1UhaHc2ee3DEDhonQouisLHG`,
  webhook endpoint `we_1UhaHh2ee3DEDhona3UVxPjv` → `https://hrclhheibrdoqyzvyhpr.supabase.co/functions/v1/stripe-webhook`
  (`checkout.session.completed`, `checkout.session.async_payment_succeeded`).
- The Payment Link redirects to `https://image-app-peach.vercel.app/?checkout=success` (the
  production site). Update it if the domain changes. While it points there, a checkout started from
  `localhost` also returns to production; for a local test, point it at
  `http://localhost:5173/?checkout=success` temporarily.
- Refunds don't remove access. To revoke it, delete the user's row in `purchases`.
- To test, pay with card `4242 4242 4242 4242`, any future expiry and any CVC.

### Supabase Auth settings (dashboard)

1. **Authentication → URL Configuration**: set **Site URL** to the Vercel URL, and add
   `http://localhost:5173` to **Redirect URLs** for local development. Confirmation emails link here.
2. **Authentication → Providers → Email**: keep **Confirm email** on.
3. Supabase's built-in mailer only sends a few emails per hour. Set up custom SMTP
   (**Authentication → Emails → SMTP Settings**) before real users sign up.

### Webhook authentication

1. In n8n, open the Webhook node and set **Authentication** to **Header Auth**. Use the header name
   `X-Webhook-Secret` and a long random value.
2. Put the same value in `N8N_WEBHOOK_SECRET` in `.env`.

Until this is done, the server logs a warning at startup, and anyone who learns the webhook URL can
call n8n directly.

## Deployment checklist

- [ ] **Change the webhook path in n8n.** The original URL appears in the first commit (`6526189`)
      and in the project spec, so treat it as public. Put the new URL in `.env`.
- [ ] Set up webhook authentication (above).
- [ ] Serve over HTTPS behind a reverse proxy, and set `TRUST_PROXY=1`. The app does not send HSTS
      itself, so add it at the proxy.
- [x] Require sign-in (Supabase email/password).
- [ ] Add the Vercel environment variables (see "Deploying to Vercel"), then redeploy.
- [ ] Configure the Supabase Auth settings above (Site URL, email confirmation, SMTP).
- [x] Require a one-off payment (Stripe Payment Link, test mode).
- [x] Point the Payment Link's after-payment redirect at `https://image-app-peach.vercel.app/?checkout=success`.
- [ ] Add `VITE_STRIPE_PAYMENT_LINK` in Vercel, then redeploy.
- [ ] **Go live with Stripe:** in live mode, create the product, the £9.99 price, the Payment Link
      (same redirect) and the webhook endpoint (same URL and events). Then set
      `VITE_STRIPE_PAYMENT_LINK` in Vercel and redeploy, and set the live `STRIPE_WEBHOOK_SECRET` and
      `STRIPE_PAYMENT_LINK_ID` in Supabase.

## Troubleshooting

| Symptom | Cause |
|---|---|
| `N8N_WEBHOOK_URL is not set` (or `VITE_SUPABASE_URL is not set`) when running `dev` or `start` | `.env` is missing or incomplete; copy `.env.example`. |
| Vercel build fails with `VITE_SUPABASE_URL is not set` | Add it in Vercel's Environment Variables (Production and Preview, not Sensitive), then redeploy. The error's "copy .env.example" hint is for local runs. |
| Sign-in fails with "Failed to fetch" in production | The CSP doesn't list the Supabase origin: the build ran with a different `VITE_SUPABASE_URL`. |
| Confirmation email link opens localhost | Set the Site URL in Supabase (see above). |
| `N8N_WEBHOOK_URL must use https` | Use the https URL (http works only for localhost test webhooks). |
| `dist/ not found` on `pnpm start` | Run `pnpm build` first. |
| "not available on this deployment (HTTP 404)" on Vercel | The deployment wasn't built with `build:vercel`. Check that `vercel.json` is deployed and the project's Build Command isn't overridden in its settings. |
| "The server is not configured yet" on Vercel | `N8N_WEBHOOK_URL` isn't set in Vercel's Environment Variables (redeploy after adding it). |
| Every request returns 429 behind a proxy | `TRUST_PROXY` isn't set, so all users share the proxy's IP. |
| Paid, but the app says "Payment processing" | The webhook didn't record it. Check **Stripe → Webhooks → endpoint → event deliveries** and the `stripe-webhook` logs in Supabase. A 500 "Not configured" means the edge function secrets are missing. Stripe retries failed deliveries. |
| "The image service did not return an image" | The n8n workflow's last node must respond with the binary image, not JSON. The server log shows what it actually returned. |
