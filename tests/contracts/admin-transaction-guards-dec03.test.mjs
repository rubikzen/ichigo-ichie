import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const src = (path) => readFileSync(path, "utf8");
const invoice = src("src/app/api/admin/invoices/[orderId]/route.ts");
const reviews = src("src/app/api/admin/reviews/route.ts");
const orders = src("src/app/api/admin/orders/[id]/route.ts");

test("invoice creation requires a valid explicit JSON action", () => {
  assert.ok(invoice.includes("await readJsonBody<Record<string, unknown>>(request, 4096)"));
  assert.ok(invoice.includes('typeof body.action === "string" ? body.action : ""'));
  assert.ok(invoice.indexOf("if (!ACTIONS.has(action))") < invoice.indexOf("await ensureInvoiceForOrder"));
  assert.ok(!invoice.includes('body.action || "issue"'));
});
test("review moderation preserves authentication and invalid JSON status codes", () => {
  assert.ok(reviews.includes("await readJsonBody<Record<string, unknown>>(request, 16000)"));
  assert.ok(reviews.includes("if (publicError) return publicError.status"));
  assert.ok(reviews.includes("status === 401 || status === 403 || status === 503"));
  assert.equal(reviews.split("status: reviewErrorStatus(error)").length - 1, 2);
});
test("pickup payment cannot reopen a terminal order or overwrite paid_at", () => {
  const block = orders.slice(orders.indexOf("if (body.markPaid === true)"), orders.indexOf('if (status === "refunded")'));
  assert.ok(block.indexOf('order.payment_status === "paid"') < block.indexOf('.update({ payment_status: "paid"'));
  assert.ok(block.includes('.in("payment_status", ["unpaid", "pending"])'));
  assert.ok(block.includes('.neq("status", "cancelled")'));
  assert.ok(block.includes('.neq("status", "refunded")'));
  assert.ok(block.includes("if (!paidOrder)"));
});
test("admin status and refund updates guard concurrent payment changes", () => {
  assert.ok(orders.includes('.eq("status", order.status)'));
  assert.ok(orders.includes('.eq("payment_status", order.payment_status)'));
  assert.ok(orders.includes("if (!updatedOrder)"));
  assert.equal(orders.split('.neq("payment_status", "refunded")').length - 1, 3);
  for (const status of ["refund_failed", "refund_pending"]) {
    const index = orders.indexOf('update({ payment_status: "' + status + '"');
    assert.ok(index >= 0);
    assert.ok(orders.slice(index, index + 350).includes("if (updateError) throw updateError"));
  }
});
