import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseCheckoutAttempt, CHECKOUT_ATTEMPT_MAX_AGE_MS } from "../../src/lib/checkout-attempt.ts";

const reference = "00000000-0000-4000-8000-000000000001";
const now = 1_800_000_000_000;
const attempt = { fingerprint: "same-cart", reference, createdAt: now };
const source = (path) => readFileSync(path, "utf8");

test("reload restores exactly the same checkout attempt", () => {
  assert.deepEqual(parseCheckoutAttempt(JSON.stringify(attempt), "same-cart", now + 1000), attempt);
});
test("different checkout details never reuse an old reference", () => {
  assert.equal(parseCheckoutAttempt(JSON.stringify(attempt), "changed-address", now + 1000), null);
});
test("expired, corrupted and future attempts are rejected", () => {
  assert.equal(parseCheckoutAttempt(JSON.stringify(attempt), "same-cart", now + CHECKOUT_ATTEMPT_MAX_AGE_MS), null);
  assert.equal(parseCheckoutAttempt("{", "same-cart", now), null);
  assert.equal(parseCheckoutAttempt(JSON.stringify({...attempt, reference:"invalid"}), "same-cart", now), null);
  assert.equal(parseCheckoutAttempt(JSON.stringify({...attempt, createdAt:now+1}), "same-cart", now), null);
});
test("checkout locks duplicate submissions and persists the reference before network access", () => {
  const checkout = source("src/app/checkout/page.tsx");
  const start = checkout.indexOf("async function submit(");
  const submit = checkout.slice(start, checkout.indexOf("if (result) return", start));
  assert.ok(submit.indexOf("if (submitInFlight.current || paymentSession) return") < submit.indexOf("submitInFlight.current = true"));
  assert.ok(submit.indexOf("submitInFlight.current = true") < submit.indexOf("await checkoutAttemptFingerprint(payload)"));
  assert.ok(submit.indexOf("saveCheckoutAttempt(") < submit.indexOf('fetch("/api/orders"'));
  assert.ok(submit.includes("submitInFlight.current = false"));
  assert.ok(submit.includes('responseCode === "ORDER_ATTEMPT_CLOSED"'));
});
test("checkout storage does not receive the raw customer form or payment secret", () => {
  const checkout = source("src/app/checkout/page.tsx");
  assert.ok(checkout.includes("saveCheckoutAttempt({ fingerprint, reference: clientReference, createdAt: attemptCreatedAtRef.current })"));
  assert.ok(source("src/components/CartProvider.tsx").includes("clearCheckoutAttempt();"));
});
test("API rejects closed, wrong-customer and incomplete checkout attempts before payment creation", () => {
  const orders = source("src/app/api/orders/route.ts");
  const start = orders.indexOf("if (existingOrder) {");
  const end = orders.indexOf("createOrReuseStripeCheckout(supabase, existingOrder.id", start);
  const guard = orders.slice(start, end);
  for (const code of ["ORDER_REFERENCE_MISMATCH", "ORDER_ATTEMPT_CLOSED", "ORDER_ATTEMPT_IN_PROGRESS"]) assert.ok(guard.includes(code));
  assert.ok(guard.includes("existingOrder.environment !== getCommerceEnvironment()"));
  assert.ok(guard.includes("existingOrder.customer_email"));
});
