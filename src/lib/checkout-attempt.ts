// Keep the idempotency key for a checkout attempt across same-tab reloads.
export const CHECKOUT_ATTEMPT_STORAGE_KEY = "ichigo:checkout-attempt:v1";
export const CHECKOUT_ATTEMPT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CheckoutAttempt = {
  fingerprint: string;
  reference: string;
  createdAt: number;
};

export function parseCheckoutAttempt(raw: string | null, fingerprint: string, now = Date.now()): CheckoutAttempt | null {
  if (!raw) return null;
  try {
    const attempt = JSON.parse(raw) as Partial<CheckoutAttempt> | null;
    if (!attempt || attempt.fingerprint !== fingerprint ||
        typeof attempt.reference !== "string" || !UUID_RE.test(attempt.reference) ||
        typeof attempt.createdAt !== "number" || !Number.isFinite(attempt.createdAt) ||
        attempt.createdAt > now || now - attempt.createdAt >= CHECKOUT_ATTEMPT_MAX_AGE_MS) return null;
    return { fingerprint, reference: attempt.reference, createdAt: attempt.createdAt };
  } catch {
    return null;
  }
}

export async function checkoutAttemptFingerprint(payload: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await window.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function readCheckoutAttempt(fingerprint: string): CheckoutAttempt | null {
  try { return parseCheckoutAttempt(window.sessionStorage.getItem(CHECKOUT_ATTEMPT_STORAGE_KEY), fingerprint); }
  catch { return null; }
}

export function saveCheckoutAttempt(attempt: CheckoutAttempt) {
  // Never persist the raw form payload, customer details or Stripe secrets.
  try { window.sessionStorage.setItem(CHECKOUT_ATTEMPT_STORAGE_KEY, JSON.stringify(attempt)); }
  catch { /* The in-memory reference still protects this mounted checkout. */ }
}

export function clearCheckoutAttempt() {
  try { window.sessionStorage.removeItem(CHECKOUT_ATTEMPT_STORAGE_KEY); }
  catch { /* Storage may be blocked. */ }
}
