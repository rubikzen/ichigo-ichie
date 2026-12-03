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
test("tracking and empty checkout defer Stripe while a populated checkout preloads the provider",()=>{
  const tracker=src("src/components/OrderTracker.tsx");
  assert.ok(tracker.includes('dynamic(() => import("@/components/EmbeddedStripePayment")'));
  assert.doesNotMatch(tracker,/import EmbeddedStripePayment from/);
  const checkout=src("src/app/checkout/page.tsx");
  assert.ok(checkout.includes('dynamic(() => import("@/components/EmbeddedStripePayment")'));
  assert.doesNotMatch(checkout,/import EmbeddedStripePayment from/);
  assert.ok(checkout.includes('const hasCartItems = items.length > 0'));
  assert.ok(checkout.includes('if (hasCartItems) void import("@/components/EmbeddedStripePayment")'));
  assert.ok(checkout.includes("}, [hasCartItems]);"));
  assert.ok(checkout.includes("if (!items.length) return"));
  assert.ok(checkout.includes("clientSecret={paymentSession.clientSecret}"));
});
test("reused session rechecks original deadline before sending the client secret",()=>{
  const stripe=src("src/lib/stripe.ts");
  const reused=stripe.slice(stripe.indexOf("if (!reusedOrder)"),stripe.indexOf("clientSecret: existing.client_secret"));
  assert.ok(reused.includes("Date.now() >= Date.parse(paymentDeadline)"));
  assert.ok(reused.includes('latestSession.payment_status === "paid"'));
  assert.ok(reused.includes('closedSession.status !== "expired"'));
  assert.ok(reused.includes('await markStripeOrderUnpaid(supabase, closedSession, "expired")'));
});
