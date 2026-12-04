import type { SupabaseClient } from "@supabase/supabase-js";

export type FulfilmentMode = "pickup" | "shipping";

export function checkoutFulfilmentModes(settings: Record<string, string | undefined>) {
  return {
    pickupEnabled: settings.checkout_pickup_enabled !== "false",
    shippingEnabled: settings.checkout_shipping_enabled !== "false",
  };
}

// Do not use the cached storefront settings for this decision. An admin
// disabling a mode must immediately block new orders at the server.
export async function loadCheckoutFulfilmentModes(supabase: SupabaseClient) {
  const { data, error } = await supabase.from("site_settings")
    .select("key,value")
    .in("key", ["checkout_pickup_enabled", "checkout_shipping_enabled"]);
  if (error) throw error;
  const settings = Object.fromEntries((data ?? []).map((row) => [row.key, String(row.value ?? "")]));
  return checkoutFulfilmentModes(settings);
}

export function checkoutFulfilmentError(
  mode: FulfilmentMode,
  availability: ReturnType<typeof checkoutFulfilmentModes>,
) {
  if (mode === "pickup" && !availability.pickupEnabled) {
    return "Le retrait boutique est temporairement indisponible.";
  }
  if (mode === "shipping" && !availability.shippingEnabled) {
    return "La livraison est temporairement indisponible.";
  }
  return null;
}


// Display-only copy. Checkout and the order API remain authoritative.
type StorefrontLanguage = "fr" | "en";
type StorefrontSettings = Record<string, string | undefined>;
export function storefrontFulfilmentLabel(settings: StorefrontSettings, pickupOnly: boolean, language: StorefrontLanguage) {
  const { pickupEnabled, shippingEnabled } = checkoutFulfilmentModes(settings);
  const fr = language === "fr";
  if (!pickupOnly && shippingEnabled) return { available: true, mode: "shipping", label: fr ? "Livraison France métropolitaine" : "Delivery across metropolitan France" };
  if (pickupEnabled) return { available: true, mode: "pickup", label: fr ? "Retrait à Nice" : "Pickup in Nice" };
  return { available: false, mode: "unavailable", label: pickupOnly ? (fr ? "Retrait non disponible" : "Pickup unavailable") : (fr ? "Commande temporairement indisponible" : "Ordering temporarily unavailable") };
}

export function storefrontAnnouncement(settings: StorefrontSettings, language: StorefrontLanguage) {
  const fr = language === "fr";
  const configured = settings[fr ? "announcement_fr" : "announcement_en"] || settings.announcement_fr || "";
  // Preserve custom CMS messages. Only replace the known default banner.
  if (configured !== "Boutique en ligne · Retrait à Nice" && configured !== "Online shop · Pickup in Nice") return configured;
  const { pickupEnabled, shippingEnabled } = checkoutFulfilmentModes(settings);
  if (pickupEnabled) return fr ? "Boutique en ligne · Retrait à Nice" : "Online shop · Pickup in Nice";
  if (shippingEnabled) return fr ? "Boutique en ligne · Livraison en France" : "Online shop · Delivery in France";
  return fr ? "Ichigo Ichie · Maison de matcha à Nice" : "Ichigo Ichie · Matcha house in Nice";
}
