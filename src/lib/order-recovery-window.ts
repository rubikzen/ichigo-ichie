// Historical expired quotes must not be reopened indefinitely at old prices.
export const EXPIRED_ORDER_RECOVERY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function isHistoricalExpiredOrder(order: {
  payment_status: string;
  created_at: string;
  status: string;
}, now = Date.now()): boolean {
  if (order.status !== "pending" || order.payment_status !== "expired") return false;
  const createdAt = Date.parse(order.created_at);
  return Number.isFinite(createdAt) && now - createdAt >= EXPIRED_ORDER_RECOVERY_MAX_AGE_MS;
}
