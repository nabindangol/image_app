/** Same-origin endpoint; the server forwards to n8n (see server/generate.ts). */
export const GENERATE_URL = "/api/generate";

/** Stripe Payment Link for one-off access (public by design). Empty when not configured. */
export const PAYMENT_LINK = import.meta.env.VITE_STRIPE_PAYMENT_LINK ?? "";

/** Shown on the paywall; must match the Payment Link's price in Stripe. */
export const PRICE_LABEL = "£9.99";

/** Slightly longer than the server's upstream timeout, so its 504 arrives first. */
export const TIMEOUT_MS = 130_000;
