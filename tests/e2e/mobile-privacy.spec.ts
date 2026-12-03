import { expect, test } from "@playwright/test";

test("checkout and customer account exclude indexing and referrers", async ({ request }) => {
  for (const path of ["/checkout", "/compte"]) {
    const response = await request.get(path);
    expect(response.ok()).toBeTruthy();
    expect(response.headers()["x-robots-tag"]).toContain("noindex");
    expect(response.headers()["referrer-policy"]).toBe("no-referrer");
  }
  const robots = await request.get("/robots.txt");
  expect(robots.ok()).toBeTruthy();
  const body = await robots.text();
  for (const path of ["/checkout$", "/compte$", "/commande/", "/retrait/", "/restock/desinscription"]) {
    expect(body).toContain("Disallow: " + path);
  }
});

test("narrow mobile storefront pages fit the viewport", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Mobile layout only");
  for (const path of ["/", "/boutique", "/panier", "/compte"]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await expect(page.locator("body")).toBeVisible();
    const size = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(size.content, path + " horizontal overflow").toBeLessThanOrEqual(size.viewport + 2);
  }
});
