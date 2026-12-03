import type { Product } from "./types";

export function catalogStock(product: Pick<Product, "variants" | "stock">): number {
  const active = product.variants.filter(variant => variant.active);
  return active.length
    ? active.reduce((sum, variant) => sum + Math.max(0, Number(variant.stock) || 0), 0)
    : Math.max(0, Number(product.stock) || 0);
}

export function prioritizeFeatured<T extends Pick<Product, "featured" | "stock" | "variants">>(products: T[]): T[] {
  // Preserve configured ordering within each tier; purchasable featured
  // products first, then other purchasable products, then sold-out products.
  const rank = (p: T) => catalogStock(p) > 0 ? (p.featured ? 0 : 1) : (p.featured ? 2 : 3);
  return [...products].sort((a,b) => rank(a)-rank(b));
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export function matchesCatalogSearch(product: Product, query: string): boolean {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const searchable = normalize([
    product.name_fr, product.name_en, product.slug, product.origin, product.cultivar,
    product.badge, ...product.ideal_for,
    ...product.variants.filter(v => v.active).flatMap(v => [v.name, v.weight]),
  ].filter(Boolean).join(" "));
  return words.every(word => searchable.includes(word));
}
