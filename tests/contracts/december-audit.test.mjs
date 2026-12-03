import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

test("paid Stripe events retry when the order lookup fails", () => {
  const code = source("src/lib/stripe.ts");
  const paid = code.slice(code.indexOf("export async function markStripeOrderPaid"), code.indexOf("export async function markStripeOrderUnpaid"));
  assert.match(paid, /const \{ data: current, error: loadError \}/);
  assert.ok(paid.indexOf("if (loadError) throw loadError;") < paid.indexOf("if (!current"));
  assert.match(source("src/app/api/stripe/webhook/route.ts"), /status: 500/);
});

test("public JSON body parser rejects non-object input before handlers dereference it", () => {
  const code = source("src/lib/public-api.ts");
  assert.match(code, /parsed === null \|\| typeof parsed !== "object" \|\| Array\.isArray\(parsed\)/);
  assert.match(code, /400, "INVALID_JSON_OBJECT"/);
  assert.ok(code.indexOf('400, "INVALID_JSON_OBJECT"') < code.indexOf("return parsed as T"));
});

test("CI Node major matches package engine", () => {
  const pkg = JSON.parse(source("package.json"));
  const major = pkg.engines.node.split(".")[0];
  assert.match(source(".github/workflows/ci.yml"), new RegExp("node-version: " + major + "\\b"));
});
