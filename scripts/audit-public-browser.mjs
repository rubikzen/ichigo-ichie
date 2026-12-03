// Production-only, public browser diagnostics. Never create orders, contacts,
// payment sessions or write analytics. The known hydration issue is reported,
// rather than silently hidden or made a false hard failure during diagnosis.
import { chromium, devices } from "@playwright/test";

const base = "https://www.ichigoichiematcha.fr";
const browser = await chromium.launch({ headless: true });
const signatures = /minified react error #418|react\.dev\/errors\/418|hydration failed|hydration mismatch|server.rendered (?:html|text)|did(?:n't| not) match/i;

try {
  for (const mode of ["desktop", "mobile-slow"]) {
    for (const route of ["/", "/boutique", "/panier", "/checkout"]) {
      const context = await browser.newContext({
        ...(mode === "mobile-slow" ? devices["Pixel 7"] : devices["Desktop Chrome"]),
        serviceWorkers: "block",
      });
      await context.route("**/*", async requestRoute => {
        const request = requestRoute.request();
        const url = new URL(request.url());
        if (url.pathname.startsWith("/api/analytics/") ||
            /(^|\.)(vercel-insights\.com|google-analytics\.com)$/.test(url.hostname)) {
          return requestRoute.abort();
        }
        if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
          // Reviews are a read-only POST endpoint, but no writes are allowed
          // in this diagnostic. Returning an empty summary avoids console noise.
          if (url.origin === base && url.pathname === "/api/reviews/summary") {
            return requestRoute.fulfill({ status: 200, contentType: "application/json", body: '{"summaries":{}}' });
          }
          return requestRoute.abort();
        }
        return requestRoute.continue();
      });
      const page = await context.newPage();
      const hydrationErrors = new Set();
      const stripeResources = new Set();
      const inspect = message => {
        if (signatures.test(String(message))) hydrationErrors.add("react-hydration");
      };
      page.on("pageerror", error => inspect(error.message));
      page.on("console", message => {
        if (["warning","error"].includes(message.type())) inspect(message.text());
      });
      page.on("request", request => {
        const url = new URL(request.url());
        if (/(^|\.)(stripe\.com|stripe\.network)$/.test(url.hostname)) stripeResources.add(url.hostname);
      });
      if (mode === "mobile-slow") {
        const cdp = await context.newCDPSession(page);
        await cdp.send("Network.enable");
        await cdp.send("Network.emulateNetworkConditions", { offline:false, latency:150, downloadThroughput:200000, uploadThroughput:90000 });
        await cdp.send("Emulation.setCPUThrottlingRate", { rate:4 });
      }
      try {
        const response = await page.goto(base + route, { waitUntil:"load", timeout:60000 });
        if (!response?.ok()) throw Error(route + " HTTP " + response?.status());
        await page.waitForTimeout(2500);
        const layout = await page.evaluate(() => ({
          mainCount:document.querySelectorAll("main").length,
          nestedMain:document.querySelectorAll("main main").length,
          productCards:document.querySelectorAll(".product-card").length,
          horizontalOverflow:Math.max(0,document.documentElement.scrollWidth-document.documentElement.clientWidth),
        }));
        console.log(JSON.stringify({metric:"production-browser-audit",mode,route,http:response.status(),hydrationError:hydrationErrors.size>0,stripeHosts:[...stripeResources].sort(),...layout}));
      } finally { await context.close(); }
    }
  }
} finally { await browser.close(); }
