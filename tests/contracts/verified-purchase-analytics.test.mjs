import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const src=p=>readFileSync(p,"utf8");
test("purchase proof is never put into browser analytics events",()=>{
  const client=src("src/lib/conversion-analytics.ts");
  assert.ok(client.indexOf('new CustomEvent("ichigo:conversion"')<client.indexOf("purchase_proof: options.purchaseProof"));
  assert.ok(client.includes('event === "purchase" && options.purchaseProof'));
});
test("purchase ingestion only persists canonical amounts for a verified paid order",()=>{
  const server=src("src/lib/conversion-analytics-server.ts");
  const guard=server.slice(server.indexOf('if (record.event === "purchase")'),server.indexOf('from("conversion_events").insert'));
  for(const check of ['.eq("public_token", proof)','.eq("environment", getCommerceEnvironment())','order.payment_status !== "paid"','record.transaction_ref !== ref','value: Number(order.total || 0)'])assert.ok(guard.includes(check),check);
  assert.doesNotMatch(guard,/record\s*=\s*\{[^}]*purchaseProof/);
});
test("admin purchase revenue excludes unverified, repeated and refunded transactions",()=>{
  const route=src("src/app/api/admin/analytics/conversion/route.ts");
  for(const check of ['.eq("payment_status", "paid")','.is("archived_at", null)','seenPurchases.has(ref)','verifiedAmounts.has(ref)','verifiedAmounts.get(row.transaction_ref!)','row.session_id.startsWith("traffic-")'])assert.ok(route.includes(check),check);
});
