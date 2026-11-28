# Virtual Try-On

Upload a person photo (`image1`) and an item photo (`image2`), such as a hat or jacket, and get back
one image of the person wearing the item. The browser sends both photos to this app's own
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
| `N8N_WEBHOOK_URL` | yes | The n8n webhook that generates the image. Must be https (http is allowed only for localhost). |
| `N8N_WEBHOOK_SECRET` | recommended | Sent as the `X-Webhook-Secret` header. See [Webhook authentication](#webhook-authentication). |
| `PORT` | no | Port for `pnpm start` (default `3000`). |
| `TRUST_PROXY` | no | Set to `1` when running behind exactly one reverse proxy, so rate limiting uses the client IP from `X-Forwarded-For`. |

These are read only by server code and are never sent to the browser. **Never rename them to
`VITE_*`**, because Vite embeds `VITE_*` values in the public JavaScript bundle.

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

In the Vercel project, open **Settings → Environment Variables** and add `N8N_WEBHOOK_URL` (and
`N8N_WEBHOOK_SECRET`), then redeploy. `.env` is not deployed. If the variable is missing,
generation fails with "The server is not configured yet", and the function log shows why.
`TRUST_PROXY` is not needed on Vercel.

Vercel limits that shape the app:
- **Request body ≤ 4.5 MB.** The browser re-encodes each photo before upload, so both fit
  (see [Limits and errors](#limits-and-errors)).
- **Response body ≤ 4.5 MB.** The n8n workflow's output image must stay under this size.
- **Duration:** the function allows 150 s (`maxDuration`), which needs Fluid compute (the default
  for new projects).
- Rate limiting is kept in memory per function instance, so on Vercel it is best-effort.

## How it works

```
Browser ──POST /api/generate (image1, image2)──▶ server/generate.ts ──POST + X-Webhook-Secret──▶ n8n
   ▲                                                   │ validates upload and response
   └──────────────── image/png|jpeg|webp ◀─────────────┘
```

- `src/`: React app (upload slots, result panel, request with a 130 s timeout).
- `server/generate.ts`: the `/api/generate` handler, the only code that knows the webhook URL.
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
- The production server sends a strict Content-Security-Policy (`'self'` only), plus
  `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy`.
  Fonts are self-hosted, so the app makes no third-party requests.
- The app has **no login**: anyone who can reach it can generate images, within the limits above.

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
- [ ] Put the app behind your organisation's sign-in if it is for internal use only.

## Troubleshooting

| Symptom | Cause |
|---|---|
| `N8N_WEBHOOK_URL is not set` when running `dev` or `start` | `.env` is missing; copy `.env.example`. |
| `N8N_WEBHOOK_URL must use https` | Use the https URL (http works only for localhost test webhooks). |
| `dist/ not found` on `pnpm start` | Run `pnpm build` first. |
| "not available on this deployment (HTTP 404)" on Vercel | The deployment wasn't built with `build:vercel`. Check that `vercel.json` is deployed and the project's Build Command isn't overridden in its settings. |
| "The server is not configured yet" on Vercel | `N8N_WEBHOOK_URL` isn't set in Vercel's Environment Variables (redeploy after adding it). |
| Every request returns 429 behind a proxy | `TRUST_PROXY` isn't set, so all users share the proxy's IP. |
| "The image service did not return an image" | The n8n workflow's last node must respond with the binary image, not JSON. The server log shows what it actually returned. |
