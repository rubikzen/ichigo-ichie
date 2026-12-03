import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { paymentEvidenceMismatch } from "../../src/lib/stripe-payment-evidence.ts";
const order={id:"order-a",order_number:"II-TEST",total:54,environment:"live",payment_method:"online"};
const session={metadata:{order_id:"order-a",order_number:"II-TEST"},amount_total:5400,currency:"eur",livemode:true,payment_status:"paid",payment_intent:"pi_example"};
test("canonical paid session matches exact order amount, EUR, and environment",()=>{
  assert.equal(paymentEvidenceMismatch(order,session),null);
  assert.equal(paymentEvidenceMismatch({...order,environment:"test"},{...session,livemode:false}),null);
  assert.equal(paymentEvidenceMismatch(order,{...session,payment_intent:{id:"pi_example"}}),null);
});
test("reject mismatched or incomplete payment evidence",()=>{
  assert.equal(paymentEvidenceMismatch(order,{...session,amount_total:5399}),"amount");
  assert.equal(paymentEvidenceMismatch(order,{...session,currency:"usd"}),"currency");
  assert.equal(paymentEvidenceMismatch(order,{...session,livemode:false}),"environment");
  assert.equal(paymentEvidenceMismatch(order,{...session,metadata:{order_id:"other",order_number:"II-TEST"}}),"order");
  assert.equal(paymentEvidenceMismatch(order,{...session,payment_status:"unpaid"}),"payment_status");
  assert.equal(paymentEvidenceMismatch(order,{...session,payment_intent:null}),"payment_intent");
});
test("paid webhook validates evidence before any payment update or invoice and protects refund_failed",()=>{
  const stripe=readFileSync("src/lib/stripe.ts","utf8");
  const paid=stripe.slice(stripe.indexOf("export async function markStripeOrderPaid"),stripe.indexOf("export async function markStripeOrderUnpaid"));
  assert.ok(paid.indexOf("paymentEvidenceMismatch(current, session)")<paid.indexOf('payment_status: "paid"'));
  assert.ok(paid.indexOf("paymentEvidenceMismatch(current, session)")<paid.indexOf("ensureInvoiceForOrder"));
  assert.ok(paid.includes("current.stripe_payment_intent_id !== incomingIntentId"));
  assert.ok(paid.includes('.neq("payment_status", "refund_failed")'));
});
