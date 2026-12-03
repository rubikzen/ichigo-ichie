import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const stripe = source("src/lib/stripe.ts");
const reuse = stripe.slice(stripe.indexOf("// Reuse an open"), stripe.indexOf("const lineItems"));

test("uncertain existing Stripe sessions cannot fall through to creation", () => {
  assert.match(reuse, /await stripe\.checkout\.sessions\.retrieve/);
  assert.match(reuse, /existing\.status === "complete"/);
  assert.match(reuse, /throw new Error\("Le résultat de la session/);
  assert.match(reuse, /expired\.status !== "expired"/);
  assert.doesNotMatch(reuse, /catch\s*\(/);
});

test("reusing checkout cannot regress a terminal order or supersede a newer session", () => {
  assert.match(reuse, /\.neq\("status", "cancelled"\)/);
  assert.match(reuse, /\.neq\("status", "refunded"\)/);
  assert.match(reuse, /\.eq\("stripe_checkout_session_id", existing\.id\)/);
  assert.match(reuse, /\.in\("payment_status", \[\.\.\.PAYMENT_UNPAID_SOURCE_STATES\]\)/);
  assert.match(reuse, /if \(reuseError\) throw reuseError/);
  assert.match(reuse, /if \(!reusedOrder\) throw/);
});

test("malformed nested cart input is rejected before any database request", () => {
  const cart = source("src/lib/order-calculation.ts");
  const guard = cart.slice(cart.indexOf("// Validate nested input"), cart.indexOf("const productIds"));
  assert.match(guard, /!item \|\| typeof item !== "object"/);
  assert.match(guard, /!Array\.isArray\(item\.choices\)/);
  assert.match(guard, /!choice \|\| typeof choice !== "object"/);
  assert.match(guard, /throw new OrderValidationError/);
});
