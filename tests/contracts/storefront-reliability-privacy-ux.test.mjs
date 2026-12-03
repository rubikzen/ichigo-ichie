import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { safeAnalyticsPath } from "../../src/lib/analytics-path.ts";
const src = p => readFileSync(p,"utf8");
test("analytics never exposes tracking capabilities",()=>{
  for(const route of ["/commande","/compte","/retrait","/restock/desinscription"]) {
    assert.equal(safeAnalyticsPath(route+"/secret?token=abc"),route);
  }
  assert.equal(safeAnalyticsPath("/boutique/isuzu?utm_source=test"),"/boutique/isuzu");
  assert.equal(safeAnalyticsPath("//example.com"),"/");
  for(const file of ["src/app/api/analytics/conversion/route.ts","src/app/api/analytics/traffic/route.ts","src/lib/conversion-analytics.ts","src/components/VercelTrafficAnalytics.tsx"]) assert.ok(src(file).includes("safeAnalyticsPath("));
});
test("contact reports provider rejection without losing stored messages",()=>{
  const c=src("src/app/api/contact/route.ts");
  assert.ok(c.includes("if (!response.ok) console.error"));
  assert.ok(c.includes("AbortSignal.timeout(8000)"));
  assert.ok(c.indexOf('from("contact_messages").insert') < c.indexOf("https://api.resend.com/emails"));
});
test("expired order recovery cannot bypass manual shopping through reorder API",()=>{
  const r=src("src/app/api/orders/[token]/reorder/route.ts");
  assert.ok(r.indexOf("if (isHistoricalExpiredOrder(")<r.indexOf("const historicalItems"));
  assert.ok(r.includes('code: "ORDER_ATTEMPT_CLOSED"'));
});
test("payment timeout is visible and standard/express confirmation still check deadline",()=>{
  const p=src("src/components/EmbeddedStripePayment.tsx");
  assert.ok(p.includes('role="timer"'));
  assert.equal(p.split("if (submitting || deadlinePassed()) return;").length-1,2);
  assert.ok(p.includes("secondsRemaining === 0 && !submitting"));
});
test("product detail removes redundant visuals without duplicating cart implementation",()=>{
  const p=src("src/components/ProductPageContent.tsx");
  assert.ok(p.includes("<ProductCard product={product} purchaseOnly />"));
  assert.ok(src("src/components/ProductCard.tsx").includes("!purchaseOnly && <button"));
});
test("ambiguous Stripe errors cannot delete the order or free reserved inventory",()=>{
  const orders=src("src/app/api/orders/route.ts");
  const start=orders.indexOf("} catch (stripeError) {");
  const block=orders.slice(start,orders.indexOf("throw stripeError;",start));
  assert.ok(start>=0);
  assert.doesNotMatch(block,/delete\(|release_shop_order_stock/);
  const stripe=src("src/lib/stripe.ts");
  const guard=stripe.slice(stripe.indexOf("if (finalStockError)"),stripe.indexOf("if (cleanupError)"));
  assert.ok(guard.indexOf('closedSession.status !== "expired"') < guard.indexOf('rpc("finalize_shipping_checkout_unpaid"'));
});
