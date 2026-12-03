import type { Product } from "./types";

// The cart editor needs prices, stock, all active choices and variant labels,
// but not product marketing copy, food information or the full gallery.
export function compactCartProduct(product: Product): Product {
  return {
    id: product.id, slug: product.slug, category_id: product.category_id,
    type: product.type, name_fr: product.name_fr, name_en: product.name_en,
    description_fr: "", description_en: "",
    base_price: product.base_price, stock: product.stock,
    pickup_only: product.pickup_only, active: product.active,
    featured: product.featured, sort_order: product.sort_order,
    image_url: product.image_url, images: product.images?.slice(0, 1) ?? [],
    ideal_for: [],
    variants: product.variants.map(({id,product_id,name,packaging,weight,price,stock,active}) =>
      ({id,product_id,name,packaging,weight,price,stock,active})),
    option_groups: product.option_groups,
  };
}
