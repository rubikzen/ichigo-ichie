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
      // Observe replacement of public structural nodes from before React runs.
      // No text, customer values, arbitrary attributes or full DOM are retained.
      await context.addInitScript(() => {
        const sections = [
          ["hero", ".hero-v224"], ["featured", ".home-featured-v218"],
          ["shop", "#boutique"], ["menu", "#menu"], ["ritual", ".ritual-bundle-v465"],
          ["story", "#maison"], ["contact", "#contact"], ["main", "main"],
        ];
        const removed = Object.create(null);
        window.__ichigoRemovedSections = removed;
        const observer = new MutationObserver(records => {
          for (const record of records) {
            for (const node of record.removedNodes) {
              if (node.nodeType !== Node.ELEMENT_NODE) continue;
              for (const [name, selector] of sections) {
                if (node.matches(selector) || node.querySelector(selector)) {
                  removed[name] = Math.min(100, (removed[name] ?? 0) + 1);
                }
              }
            }
          }
        });
        observer.observe(document, { childList:true, subtree:true });
      });
      const page = await context.newPage();
      const hydrationErrors = new Set();
      const hydrationDetails = new Map();
      const stripeResources = new Set();
      // Capture only React's numeric code, mismatch category and hashed-looking
      // JS chunk filenames. Do not log arbitrary error text, URLs or page content.
      const inspect = (message, stack = "") => {
        const value = String(message);
        if (!signatures.test(value)) return;
        hydrationErrors.add("react-hydration");
        const code = value.match(/(?:Minified React error #|react\.dev\/errors\/)(\d+)/i)?.[1] ?? null;
        let category = /server.rendered text/i.test(value) ? "text" : /server.rendered html/i.test(value) ? "html" : "unknown";
        const args = value.match(/https:\/\/react\.dev\/errors\/\d+\?[^\s]+/)?.[0];
        if (args) {
          const first = new URL(args).searchParams.get("args[]");
          if (first && /^(text|HTML)$/i.test(first.trim())) category = first.trim().toLowerCase();
        }
        const chunks = [...new Set(String(stack).match(/\b[a-zA-Z0-9_-]{8,80}\.js:\d+:\d+/g) ?? [])].slice(0, 8);
        const detail = { code, category, chunks };
        hydrationDetails.set(JSON.stringify(detail), detail);
      };
      page.on("pageerror", error => inspect(error.message, error.stack));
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
        const rawHtml = await response.text();
        const serverLandmarks = await page.evaluate(html => {
          const doc = new DOMParser().parseFromString(html,"text/html");
          return {ssrMainCount:doc.querySelectorAll("main").length,ssrNestedMain:doc.querySelectorAll("main main").length,ssrExploreCount:doc.querySelectorAll(".matcha-explore-nav-v472").length};
        }, rawHtml);
        await page.waitForTimeout(2500);
        const layout = await page.evaluate(() => ({
          mainCount:document.querySelectorAll("main").length,
          exploreCount:document.querySelectorAll(".matcha-explore-nav-v472").length,
          nestedMain:document.querySelectorAll("main main").length,
          productCards:document.querySelectorAll(".product-card").length,
          horizontalOverflow:Math.max(0,document.documentElement.scrollWidth-document.documentElement.clientWidth),
          replacedSections:window.__ichigoRemovedSections ?? {},
        }));
        console.log(JSON.stringify({metric:"production-browser-audit",mode,route,http:response.status(),hydrationError:hydrationErrors.size>0,hydrationDetails:[...hydrationDetails.values()],stripeHosts:[...stripeResources].sort(),...serverLandmarks,...layout}));
      } finally { await context.close(); }
    }
  }
} finally { await browser.close(); }
