import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { isCanonicalCartUuid } from "../../src/lib/cart-identifier.ts";

test("cart identifiers accept canonical PostgreSQL UUIDs without restricting versions", () => {
  for (const id of ["550e8400-e29b-41d4-a716-446655440000", "0193F1A2-1234-7ABC-8123-123456789ABC", "00000000-0000-0000-0000-000000000000"]) {
    assert.equal(isCanonicalCartUuid(id), true);
  }
});

test("malformed cart identifiers are rejected", () => {
  for (const value of [null, undefined, "", {}, 123, "not-a-uuid", "550e8400e29b41d4a716446655440000", "550e8400-e29b-41d4-a716-446655440000 ", "550e8400-e29b-41d4-a716-446655440000\n", "550e8400-e29b-41d4-a716-44665544000z"]) {
    assert.equal(isCanonicalCartUuid(value), false);
  }
});

test("resolveCart validates product, variant and option UUIDs before queries", () => {
  const source = readFileSync("src/lib/order-calculation.ts", "utf8");
  const query = source.indexOf('supabase.from("products")');
  assert.ok(query > 0);
  for (const field of ["item.productId", "item.variantId", "choice.groupId", "choice.valueId"]) {
    const check = source.indexOf("isCanonicalCartUuid(" + field + ")");
    assert.ok(check > 0 && check < query, field);
  }
});
