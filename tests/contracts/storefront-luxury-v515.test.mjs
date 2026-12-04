import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
const src=p=>readFileSync(p,"utf8");
const css=src("src/app/styles/storefront-luxury-v515.css");
test("minimal luxury styles stay scoped to storefront and load last",()=>{
 assert.ok(src("src/app/globals.css").trim().endsWith('@import "./styles/storefront-luxury-v515.css";'));
 assert.match(css,/hero-mobile-v260.*hero-visual-v224/);
 assert.match(css,/clamp\(180px,27dvh,245px\)/);
 assert.match(css,/checkout-form-v481 \{ order:0 !important/);
 assert.doesNotMatch(css,/\.admin-|\.staff-|\/api\/orders/);
});
test("shop speaks to the customer and homepage CTA links to the dedicated shop",()=>{
 assert.doesNotMatch(src("src/components/ShopCollectionContent.tsx"),/exactement les mêmes données|live Shop catalogue/);
 assert.match(src("src/components/HomePageContent.tsx"),/className="button primary" href="\/boutique"/);
});
test("product mobile price and availability are derived from the active stocked catalogue",()=>{
 const p=src("src/components/ProductPageContent.tsx");
 assert.match(p,/activeFormats\.filter\(variant => variant\.stock > 0\)/);
 assert.match(p,/soldOut \? \(language === "fr" \? "Épuisé"/);
 assert.match(p,/<ProductCard product=\{product\} purchaseOnly \/>/);
});
test("checkout explicitly marks amounts without a delivery quote and retains readiness gates",()=>{
 const p=src("src/app/checkout/page.tsx");
 assert.match(p,/shippingPricePending = orderType === "shipping" && \(quoteLoading \|\| !selectedShipping\)/);
 assert.match(p,/Hors livraison/);
 assert.match(p,/!selectedShipping \? \(language === "fr" \? "À calculer"/);
 assert.match(p,/disabled=\{submitDisabled \|\| modeSubmitBlocked\}/);
 assert.match(p,/canShip && canPickup/);
});
