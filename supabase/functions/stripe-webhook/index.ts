// Supabase Edge Function: receives Stripe webhooks and records paid access in public.purchases.
// Deployed with verify_jwt off, because Stripe authenticates with its signature instead.
// Secrets (Supabase dashboard → Edge Functions → Secrets):
//   STRIPE_WEBHOOK_SECRET   the endpoint's signing secret (whsec_...)
//   STRIPE_PAYMENT_LINK_ID  the Payment Link that grants access (plink_...)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.

import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";

const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET")?.trim(); // trim: pasted values often carry whitespace
const paymentLinkId = Deno.env.get("STRIPE_PAYMENT_LINK_ID")?.trim();
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const cryptoProvider = Stripe.createSubtleCryptoProvider();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function reply(status: number, body: string): Response {
  return new Response(body, { status, headers: { "Content-Type": "text/plain" } });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, "Method not allowed");
  if (!webhookSecret || !paymentLinkId) {
    console.error("STRIPE_WEBHOOK_SECRET or STRIPE_PAYMENT_LINK_ID is not set");
    return reply(500, "Not configured"); // Stripe retries, so nothing is lost once it is set
  }

  let event: Stripe.Event;
  try {
    event = await Stripe.webhooks.constructEventAsync(
      await req.text(),
      req.headers.get("Stripe-Signature") ?? "",
      webhookSecret,
      undefined,
      cryptoProvider,
    );
  } catch (err) {
    console.warn("Rejected webhook:", err instanceof Error ? err.message : err);
    return reply(400, "Bad signature");
  }

  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") {
    return reply(200, "Ignored event type");
  }
  const session = event.data.object;
  const userId = session.client_reference_id;
  if (session.payment_link !== paymentLinkId || session.payment_status !== "paid") {
    return reply(200, "Ignored session");
  }
  if (!userId || !UUID.test(userId)) {
    console.error(`Paid session ${session.id} has no valid client_reference_id`);
    return reply(200, "No user reference");
  }

  const { error } = await supabase.from("purchases").upsert(
    {
      user_id: userId,
      stripe_session_id: session.id,
      stripe_customer_id: typeof session.customer === "string" ? session.customer : null,
      amount_total: session.amount_total ?? 0,
      currency: session.currency ?? "",
    },
    { onConflict: "user_id", ignoreDuplicates: true },
  );
  if (error) {
    if (error.code === "23503") {
      // No such auth user (deleted, or a forged reference): retrying would never succeed.
      console.error(`Paid session ${session.id} references unknown user ${userId}`);
      return reply(200, "Unknown user");
    }
    console.error("Insert failed:", error);
    return reply(500, "Database error"); // Stripe retries
  }
  return reply(200, "Recorded");
});
