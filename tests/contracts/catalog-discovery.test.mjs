import assert from "node:assert/strict";
import test from "node:test";
import { catalogStock, prioritizeFeatured, matchesCatalogSearch } from "../../src/lib/catalog-discovery.ts";
const p=(name,stock,featured=false,variants=[])=>({name_fr:name,name_en:name,slug:name,stock,featured,variants,ideal_for:[],origin:"Uji"});
test("featured order prioritizes available products without mutating source",()=>{
  const rows=[p("Sold out",0,true),p("Available",4),p("Featured",5,true)];
  assert.deepEqual(prioritizeFeatured(rows).map(p=>p.name_fr),["Featured","Available","Sold out"]);
  assert.equal(rows[0].name_fr,"Sold out");
});
test("stock uses active variants, not parent stock when variants exist",()=>{
  assert.equal(catalogStock(p("Matcha",99,false,[{active:true,stock:0},{active:false,stock:4}])),0);
});
test("catalog search ignores accents and supports multiple words",()=>{
  const product=p("Thé cérémonie",4);
  assert.equal(matchesCatalogSearch(product,"the ceremonie uji"),true);
  assert.equal(matchesCatalogSearch(product,"mangue"),false);
  assert.equal(matchesCatalogSearch(product,""),true);
});
