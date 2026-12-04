import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { storefrontFulfilmentLabel, storefrontAnnouncement } from "../../src/lib/checkout-fulfilment.ts";
const setting=(pickup,shipping)=>({checkout_pickup_enabled:String(pickup),checkout_shipping_enabled:String(shipping),announcement_fr:"Boutique en ligne · Retrait à Nice",announcement_en:"Online shop · Pickup in Nice"});
test("storefront default banner follows actual enabled delivery methods",()=>{
 assert.equal(storefrontAnnouncement(setting(false,true),"fr"),"Boutique en ligne · Livraison en France");
 assert.equal(storefrontAnnouncement(setting(false,true),"en"),"Online shop · Delivery in France");
 assert.equal(storefrontAnnouncement(setting(true,false),"fr"),"Boutique en ligne · Retrait à Nice");
 assert.equal(storefrontAnnouncement(setting(false,false),"en"),"Ichigo Ichie · Matcha house in Nice");
 assert.equal(storefrontAnnouncement({...setting(false,true),announcement_fr:"Bienvenue chez nous"},"fr"),"Bienvenue chez nous");
});
test("product and cart labels never promise a disabled method",()=>{
 for(const language of ["fr","en"]){
  assert.equal(storefrontFulfilmentLabel(setting(false,true),false,language).mode,"shipping");
  assert.equal(storefrontFulfilmentLabel(setting(false,true),true,language).available,false);
  assert.equal(storefrontFulfilmentLabel(setting(true,false),false,language).mode,"pickup");
  assert.equal(storefrontFulfilmentLabel(setting(false,false),false,language).available,false);
 }
});
test("all three storefront surfaces consume shared display helper",()=>{
 assert.match(readFileSync("src/components/SiteHeader.tsx","utf8"),/storefrontAnnouncement\(settings, language\)/);
 assert.match(readFileSync("src/components/ProductPageContent.tsx","utf8"),/storefrontFulfilmentLabel\(settings, product.pickup_only, language\)/);
 assert.match(readFileSync("src/components/CartPageClient.tsx","utf8"),/storefrontFulfilmentLabel\(settings, item.pickupOnly, language\)/);
});
