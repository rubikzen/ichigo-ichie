import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const src=p=>readFileSync(p,"utf8");
test("both payment methods share one synchronous lock before confirming",()=>{
  const payment=src("src/components/EmbeddedStripePayment.tsx");
  assert.ok(payment.includes("const confirmationInFlight = useRef(false)"));
  assert.equal(payment.split("if (confirmationInFlight.current) return;").length-1,2);
  assert.equal(payment.split("confirmationInFlight.current = true;").length-1,2);
  assert.equal(payment.split("confirmationInFlight.current = false;").length-1,4);
});
test("tracking defers the Stripe form while checkout retains its existing provider loading",()=>{
  const tracker=src("src/components/OrderTracker.tsx");
  assert.ok(tracker.includes('dynamic(() => import("@/components/EmbeddedStripePayment")'));
  assert.doesNotMatch(tracker,/import EmbeddedStripePayment from/);
  assert.match(src("src/app/checkout/page.tsx"),/import EmbeddedStripePayment from/);
});
test("reused session rechecks original deadline before sending the client secret",()=>{
  const stripe=src("src/lib/stripe.ts");
  const reused=stripe.slice(stripe.indexOf("if (!reusedOrder)"),stripe.indexOf("clientSecret: existing.client_secret"));
  assert.ok(reused.includes("Date.now() >= Date.parse(paymentDeadline)"));
  assert.ok(reused.includes('latestSession.payment_status === "paid"'));
  assert.ok(reused.includes('closedSession.status !== "expired"'));
  assert.ok(reused.includes('await markStripeOrderUnpaid(supabase, closedSession, "expired")'));
});
