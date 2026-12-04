import { expect, test } from "@playwright/test";

test("mobile storefront reduces hero image height while retaining the dedicated shop CTA", async ({page}, info) => {
  test.skip(!info.project.name.includes("mobile"), "Mobile layout only");
  await page.goto("/");
  const hero = page.locator(".hero-mobile-v260");
  await expect(hero.locator(".hero-actions-v224 a.primary")).toHaveAttribute("href","/boutique");
  const height = await hero.locator(".hero-visual-v224").evaluate(el=>el.getBoundingClientRect().height);
  expect(height).toBeLessThanOrEqual(246);
  await expect(page.locator(".matcha-explore-nav-v472")).toHaveCount(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("mobile shop uses natural information flow instead of empty fixed slots", async ({page}, info) => {
  test.skip(!info.project.name.includes("mobile"), "Mobile layout only");
  await page.goto("/boutique");
  const card = page.locator(".shop-collection-grid-v473 .product-card").first();
  await expect(card).toBeVisible();
  expect(await card.locator(".product-copy").evaluate(el=>getComputedStyle(el).display)).toBe("flex");
  const title=card.locator('a.product-title-link-v4792');
  const href=await title.getAttribute("href");
  expect(href).toMatch(/^\/boutique\//);
  await page.goto(href!);
  await expect(page.locator(".product-page-price-preview-v515")).toBeVisible();
  await expect(page.locator(".product-page-price-preview-v515 strong")).not.toHaveText("");
});

test("checkout makes unquoted shipping explicit and shows the form before the summary on mobile", async ({page}, info) => {
  await page.addInitScript(() => {
    localStorage.setItem("ichigo-ichie-v2-cart", JSON.stringify([{
      key:"visual-review-fixture",productId:"visual-review-fixture",name:"Matcha test",unitPrice:49,quantity:1,pickupOnly:false,choices:[]
    }]));
  });
  await page.route("**/api/orders",r=>r.abort());
  await page.goto("/checkout");
  await expect(page.locator(".checkout-form-v481")).toBeVisible();
  const shipping=page.locator('input[name="orderType"][value="shipping"]');
  if(await shipping.isEnabled()) {
    await shipping.check();
    await expect(page.locator(".shipping-total-line")).toContainText(/À calculer|To be calculated/);
    await expect(page.locator(".checkout-total")).toContainText(/Hors livraison|Excl. shipping/);
  }
  if(info.project.name.includes("mobile")) {
    const y1=await page.locator(".checkout-form-v481").evaluate(el=>el.getBoundingClientRect().top);
    const y2=await page.locator(".checkout-summary-v481").evaluate(el=>el.getBoundingClientRect().top);
    expect(y1).toBeLessThan(y2);
  }
});

test("320px homepage keeps primary shopping CTA clear of bottom dock", async ({page}, info) => {
  test.skip(!info.project.name.includes("mobile"), "Mobile layout only");
  await page.setViewportSize({width:320,height:640});
  await page.goto("/");
  const cta=page.locator(".hero-actions-v224 a.primary");
  await expect(cta).toBeVisible();
  await expect.poll(async()=>cta.evaluate(el=>{
    const r=el.getBoundingClientRect();
    const x=r.left+r.width/2,y=r.top+r.height/2;
    const hit=document.elementFromPoint(x,y);
    return y>0 && y<innerHeight && Boolean(hit&&(el===hit||el.contains(hit)));
  })).toBe(true);
});
