// Tracking URLs are bearer credentials, not analytics dimensions.
export function safeAnalyticsPath(value: unknown): string {
  if (typeof value !== "string") return "/";
  const path = value.split(/[?#]/, 1)[0]?.trim() || "/";
  if (!path.startsWith("/") || path.startsWith("//")) return "/";
  for (const prefix of ["/commande", "/compte", "/retrait", "/restock/desinscription"]) {
    if (path === prefix || path.startsWith(prefix + "/")) return prefix;
  }
  return path.slice(0, 180);
}
