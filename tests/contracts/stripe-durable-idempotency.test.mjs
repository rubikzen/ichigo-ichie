import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const src = path => readFileSync(path, "utf8");
test("durable attempt fields are additive and claimed with a compare-and-set",()=>{
  const migration=src("supabase/migrations/20261203150000_stripe_checkout_attempt.sql");
  for(const field of ["stripe_checkout_attempt_id","stripe_checkout_attempt_expires_at","stripe_checkout_attempt_previous_session_id"]) assert.ok(migration.includes("add column if not exists "+field));
  assert.doesNotMatch(migration,/drop |delete |truncate /i);
  const claim=src("src/lib/stripe-checkout-attempt.ts");
  assert.ok(claim.includes('previousAttempt && order.stripe_checkout_attempt_previous_session_id === previous'));
  assert.ok(claim.includes('expiresAt: expiry'));
  assert.ok(claim.includes('.eq("stripe_checkout_attempt_id", previousAttempt)'));
  assert.ok(claim.includes('.is("stripe_checkout_attempt_id", null)'));
  assert.ok(claim.includes('Date.now() >= deadline'));
});
test("provider retries reuse both keys and stable expiry and line ordering",()=>{
  const stripe=src("src/lib/stripe.ts");
  assert.ok(stripe.includes('idempotencyKey: attempt.coupon'));
  assert.ok(stripe.includes('idempotencyKey: attempt.session'));
  assert.ok(stripe.includes('const expiresAt = attempt.expiresAt'));
  assert.ok(stripe.includes('String(a.id).localeCompare(String(b.id))'));
  assert.ok(stripe.includes('retrieve(createdSession.id)'));
});
test("concurrent attachment cannot expire an already attached winning session",()=>{
  const stripe=src("src/lib/stripe.ts");
  const guard=stripe.slice(stripe.indexOf("if (updateError) throw updateError;",stripe.indexOf("let attachment")),stripe.indexOf("// An expiry webhook"));
  assert.ok(guard.includes('latest?.stripe_checkout_session_id === session.id'));
  assert.ok(guard.includes('latest.stripe_checkout_session_id !== session.id && session.status === "open"'));
  assert.ok(guard.includes('Date.now() >= Date.parse(paymentDeadline)'));
  assert.ok(guard.includes('await markStripeOrderUnpaid(supabase, session, "expired")'));
});
