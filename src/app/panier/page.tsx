import { CartPageClient } from "@/components/CartPageClient";
import { getCatalog } from "@/lib/catalog";
import { compactCartProduct } from "@/lib/cart-catalog";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function CartPage() {
  const { products: catalogProducts } = await getCatalog();
  const products = catalogProducts.map(compactCartProduct);
  return <CartPageClient products={products} />;
}
