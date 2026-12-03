import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PublicApiError } from "@/lib/public-api";
import { EXPIRED_ORDER_RECOVERY_MAX_AGE_MS } from "@/lib/order-recovery-window";
import { PAYMENT_UNPAID_SOURCE_STATES } from "@/lib/stripe-order-transitions";

type AttemptOrder = {
  id: string;
  status: string;
  created_at: string;
  stripe_checkout_session_id: string | null;
  stripe_checkout_attempt_id: string | null;
  stripe_checkout_attempt_expires_at: number | null;
  stripe_checkout_attempt_previous_session_id: string | null;
};

export function stripeAttemptKeys(attemptId: string) {
  return { session: `ichigo-checkout-v1:${attemptId}`, coupon: `ichigo-coupon-v1:${attemptId}` };
}

// Claim exactly one persisted provider request for the currently attached
// predecessor session. Retrying after a lost response must reuse all request
// parameters, including the absolute expires_at value.
export async function claimStripeCheckoutAttempt(supabase: SupabaseClient, order: AttemptOrder) {
  const deadline = Date.parse(order.created_at) + EXPIRED_ORDER_RECOVERY_MAX_AGE_MS;
  if (!Number.isFinite(deadline) || Date.now() >= deadline) {
    throw new PublicApiError("Le délai de paiement est écoulé. Ajoutez de nouveau vos produits.", 409, "ORDER_ATTEMPT_CLOSED");
  }
  const previous = order.stripe_checkout_session_id ?? null;
  const previousAttempt = order.stripe_checkout_attempt_id ?? null;
  if (previousAttempt && order.stripe_checkout_attempt_previous_session_id === previous) {
    const expiry = Number(order.stripe_checkout_attempt_expires_at);
    if (!Number.isSafeInteger(expiry) || expiry <= 0) throw new Error("Identifiant de paiement incomplet. Vérification nécessaire.");
    return { id: previousAttempt, expiresAt: expiry, ...stripeAttemptKeys(previousAttempt) };
  }

  const id = randomUUID();
  const expiresAt = Math.floor(Date.now() / 1000) + 31 * 60;
  let claim = supabase.from("orders").update({
    stripe_checkout_attempt_id: id,
    stripe_checkout_attempt_expires_at: expiresAt,
    stripe_checkout_attempt_previous_session_id: previous,
  }).eq("id", order.id)
    .eq("status", order.status)
    .neq("status", "cancelled")
    .neq("status", "refunded")
    .in("payment_status", [...PAYMENT_UNPAID_SOURCE_STATES]);
  claim = previous ? claim.eq("stripe_checkout_session_id", previous) : claim.is("stripe_checkout_session_id", null);
  claim = previousAttempt ? claim.eq("stripe_checkout_attempt_id", previousAttempt) : claim.is("stripe_checkout_attempt_id", null);
  const { data, error } = await claim.select("stripe_checkout_attempt_id").maybeSingle();
  if (error) throw error;
  if (!data) throw new PublicApiError("Une tentative de paiement est en cours. Réessayez dans un instant.", 409, "PAYMENT_ATTEMPT_IN_PROGRESS");
  return { id, expiresAt, ...stripeAttemptKeys(id) };
}
