type CheckoutAttemptSnapshot = {
  stripe_checkout_attempt_id?: string | null;
  stripe_checkout_attempt_previous_session_id?: string | null;
  stripe_checkout_session_id?: string | null;
};

// While the currently persisted attempt points at the still-attached
// predecessor, a Stripe creation request may be in flight or have succeeded
// without its response reaching the application. Absence of a new session ID
// is NOT evidence that this order can safely release reservations.
export function hasUnattachedCheckoutAttempt(order: CheckoutAttemptSnapshot): boolean {
  return Boolean(order.stripe_checkout_attempt_id) &&
    (order.stripe_checkout_attempt_previous_session_id ?? null) === (order.stripe_checkout_session_id ?? null);
}
