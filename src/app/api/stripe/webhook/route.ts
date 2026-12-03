import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createServiceSupabase } from "@/lib/supabase/admin";
import { getStripeServer, markStripeOrderPaid, markStripeOrderUnpaid } from "@/lib/stripe";
import { sendOrderEmail } from "@/lib/order-email";
import { issueAndEmailCreditNote } from "@/lib/invoice";
import { PAYMENT_PENDING_SOURCE_STATES } from "@/lib/stripe-order-transitions";

export const runtime = "nodejs";

async function syncRefund(supabase: NonNullable<ReturnType<typeof createServiceSupabase>>, refund: Stripe.Refund, livemode: boolean) {
  const orderId = refund.metadata?.order_id;
  if (!orderId) return;
  const { data: order, error } = await supabase.from("orders")
    .select("id,order_number,total,environment,payment_status,stripe_payment_intent_id,stripe_refund_id")
    .eq("id", orderId).maybeSingle();
  if (error) throw error;
  if (!order) return;

  const intentId = typeof refund.payment_intent === "string" ? refund.payment_intent : refund.payment_intent?.id;
  if (refund.metadata?.order_number !== order.order_number ||
      !order.stripe_payment_intent_id || intentId !== order.stripe_payment_intent_id ||
      livemode !== (order.environment === "live") ||
      !["live", "test"].includes(order.environment) ||
      refund.currency !== "eur" || refund.amount !== Math.round(Number(order.total) * 100)) {
    // This application only issues full refunds. Partial or mismatched
    // provider refunds require manual accounting reconciliation.
    console.error("Stripe refund requires reconciliation", { orderNumber: order.order_number });
    return;
  }
  if (!["paid", "refund_pending", "refund_failed", "refunded"].includes(order.payment_status)) return;
  if (order.stripe_refund_id && order.stripe_refund_id !== refund.id && refund.status !== "succeeded") return;

  if (refund.status === "succeeded") {
    // Preserve the original refund completion timestamp on replayed events.
    const { error: refundUpdateError } = await supabase.from("orders").update({
      status: "refunded",
      payment_status: "refunded",
      stripe_refund_id: refund.id,
      refunded_at: new Date().toISOString(),
    }).eq("id", orderId).neq("payment_status", "refunded");
    if (refundUpdateError) throw refundUpdateError;
    try { await issueAndEmailCreditNote(supabase, orderId); }
    catch (invoiceError) { console.error("Credit note error", invoiceError); }
    try { await sendOrderEmail(supabase, orderId, "refund"); }
    catch (emailError) { console.error("Refund email error", emailError); }
    return;
  }

  if (refund.status === "failed" || refund.status === "canceled") {
    const { error: refundFailureError } = await supabase.from("orders").update({
      payment_status: "refund_failed",
      stripe_refund_id: refund.id,
    }).eq("id", orderId).neq("payment_status", "refunded");
    if (refundFailureError) throw refundFailureError;
    return;
  }

  const { error: refundPendingError } = await supabase.from("orders").update({
    payment_status: "refund_pending",
    stripe_refund_id: refund.id,
  }).eq("id", orderId).neq("payment_status", "refunded");
  if (refundPendingError) throw refundPendingError;
}

export async function POST(request: Request) {
  const stripe = getStripeServer();
  const supabase = createServiceSupabase();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!stripe || !supabase || !webhookSecret) {
    return NextResponse.json({ error: "Stripe webhook non configuré." }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Signature Stripe absente." }, { status: 400 });

  let event: Stripe.Event;
  try {
    const rawBody = await request.text();
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (error) {
    console.error("Stripe webhook signature error", error);
    return NextResponse.json({ error: "Signature Stripe invalide." }, { status: 400 });
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status === "paid") await markStripeOrderPaid(supabase, session);
      else if (session.metadata?.order_id) {
        // A delayed "completed" event must not regress a paid, refunded,
        // failed or superseded Checkout session back to pending.
        const { error: pendingError } = await supabase.from("orders")
          .update({ payment_status: "pending" })
          .eq("id", session.metadata.order_id)
          .eq("stripe_checkout_session_id", session.id)
          .in("payment_status", [...PAYMENT_PENDING_SOURCE_STATES]);
        if (pendingError) throw pendingError;
      }
    } else if (event.type === "checkout.session.async_payment_succeeded") {
      await markStripeOrderPaid(supabase, event.data.object as Stripe.Checkout.Session);
    } else if (event.type === "checkout.session.async_payment_failed") {
      await markStripeOrderUnpaid(supabase, event.data.object as Stripe.Checkout.Session, "failed");
    } else if (event.type === "checkout.session.expired") {
      await markStripeOrderUnpaid(supabase, event.data.object as Stripe.Checkout.Session, "expired");
    } else if (event.type === "refund.created" || event.type === "refund.updated" || event.type === "refund.failed") {
      const notifiedRefund = event.data.object as Stripe.Refund;
      // Events can be delivered out of sequence. Read the current refund state.
      const currentRefund = await stripe.refunds.retrieve(notifiedRefund.id);
      await syncRefund(supabase, currentRefund, event.livemode);
    }
  } catch (error) {
    console.error("Stripe webhook processing error", error);
    return NextResponse.json({ error: "Erreur de traitement Stripe." }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
