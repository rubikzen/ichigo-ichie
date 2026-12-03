import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isHistoricalExpiredOrder, EXPIRED_ORDER_RECOVERY_MAX_AGE_MS } from "../../src/lib/order-recovery-window.ts";
const now = 1800000000000;
const old = {status:"pending",payment_status:"expired",created_at:new Date(now-EXPIRED_ORDER_RECOVERY_MAX_AGE_MS).toISOString()};
test("30-minute recovery window does not block paid or fresh expired orders",()=>{
  assert.equal(EXPIRED_ORDER_RECOVERY_MAX_AGE_MS, 30 * 60 * 1000);
  assert.equal(isHistoricalExpiredOrder(old,now),true);
  assert.equal(isHistoricalExpiredOrder({...old,payment_status:"pending"},now),true);
  assert.equal(isHistoricalExpiredOrder({...old,payment_status:"failed"},now),true);
  assert.equal(isHistoricalExpiredOrder({...old,payment_method:"pickup"},now),false);
  assert.equal(isHistoricalExpiredOrder({...old,created_at:new Date(now-30*60*1000+1).toISOString()},now),false);
  assert.equal(isHistoricalExpiredOrder({...old,payment_status:"paid"},now),false);
  assert.equal(isHistoricalExpiredOrder({...old,created_at:new Date(now-1000).toISOString()},now),false);
});
test("Stripe shared payment entry point rejects stale expired attempts before stock reservation",()=>{
  const stripe=readFileSync("src/lib/stripe.ts","utf8");
  assert.ok(stripe.indexOf("if (isHistoricalExpiredOrder(order))") >= 0);
  assert.ok(stripe.indexOf("if (isHistoricalExpiredOrder(order))") < stripe.indexOf('rpc("reserve_shop_order_stock"'));
});
