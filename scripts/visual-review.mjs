import { chromium, devices } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const base="https://www.ichigoichiematcha.fr";
await mkdir("visual-review",{recursive:true});
const browser=await chromium.launch({headless:true});
try {
 for(const [mode,opts] of [["desktop",{viewport:{width:1440,height:900},deviceScaleFactor:1}],["mobile",{...devices["Pixel 7"],deviceScaleFactor:1}]]) {
  const context=await browser.newContext({...opts,serviceWorkers:"block",locale:"fr-FR"});
  // No order, payment, analytics, contact, or other writes are permitted.
  await context.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.pathname.startsWith("/api/analytics")||u.pathname.startsWith("/_vercel/insights")||/analytics|vercel-insights/.test(u.hostname))return route.abort();
   if(!["GET","HEAD","OPTIONS"].includes(req.method()) && !(u.origin===base&&u.pathname==="/api/reviews/summary"))return route.abort();
   return route.continue();
  });
  const page=await context.newPage();
  async function capture(name,route,full=true){
   if(route) {const response=await page.goto(base+route,{waitUntil:"load",timeout:45000});if(!response?.ok())throw Error("HTTP "+response?.status()+" "+route);}
   await page.waitForTimeout(1000);
   await page.screenshot({path:"visual-review/"+mode+"-"+name+".png",animations:"disabled",fullPage:false});
   if(full)await page.screenshot({path:"visual-review/"+mode+"-"+name+"-full.png",animations:"disabled",fullPage:true});
   console.log(JSON.stringify({mode,name,route:new URL(page.url()).pathname,viewport:page.viewportSize(),documentHeight:await page.evaluate(()=>document.documentElement.scrollHeight)}));
  }
  await capture("home","/");
  await capture("shop","/boutique");
  // Choose a purchasable, single-format item; adding to the browser cart is local.
  const candidates=page.locator(".shop-collection-grid-v473 .product-card");
  let href=null;
  for(let i=0;i<await candidates.count();i++){
   const card=candidates.nth(i),b=card.getByRole("button",{name:/^Ajouter\b/i});
   if(await b.count()&&await b.first().isEnabled()){
    href=await card.locator('a[href^="/boutique/"]').first().getAttribute("href");
    if(href)break;
   }
  }
  if(!href)throw Error("No purchasable single-format product found");
  await capture("product",href);
  const purchase=page.locator("[data-product-purchase-v432]");
  const add=purchase.getByRole("button",{name:/^Ajouter\b/i}).first();
  await add.click({timeout:8000});
  await page.waitForTimeout(600);
  await capture("cart","/panier");
  await capture("checkout","/checkout");
  console.log(JSON.stringify({mode,cartEmpty:await page.getByRole("heading",{name:"Votre panier est vide",exact:true}).count()}));
  await context.close();
 }
}finally{await browser.close();}
