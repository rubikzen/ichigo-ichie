import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { compactCartProduct } from "../../src/lib/cart-catalog.ts";
const src=p=>readFileSync(p,"utf8");
test("cart projection retains purchasing fields and omits marketing payload",()=>{
 const original={id:"p",slug:"p",category_id:"c",type:"product",name_fr:"Thé",name_en:"Tea",description_fr:"long",description_en:"long",long_description_fr:"secret",base_price:12,stock:3,pickup_only:false,active:true,featured:false,sort_order:1,images:[{id:"a"},{id:"b"}],ideal_for:["latte"],variants:[{id:"v",product_id:"p",name:"30g",price:14,stock:2,active:true,sku:"sku"}],option_groups:[{id:"g",values:[{id:"x",price_delta:1}]}]};
 const compact=compactCartProduct(original);
 assert.equal(compact.stock,3);assert.equal(compact.variants[0].stock,2);assert.equal(compact.variants[0].price,14);
 assert.deepEqual(compact.option_groups,original.option_groups);
 assert.equal(compact.images.length,1);assert.equal(compact.long_description_fr,undefined);assert.equal(compact.variants[0].sku,undefined);
 assert.equal(original.images.length,2);
 assert.ok(src("src/app/panier/page.tsx").includes("catalogProducts.map(compactCartProduct)"));
});
test("refund webhook retrieves current Stripe state and refuses mismatched full-refund evidence",()=>{
 const route=src("src/app/api/stripe/webhook/route.ts");
 for(const guard of ['stripe.refunds.retrieve(notifiedRefund.id)','syncRefund(supabase, currentRefund, event.livemode)','intentId !== order.stripe_payment_intent_id','refund.amount !== Math.round(Number(order.total) * 100)','refund.currency !== "eur"','livemode !== (order.environment === "live")'])assert.ok(route.includes(guard),guard);
 assert.ok(route.indexOf('refund.amount !== Math.round')<route.indexOf('payment_status: "refunded"'));
});
test("contact reads settings reliably and logs acceptance without personal details",()=>{
 const route=src("src/app/api/contact/route.ts");
 assert.ok(route.includes("if (settingsError) throw settingsError"));
 assert.ok(route.includes('console.info("Contact notification accepted", { messageId: inserted.id })'));
 assert.ok(route.includes('"Idempotency-Key": `contact-${inserted.id}`'));
});
