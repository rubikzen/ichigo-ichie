import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const source = readFileSync("src/components/OrderTracker.tsx", "utf8");

test("order refresh avoids concurrent GET and Stripe sync and cleans up outstanding requests", () => {
  const load = source.slice(source.indexOf("async function load()"), source.indexOf("async function retryPayment()"));
  assert.ok(load.includes("if (!active || inFlight) return"));
  assert.ok(load.includes("loadPublicOrder(controller.signal)"));
  assert.ok(load.includes("reconcileStripeIfNeeded(data, controller.signal)"));
  assert.ok(load.includes("inFlight?.abort()"));
  assert.ok(load.includes("window.clearTimeout(timeout)"));
  assert.ok(load.includes("inFlight = null"));
});
test("successful cancellation invalidates older snapshots before updating the screen", () => {
  const load = source.slice(source.indexOf("async function load()"), source.indexOf("async function retryPayment()"));
  assert.ok(load.includes("const revision = orderSnapshotRevision.current"));
  assert.ok(load.includes("revision === orderSnapshotRevision.current"));
  const cancel = source.slice(source.indexOf("async function cancelUnpaidOrder()"));
  assert.ok(cancel.indexOf("orderSnapshotRevision.current += 1") >= 0);
  assert.ok(cancel.indexOf("orderSnapshotRevision.current += 1") < cancel.indexOf("setOrder((current)"));
});
