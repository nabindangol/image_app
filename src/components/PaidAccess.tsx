import { useEffect, useState, type ReactNode } from "react";
import { CreditCard, Loader2, RefreshCw } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import { PAYMENT_LINK, PRICE_LABEL } from "../config";
import { supabase } from "../supabase";

type Status = "checking" | "confirming" | "unpaid" | "pending" | "error" | "paid";

const POLL_MS = 2_000;
const CONFIRM_WINDOW_MS = 30_000; // how long to wait for the Stripe webhook after returning

/** True when Stripe has just redirected back here (the Payment Link's after-completion URL). */
function isReturningFromCheckout(): boolean {
  return new URLSearchParams(window.location.search).get("checkout") === "success";
}

/**
 * Renders children only for users with a row in public.purchases (written by the stripe-webhook
 * edge function). Otherwise shows the paywall. The server enforces the same check on /api/generate.
 * Mount with key={user id} so the state resets when the account changes.
 */
export default function PaidAccess({ session, children }: { session: Session; children: ReactNode }) {
  const [status, setStatus] = useState<Status>("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const returning = isReturningFromCheckout();
    const deadline = Date.now() + CONFIRM_WINDOW_MS;

    async function check() {
      // RLS returns only the signed-in user's own row.
      const { data, error } = await supabase.from("purchases").select("user_id").maybeSingle();
      if (cancelled) return;
      if (error) {
        console.error("Payment check failed:", error);
        setStatus("error");
      } else if (data) {
        if (returning) window.history.replaceState(null, "", window.location.pathname);
        setStatus("paid");
      } else if (!returning) {
        setStatus("unpaid");
      } else if (Date.now() >= deadline) {
        setStatus("pending");
      } else {
        setStatus("confirming");
        timer = setTimeout(() => void check(), POLL_MS);
      }
    }

    void check();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [attempt]);

  if (status === "paid") return <>{children}</>;
  if (status === "checking") return null;

  const checkoutUrl = PAYMENT_LINK ? new URL(PAYMENT_LINK) : null;
  checkoutUrl?.searchParams.set("client_reference_id", session.user.id);
  if (session.user.email) checkoutUrl?.searchParams.set("prefilled_email", session.user.email);

  const retry = (
    <button
      type="button"
      onClick={() => setAttempt((n) => n + 1)}
      className="flex items-center justify-between gap-6 border border-black px-6 py-4 text-sm font-medium uppercase tracking-[0.15em] hover:bg-neutral-100"
    >
      Check again <RefreshCw className="h-5 w-5" strokeWidth={1.5} aria-hidden />
    </button>
  );

  return (
    <section className="mx-auto mt-12 max-w-md border border-black p-6 sm:p-10">
      {status === "confirming" ? (
        <>
          <h1 className="text-3xl font-medium sm:text-4xl">Confirming payment</h1>
          <p role="status" className="mt-4 flex items-center gap-3 text-sm text-neutral-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Waiting for Stripe to confirm your payment…
          </p>
        </>
      ) : status === "pending" ? (
        <>
          <h1 className="text-3xl font-medium sm:text-4xl">Payment processing</h1>
          <p role="status" className="mt-4 text-sm">
            Stripe hasn't confirmed your payment yet. This usually takes a few seconds. Check again shortly.
          </p>
          <div className="mt-8 flex flex-col">{retry}</div>
        </>
      ) : status === "error" ? (
        <>
          <h1 className="text-3xl font-medium sm:text-4xl">Something went wrong</h1>
          <p role="alert" className="mt-4 text-sm text-red-600">
            We couldn't check your payment status. Please try again.
          </p>
          <div className="mt-8 flex flex-col">{retry}</div>
        </>
      ) : (
        <>
          <h1 className="text-3xl font-medium sm:text-4xl">Unlock the studio</h1>
          <p className="mt-2 text-sm text-neutral-500">
            One payment of {PRICE_LABEL}. Unlimited try-ons, no subscription.
          </p>
          <div className="mt-8 flex flex-col">
            {checkoutUrl ? (
              <a
                href={checkoutUrl.href}
                className="flex items-center justify-between gap-6 border border-black bg-black px-6 py-4 text-sm font-medium uppercase tracking-[0.15em] text-white"
              >
                Pay {PRICE_LABEL} <CreditCard className="h-5 w-5" strokeWidth={1.5} aria-hidden />
              </a>
            ) : (
              <p role="alert" className="text-sm text-red-600">
                Payments are not configured yet. Please try again later.
              </p>
            )}
          </div>
          <p className="mt-6 text-xs text-neutral-500">
            Secure checkout by Stripe. You'll come straight back here once you've paid.
          </p>
        </>
      )}
    </section>
  );
}
