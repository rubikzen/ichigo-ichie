import assert from "node:assert/strict";
import test from "node:test";
import { parsePersistedCart } from "../../src/lib/persisted-cart.ts";
const line={key:"good",productId:"p",name:"Matcha",unitPrice:14,quantity:2,pickupOnly:false,choices:[]};
test("malformed cart JSON or non-array values are safe",()=>{
 for(const raw of [null,"not json","null","{}","42",'{"items":null}']) assert.deepEqual(parsePersistedCart(raw),[]);
});
test("valid lines survive mixed corrupt entries",()=>{
 const data=[null,line,{...line,key:"bad",quantity:-1},{...line,key:"bad2",choices:null},{...line,key:"bad3",unitPrice:"12"},{...line,key:"bad4",quantity:1.5}];
 assert.deepEqual(parsePersistedCart(JSON.stringify(data)),[line]);
});
test("duplicate keys do not create duplicate rows",()=>{
 assert.deepEqual(parsePersistedCart(JSON.stringify([line,line])),[line]);
});
test("invalid bundle member discards its compromised group, not unrelated items",()=>{
 const bundle={...line,key:"a",bundleId:"ritual",bundleGroupId:"group"};
 assert.deepEqual(parsePersistedCart(JSON.stringify([line,bundle,{...bundle,key:"b",quantity:0}])),[line]);
});
