// The original order can be recovered for at most 30 minutes.
export const EXPIRED_ORDER_RECOVERY_MAX_AGE_MS = 30 * 60 * 1000;

export function isHistoricalExpiredOrder(order: {
  payment_status: string;
  created_at: string;
  status: string;
  payment_method?: string | null;
}, now = Date.now()): boolean {
  if (order.payment_method === "pickup" || !["pending", "cancelled"].includes(order.status) ||
      !["pending", "unpaid", "failed", "expired"].includes(order.payment_status)) return false;
  const createdAt = Date.parse(order.created_at);
  return Number.isFinite(createdAt) && now - createdAt >= EXPIRED_ORDER_RECOVERY_MAX_AGE_MS;
}
