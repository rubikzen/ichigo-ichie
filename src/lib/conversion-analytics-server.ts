import { createServiceSupabase } from "@/lib/supabase/admin";
import { consumeRateLimit } from "@/lib/public-api";
import { createHash } from "node:crypto";
import { getCommerceEnvironment } from "@/lib/runtime-environment";

export type PersistedConversionEvent = {
  event: string;
  session_id: string;
  occurred_at: string;
  path: string;
  currency?: "EUR";
  product_id?: string;
  variant_id?: string;
  source?: "product_page" | "product_modal" | "reorder";
  order_type?: "pickup" | "shipping";
  value?: number;
  quantity?: number;
  item_count?: number;
  transaction_ref?: string;
};

export async function persistConversionEvent(
  request: Request,
  record: PersistedConversionEvent,
  options: { purchaseProof?: string } = {},
) {
  const vercelEnvironment = process.env.VERCEL_ENV;
  if (
    process.env.E2E_LOCAL === "1" ||
    process.env.NODE_ENV !== "production" ||
    (vercelEnvironment && vercelEnvironment !== "production")
  ) {
    return false;
  }

  try {
    const client = createServiceSupabase();
    if (!client) return false;

    const rateLimit = await consumeRateLimit(request, client, {
      scope: "analytics:conversion:v464",
      limit: 240,
      windowSeconds: 600,
    });

    // Silent drop keeps telemetry abuse from affecting storefront behavior.
    if (!rateLimit.allowed) return false;

    if (record.event === "purchase") {
      const proof = options.purchaseProof || "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(proof)) return false;
      const { data: order, error: orderError } = await client.from("orders")
        .select("order_number,total,order_type,payment_status,status")
        .eq("public_token", proof)
        .eq("environment", getCommerceEnvironment())
        .is("archived_at", null)
        .maybeSingle();
      if (orderError || !order || order.payment_status !== "paid" || ["cancelled", "refunded"].includes(order.status)) return false;
      const ref = createHash("sha256").update(String(order.order_number)).digest("hex").slice(0, 20);
      if (record.transaction_ref !== ref) return false;
      record = { ...record, transaction_ref: ref, value: Number(order.total || 0), order_type: order.order_type === "pickup" ? "pickup" : "shipping", currency: "EUR" };
    }
    const { error } = await client.from("conversion_events").insert(record);
    if (error) {
      console.warn("[conversion:v464] persistence unavailable", error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.warn(
      "[conversion:v464] persistence failed",
      error instanceof Error ? error.message : "unknown error",
    );
    return false;
  }
}
