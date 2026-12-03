import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { hasUnattachedCheckoutAttempt } from "../../src/lib/stripe-attempt-snapshot.ts";
const src=p=>readFileSync(p,"utf8");
test("unattached initial and replacement checkout attempts must be verified",()=>{
  assert.equal(hasUnattachedCheckoutAttempt({}),false);
  assert.equal(hasUnattachedCheckoutAttempt({stripe_checkout_attempt_id:"attempt",stripe_checkout_attempt_previous_session_id:null,stripe_checkout_session_id:null}),true);
  assert.equal(hasUnattachedCheckoutAttempt({stripe_checkout_attempt_id:"attempt",stripe_checkout_attempt_previous_session_id:"old",stripe_checkout_session_id:"old"}),true);
  assert.equal(hasUnattachedCheckoutAttempt({stripe_checkout_attempt_id:"attempt",stripe_checkout_attempt_previous_session_id:"old",stripe_checkout_session_id:"new"}),false);
});
test("cancellation requires a stable attempt and session snapshot",()=>{
  const cancel=src("src/lib/order-cancellation.ts");
  assert.ok(cancel.indexOf("hasUnattachedCheckoutAttempt(order)")<cancel.indexOf("stripe.checkout.sessions.retrieve"));
  assert.ok(cancel.includes('cancellation.eq("stripe_checkout_attempt_id", order.stripe_checkout_attempt_id)'));
  assert.ok(cancel.includes('cancellation.is("stripe_checkout_attempt_id", null)'));
  assert.ok(cancel.includes('cancellation.eq("stripe_checkout_session_id", order.stripe_checkout_session_id)'));
  assert.ok(cancel.includes('expired.status !== "expired"'));
  assert.ok(cancel.indexOf("hasUnattachedCheckoutAttempt(latestReservationState)")<cancel.indexOf('"release_shop_order_stock"'));
});
test("manual recovery blocks ambiguous and active attempts, sync is environment-scoped",()=>{
  const recovery=src("src/app/api/admin/commerce-recovery/route.ts");
  assert.ok(recovery.indexOf("hasUnattachedCheckoutAttempt(order)")<recovery.indexOf("stripe.checkout.sessions.retrieve"));
  assert.ok(recovery.includes("!isHistoricalExpiredOrder(order)"));
  assert.ok(recovery.includes('expired.status !== "expired"'));
  assert.ok(src("src/app/api/stripe/sync/route.ts").includes('.eq("environment", getCommerceEnvironment())'));
});
