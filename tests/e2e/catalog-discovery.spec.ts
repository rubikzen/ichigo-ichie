import { expect, test } from "@playwright/test";
test("catalog search has an empty state and resets without navigating", async ({page})=>{
  await page.goto("/boutique", {waitUntil:"domcontentloaded"});
  const search=page.getByRole("searchbox",{name:/rechercher un produit|find a product/i});
  await expect(search).toBeVisible();
  await search.fill("no-such-matcha-zzzz-514");
  await expect(page.locator(".shop-collection-grid-v473 .product-card")).toHaveCount(0);
  await expect(page.locator(".shop-collection-empty-v473")).toContainText(/aucun résultat|no matches/i);
  await page.getByRole("button",{name:/réinitialiser|reset filters/i}).click();
  await expect(search).toHaveValue("");
  await expect(page.locator(".shop-collection-grid-v473 .product-card").first()).toBeVisible();
  await expect(page).toHaveURL(/\/boutique$/);
});
