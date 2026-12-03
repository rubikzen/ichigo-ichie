import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
const src=p=>readFileSync(p,"utf8");
test("homepage LCP image is eager and explicitly high priority",()=>{
 const home=src("src/components/HomePageContent.tsx");
 assert.match(home,/loading="eager"\s+fetchPriority="high"/);
});
test("product images size to two-column mobile cards and name includes visible labels",()=>{
 const card=src("src/components/ProductCard.tsx");
 assert.ok(card.includes("(max-width: 640px) calc(50vw - 24px)"));
 assert.ok(card.includes('aria-label={[name, product.badge, gallery.length > 1 ?'));
});
test("home landmark is not nested in another main",()=>{
 const chrome=src("src/components/SiteChrome.tsx");
 assert.ok(chrome.includes('{pathname === "/" ? children : <main>{children}</main>}'));
 assert.ok(src("tests/e2e/hydration-stability-v4803.spec.ts").includes('page.locator("main")).toHaveCount(1)'));
});
