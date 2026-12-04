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
 assert.doesNotMatch(chrome, /pathname === "\/"[\s\S]*?\? children : <main>/);
 assert.match(chrome, /<SiteHeader \/>[\s\S]*?\{children\}[\s\S]*?<SiteFooter \/>/);
 for (const route of ["checkout","panier","compte","commande","retractation"]) {
   assert.match(src("src/app/"+route+"/layout.tsx"), /return <main>\{children\}<\/main>/);
 }
 assert.match(src("src/app/guides/layout.tsx"), /<main>\{children\}<\/main>/);
 assert.ok(src("tests/e2e/hydration-stability-v4803.spec.ts").includes('page.locator("main")).toHaveCount(1)'));
});

test("Christmas collection bridge overrides the seasonal eyebrow with a legible color",()=>{
 const css=src("src/app/styles/christmas-full-site-v502.css");
 assert.ok(css.includes('html[data-seasonal-theme="christmas"] .shop-collection-page-v473 .shop-collection-seo-bridge-v473 .eyebrow { color: #f3dbb4; }'));
});
