import type { CartChoice, CartItem } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
const nonempty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const optionalString = (v: unknown) => v == null || typeof v === "string";
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function validChoice(value: unknown): value is CartChoice {
  return isRecord(value) && nonempty(value.groupId) && typeof value.groupName === "string" &&
    nonempty(value.valueId) && typeof value.valueName === "string" && finite(value.priceDelta);
}

function validItem(value: unknown): value is CartItem {
  return isRecord(value) && nonempty(value.key) && nonempty(value.productId) &&
    typeof value.name === "string" && typeof value.pickupOnly === "boolean" &&
    optionalString(value.variantId) && optionalString(value.imageUrl) &&
    optionalString(value.bundleId) && optionalString(value.bundleGroupId) &&
    finite(value.unitPrice) && value.unitPrice >= 0 &&
    typeof value.quantity === "number" && Number.isSafeInteger(value.quantity) && value.quantity > 0 &&
    Array.isArray(value.choices) && value.choices.every(validChoice);
}

/** Storage is untrusted. Keep well-formed lines and do not turn a broken
 * paired bundle into a partially restored discounted purchase. The order
 * API still checks authoritative products, price, stock and promotions. */
export function parsePersistedCart(raw: string | null): CartItem[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const invalidBundles = new Set<string>();
    const items: CartItem[] = [];
    for (const line of parsed) {
      if (!validItem(line) || seen.has(line.key)) {
        if (isRecord(line) && nonempty(line.bundleGroupId)) invalidBundles.add(line.bundleGroupId);
        continue;
      }
      seen.add(line.key);
      items.push(line);
    }
    return items.filter(line => !line.bundleGroupId || !invalidBundles.has(line.bundleGroupId));
  } catch {
    return [];
  }
}
