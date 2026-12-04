import { chromium, devices } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const base="https://www.ichigoichiematcha.fr";
await mkdir("visual-review",{recursive:true});
// Do not collect the old release while Vercel is switching production aliases.
const deadline=Date.now()+120000;
let releaseReady=false;
while(Date.now()<deadline){
  const response=await fetch(base+"/",{cache:"no-store",signal:AbortSignal.timeout(12000)}).catch(()=>null);
  const html=response?.ok?await response.text():"";
  if(/class="button primary" href="\/boutique"/.test(html)){releaseReady=true;break;}
  await new Promise(resolve=>setTimeout(resolve,5000));
}
if(!releaseReady)throw Error("New homepage CTA not present on production; do not mix versions.");
const browser=await chromium.launch({headless:true});
try {
 for(const [mode,opts] of [["desktop",{viewport:{width:1440,height:900},deviceScaleFactor:1}],["mobile",{...devices["Pixel 7"],deviceScaleFactor:1}],["small-mobile",{...devices["iPhone SE"],deviceScaleFactor:1,viewport:{width:375,height:667}}],["narrow-mobile",{...devices["Pixel 7"],deviceScaleFactor:1,viewport:{width:320,height:640}}]]) {
  const context=await browser.newContext({...opts,serviceWorkers:"block",locale:"fr-FR"});
  // No order, payment, analytics, contact, or other writes are permitted.
  await context.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.pathname.startsWith("/api/analytics")||u.pathname.startsWith("/_vercel/insights")||/analytics|vercel-insights/.test(u.hostname))return route.abort();
   if(!["GET","HEAD","OPTIONS"].includes(req.method()) && !(u.origin===base&&u.pathname==="/api/reviews/summary"))return route.abort();
   return route.continue();
  });
  const page=await context.newPage();
  let hydrationErrors=0;
  page.on("pageerror",e=>{if(/minified react error #418|hydration|react.dev\/errors\/418/i.test(e.message))hydrationErrors++;});
  async function capture(name,route,full=true){
   if(route) {const response=await page.goto(base+route,{waitUntil:"load",timeout:45000});if(!response?.ok())throw Error("HTTP "+response?.status()+" "+route);}
   await page.waitForTimeout(1000);
   await page.screenshot({path:"visual-review/"+mode+"-"+name+".png",animations:"disabled",fullPage:false});
   if(full)await page.screenshot({path:"visual-review/"+mode+"-"+name+"-full.png",animations:"disabled",fullPage:true});
   const layout=await page.evaluate(()=>{
     const rect=selector=>{
       const e=document.querySelector(selector);if(!e)return null;
       const r=e.getBoundingClientRect();
       if(!r.width||!r.height)return null;
       const x=r.left+r.width/2,y=r.top+r.height/2;
       const hit=x>=0&&y>=0&&x<innerWidth&&y<innerHeight?document.elementFromPoint(x,y):null;
       return {top:Math.round(r.top),bottom:Math.round(r.bottom),height:Math.round(r.height),unobscured:Boolean(hit&&(e===hit||e.contains(hit)))};
     };
     return {documentHeight:document.documentElement.scrollHeight,overflow:Math.max(0,document.documentElement.scrollWidth-document.documentElement.clientWidth),hero:rect(".hero-mobile-v260 .hero-visual-v224"),primaryCTA:rect(".hero-actions-v224 a.primary"),firstCard:rect(".shop-collection-grid-v473 .product-card"),price:rect(".product-page-price-preview-v515"),form:rect(".checkout-form-v481"),summary:rect(".checkout-summary-v481"),shippingLabel:document.querySelector(".checkout-mobile-overview-v481 small")?.textContent?.trim()??null,footerColumns:getComputedStyle(document.querySelector(".footer-main-v226")??document.body).gridTemplateColumns,mainCount:document.querySelectorAll("main").length};
   });
   console.log(JSON.stringify({metric:"visual-layout",mode,name,route:new URL(page.url()).pathname,viewport:page.viewportSize(),hydrationErrors,...layout}));
   if(layout.overflow>1)throw Error(mode+" "+name+" horizontal overflow");
   if(hydrationErrors)throw Error(mode+" "+name+" hydration regression");
   if(mode!=="desktop"&&name==="checkout"&&(!layout.form||!layout.summary||layout.form.top>=layout.summary.top))throw Error("Checkout form does not precede summary");
  }
  await capture("home","/",mode==="desktop"||mode==="mobile");
  await capture("shop","/boutique",mode==="desktop"||mode==="mobile");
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
  await capture("product",href,mode==="desktop"||mode==="mobile");
  const purchase=page.locator("[data-product-purchase-v432]");
  const add=purchase.getByRole("button",{name:/^Ajouter\b/i}).first();
  await add.click({timeout:8000});
  await page.waitForTimeout(600);
  await capture("cart","/panier",mode==="desktop"||mode==="mobile");
  await capture("checkout","/checkout",mode==="desktop"||mode==="mobile");
  console.log(JSON.stringify({mode,cartEmpty:await page.getByRole("heading",{name:"Votre panier est vide",exact:true}).count()}));
  await context.close();
 }
}finally{await browser.close();}
