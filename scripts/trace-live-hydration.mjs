// Temporary, read-only browser trace. The React chunk is modified only inside
// this disposable diagnostic browser, never on the deployed website.
import { chromium, devices } from "@playwright/test";

const base = "https://www.ichigoichiematcha.fr";
const browser = await chromium.launch({ headless: true });
const anchor = "function rX(e){var t=Error(u(418,";
const instrumentedPrefix = 'function rX(e){try{const clean=v=>typeof v==="string"?v.slice(0,160):null;const desc=f=>f?({tag:f.tag,type:typeof f.type==="string"?f.type:typeof f.type==="function"?f.type.name:"other",className:clean(f.pendingProps?.className),id:clean(f.pendingProps?.id)}):null;const dom=n=>n?({tag:n.nodeName,className:clean(n.className),id:clean(n.id)}):null;const chain=[];for(let f=e;f&&chain.length<18;f=f.return)chain.push(desc(f));const el=r$;console.log("ICHIGO_HYDRATE_TRACE "+JSON.stringify({chain,hydrationParent:desc(rH),candidate:dom(el),candidateParent:dom(el?.parentElement),candidatePrev:dom(el?.previousSibling),candidateNext:dom(el?.nextSibling),stateNode:dom(e.stateNode),child:desc(e.child)}));}catch{}var t=Error(u(418,';
let traceCount=0;
try {
  for (let run=1; run<=3; run++) {
    const context=await browser.newContext({...devices["Pixel 7"],serviceWorkers:"block"});
    let patched=false;
    await context.route("**/*", async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.pathname.startsWith("/api/analytics")||url.pathname.startsWith("/_vercel/insights")||/(^|\.)(vercel-insights\.com|google-analytics\.com)$/.test(url.hostname))return route.abort();
      if(!["GET","HEAD","OPTIONS"].includes(request.method())) {
        if(url.origin===base&&url.pathname==="/api/reviews/summary")return route.fulfill({status:200,contentType:"application/json",body:'{"summaries":{}}'});
        return route.abort();
      }
      if(url.origin===base&&url.pathname.endsWith("/1z_qxeebph8kg.js")){
        const response=await route.fetch(),source=await response.text();
        if(source.includes(anchor)){
          patched=true;
          return route.fulfill({response,body:source.replace(anchor,instrumentedPrefix)});
        }
        return route.fulfill({response});
      }
      return route.continue();
    });
    const page=await context.newPage();
    const traces=[];
    page.on("console",message=>{
      const t=message.text();
      if(t.startsWith("ICHIGO_HYDRATE_TRACE ")){
        try{const data=JSON.parse(t.slice("ICHIGO_HYDRATE_TRACE ".length));traces.push(data);}catch{}
      }
    });
    const errors=[];
    page.on("pageerror",e=>{if(/418|hydration/i.test(e.message))errors.push("hydration");});
    const cdp=await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions",{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:90000});
    await cdp.send("Emulation.setCPUThrottlingRate",{rate:4});
    try {
      const response=await page.goto(base+"/",{waitUntil:"load",timeout:60000});
      if(!response?.ok())throw Error("HTTP "+response?.status());
      await page.waitForTimeout(3000);
      traceCount+=traces.length;
      console.log(JSON.stringify({metric:"react-fiber-trace",run,patched,errors:errors.length,traces}));
    }finally{await context.close();}
  }
}finally{await browser.close();}
console.log(JSON.stringify({metric:"react-fiber-trace-total",traceCount}));
