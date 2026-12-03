type PaidOrderSnapshot = {
  id: string;
  order_number: string;
  total: number | string;
  environment: string;
  payment_method: string;
};

type StripeSessionEvidence = {
  metadata?: Record<string, string> | null;
  amount_total: number | null;
  currency: string | null;
  livemode: boolean;
  payment_status: string;
  payment_intent: string | { id: string } | null;
};

export function paymentEvidenceMismatch(order: PaidOrderSnapshot, session: StripeSessionEvidence): string | null {
  if (session.metadata?.order_id !== order.id || session.metadata?.order_number !== order.order_number) return "order";
  if (!["live", "test"].includes(order.environment) || session.livemode !== (order.environment === "live")) return "environment";
  if (order.payment_method !== "online" || session.payment_status !== "paid") return "payment_status";
  const amount = Math.round(Number(order.total) * 100);
  if (!Number.isSafeInteger(amount) || amount <= 0 || session.amount_total !== amount) return "amount";
  if (session.currency?.toLowerCase() !== "eur") return "currency";
  if (!(typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id)) return "payment_intent";
  return null;
}
