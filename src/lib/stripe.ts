import Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendMerchantOrderNotification, sendOrderEmail, sendPickupStaffOrderNotification } from "@/lib/order-email";
import { ensureInvoiceForOrder } from "@/lib/invoice";
import { PAYMENT_UNPAID_SOURCE_STATES } from "@/lib/stripe-order-transitions";
import { isHistoricalExpiredOrder, EXPIRED_ORDER_RECOVERY_MAX_AGE_MS } from "@/lib/order-recovery-window";
import { PublicApiError } from "@/lib/public-api";
import { claimStripeCheckoutAttempt } from "@/lib/stripe-checkout-attempt";
import { getCommerceEnvironment } from "@/lib/runtime-environment";
import { paymentEvidenceMismatch } from "@/lib/stripe-payment-evidence";

let stripeClient: Stripe | null | undefined;

export const MINIMUM_ONLINE_PAYMENT_EUR_CENTS = 100;

export class MinimumOnlinePaymentError extends Error {
  readonly code = "ORDER_PAYMENT_MINIMUM";
  readonly status = 409;
  readonly totalCents: number;

  constructor(totalCents: number) {
    super("Le montant minimum pour un paiement en ligne est de 1,00 €.");
    this.name = "MinimumOnlinePaymentError";
    this.totalCents = totalCents;
  }
}

export function assertMinimumOnlinePayment(total: number) {
  const totalCents = Math.round(Number(total || 0) * 100);
  if (totalCents > 0 && totalCents < MINIMUM_ONLINE_PAYMENT_EUR_CENTS) {
    throw new MinimumOnlinePaymentError(totalCents);
  }
}

export function getStripeServer() {
  if (stripeClient !== undefined) return stripeClient;
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  stripeClient = key ? new Stripe(key, { maxNetworkRetries: 2 }) : null;
  return stripeClient;
}

function siteOrigin(requestOrigin?: string) {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, "");
  if (configured) return configured;
  return (requestOrigin || "http://localhost:3000").replace(/\/$/, "");
}

function choiceDescription(choices: unknown) {
  if (!Array.isArray(choices)) return "";
  const labels = choices
    .map((choice) => {
      if (!choice || typeof choice !== "object") return "";
      const row = choice as Record<string, unknown>;
      const group = String(row.groupName ?? row.group_name ?? "").trim();
      const value = String(row.valueName ?? row.value_name ?? row.label ?? "").trim();
      return group && value ? `${group}: ${value}` : value;
    })
    .filter(Boolean);
  return labels.join(" · ").slice(0, 500);
}

export async function createOrReuseStripeCheckout(
  supabase: SupabaseClient,
  orderId: string,
  requestOrigin?: string,
) {
  const stripe = getStripeServer();
  if (!stripe) throw new Error("Stripe n’est pas configuré sur le serveur.");

  const { data: order, error } = await supabase
    .from("orders")
    .select("id,order_number,order_type,status,created_at,public_token,payment_status,payment_method,environment,stripe_checkout_session_id,stripe_checkout_attempt_id,stripe_checkout_attempt_expires_at,stripe_checkout_attempt_previous_session_id,customer_email,shipping_fee,shipping_method_name,total,stock_reserved,promo_code_id,promo_code,discount_amount,promo_reserved,order_items(id,product_name,quantity,unit_price,choices)")
    .eq("id", orderId)
    .single();
  if (error || !order) throw error ?? new Error("Commande introuvable.");
  if (order.environment !== getCommerceEnvironment()) throw new PublicApiError("Environnement de paiement incompatible.", 409, "ORDER_REFERENCE_MISMATCH");
  const paymentDeadline = new Date(Date.parse(order.created_at) + EXPIRED_ORDER_RECOVERY_MAX_AGE_MS).toISOString();

  if (order.status === "cancelled" || order.status === "refunded" ||
      ["refunded", "refund_pending", "refund_failed"].includes(order.payment_status)) {
    throw new Error("Cette commande ne peut plus être payée.");
  }

  if (isHistoricalExpiredOrder(order)) {
    // Never reject a payment which Stripe already accepted near the deadline.
    if (order.stripe_checkout_session_id) {
      const prior = await stripe.checkout.sessions.retrieve(order.stripe_checkout_session_id);
      if (prior.payment_status === "paid") {
        await markStripeOrderPaid(supabase, prior);
        return { clientSecret: null, sessionId: prior.id, trackingUrl: `${siteOrigin(requestOrigin)}/commande/${order.public_token}`, paymentDeadline, alreadyPaid: true };
      }
      if (prior.status === "complete") throw new PublicApiError("Vérification du paiement en cours.", 409, "PAYMENT_CONFIRMATION_PENDING");
      if (prior.status === "open") {
        const expired = await stripe.checkout.sessions.expire(prior.id);
        if (expired.status !== "expired") throw new Error("La session précédente n’a pas expiré.");
        await markStripeOrderUnpaid(supabase, expired, "expired");
      } else if (prior.status === "expired") {
        await markStripeOrderUnpaid(supabase, prior, "expired");
      }
    }
    throw new PublicApiError("Le délai de 30 minutes est écoulé. Retournez à la boutique et ajoutez de nouveau les produits.", 409, "ORDER_ATTEMPT_CLOSED");
  }

  assertMinimumOnlinePayment(Number(order.total || 0));

  const origin = siteOrigin(requestOrigin);
  const trackingUrl = `${origin}/commande/${order.public_token}`;

  if (order.payment_status === "paid") {
    return {
      clientSecret: null,
      sessionId: order.stripe_checkout_session_id ?? null,
      trackingUrl,
      paymentDeadline, alreadyPaid: true,
    };
  }

  // Stock and promo are reserved before a payment session is presented. This
  // prevents two customers from paying for the last unit at the same time.
  if (!order.stock_reserved) {
    const { error: stockError } = await supabase.rpc("reserve_shop_order_stock", { p_order_id: order.id });
    if (stockError) throw stockError;
  }
  if (order.promo_code_id && !order.promo_reserved) {
    const { error: promoError } = await supabase.rpc("reserve_order_promo", { p_order_id: order.id });
    if (promoError) throw promoError;
  }

  // Reuse an open Elements Checkout Session so refreshing the payment step does
  // not create duplicate sessions. Older custom/hosted sessions are expired
  // and replaced with an Elements session compatible with React Stripe.js v6+.
  if (order.stripe_checkout_session_id) {
    // Fail closed: a network/DB failure does not prove the prior session is
    // safe to replace. Keep its ID so the next retry can reconcile it.
    const existing = await stripe.checkout.sessions.retrieve(order.stripe_checkout_session_id);

    if (existing.status === "complete") {
      if (existing.payment_status === "paid") {
        await markStripeOrderPaid(supabase, existing);
        return {
          clientSecret: null,
          sessionId: existing.id,
          trackingUrl,
          paymentDeadline, alreadyPaid: true,
        };
      }
      throw new Error("Le résultat de la session de paiement doit être vérifié avant une nouvelle tentative.");
    }

    const currentMethods = existing.payment_method_types ?? [];
    const leanPaymentMethods =
      currentMethods.includes("card") &&
      currentMethods.every((method) => method === "card" || method === "link");

    if (existing.status === "open" && existing.ui_mode === "elements" && existing.client_secret && leanPaymentMethods) {
      const { data: reusedOrder, error: reuseError } = await supabase.from("orders").update({
        payment_method: "online",
        payment_status: "pending",
        payment_expires_at: existing.expires_at ? new Date(existing.expires_at * 1000).toISOString() : null,
      }).eq("id", order.id)
        .neq("status", "cancelled")
        .neq("status", "refunded")
        .eq("stripe_checkout_session_id", existing.id)
        .in("payment_status", [...PAYMENT_UNPAID_SOURCE_STATES])
        .select("id").maybeSingle();
      if (reuseError) throw reuseError;
      if (!reusedOrder) throw new Error("La commande a changé pendant le paiement. Actualisez et réessayez.");
      // Time may have elapsed during reservation and provider reconciliation.
      if (Date.now() >= Date.parse(paymentDeadline)) {
        const latestSession = await stripe.checkout.sessions.retrieve(existing.id);
        if (latestSession.payment_status === "paid") {
          await markStripeOrderPaid(supabase, latestSession);
          return { clientSecret: null, sessionId: latestSession.id, trackingUrl, paymentDeadline, alreadyPaid: true };
        }
        if (latestSession.status === "complete") throw new PublicApiError("Vérification du paiement en cours.", 409, "PAYMENT_CONFIRMATION_PENDING");
        const closedSession = latestSession.status === "open" ? await stripe.checkout.sessions.expire(latestSession.id) : latestSession;
        if (closedSession.status !== "expired") throw new Error("La session précédente n’a pas expiré.");
        await markStripeOrderUnpaid(supabase, closedSession, "expired");
        throw new PublicApiError("Le délai de 30 minutes est écoulé. Ajoutez de nouveau vos produits.", 409, "ORDER_ATTEMPT_CLOSED");
      }

      return {
        clientSecret: existing.client_secret,
        sessionId: existing.id,
        trackingUrl,
        paymentDeadline, alreadyPaid: false,
      };
    }

    // Replace legacy sessions only after Stripe confirms expiration.
    if (existing.status === "open") {
      const expired = await stripe.checkout.sessions.expire(existing.id);
      if (expired.status !== "expired") throw new Error("La session précédente n’a pas expiré.");
    } else if (existing.status !== "expired") {
      throw new Error("Le statut de la session précédente est indéterminé.");
    }
  }

  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [...(order.order_items ?? [])].sort((a, b) => String(a.id).localeCompare(String(b.id))).map((item: any) => ({
    quantity: Number(item.quantity),
    price_data: {
      currency: "eur",
      unit_amount: Math.round(Number(item.unit_price) * 100),
      product_data: {
        name: String(item.product_name).slice(0, 120),
        ...(choiceDescription(item.choices) ? { description: choiceDescription(item.choices) } : {}),
      },
    },
  }));

  const shippingFee = Number(order.shipping_fee || 0);
  if (shippingFee > 0) {
    lineItems.push({
      quantity: 1,
      price_data: {
        currency: "eur",
        unit_amount: Math.round(shippingFee * 100),
        product_data: { name: order.shipping_method_name || "Livraison" },
      },
    });
  }

  if (!lineItems.length) throw new Error("La commande ne contient aucun article.");

  const attempt = await claimStripeCheckoutAttempt(supabase, order);
  const discountAmount = Math.round(Number(order.discount_amount || 0) * 100);
  let discounts: { coupon: string }[] | undefined;
  if (discountAmount > 0) {
    const coupon = await stripe.coupons.create({
      amount_off: discountAmount,
      currency: "eur",
      duration: "once",
      name: order.promo_code ? `Code promo ${String(order.promo_code).slice(0, 40)}` : "Réduction Ichigo Ichie",
      metadata: { order_id: order.id, promo_code: String(order.promo_code || "") },
    }, { idempotencyKey: attempt.coupon });
    discounts = [{ coupon: coupon.id }];
  }

  const expiresAt = attempt.expiresAt;
  const createdSession = await stripe.checkout.sessions.create({
    mode: "payment",
    ui_mode: "elements",
    line_items: lineItems,
    ...(discounts ? { discounts } : {}),
    // Keep the payment page intentionally simple. `card` also enables Apple Pay
    // and Google Pay when the browser/device is eligible; Link stays available
    // for customers who want a faster saved-payment flow.
    payment_method_types: ["card", "link"],
    return_url: `${trackingUrl}?payment=success&session_id={CHECKOUT_SESSION_ID}`,
    client_reference_id: order.order_number,
    customer_email: order.customer_email || undefined,
    locale: "auto",
    expires_at: expiresAt,
    metadata: {
      order_id: order.id,
      order_number: order.order_number,
      public_token: order.public_token,
      checkout_attempt_id: attempt.id,
    },
    payment_intent_data: {
      metadata: {
        order_id: order.id,
        order_number: order.order_number,
      },
    },
  }, { idempotencyKey: attempt.session });

  // The idempotency cache can contain an older representation of the session.
  // Retrieve its current state before attachment or returning a client secret.
  let session = await stripe.checkout.sessions.retrieve(createdSession.id);
  if (session.payment_status === "paid") {
    await markStripeOrderPaid(supabase, session);
    return { clientSecret: null, sessionId: session.id, trackingUrl, paymentDeadline, alreadyPaid: true };
  }

  // Never let a late checkout attempt regress a paid/refunded order or
  // overwrite a newer session created by a concurrent retry.
  let attachment = supabase.from("orders").update({
    payment_method: "online",
    payment_status: "pending",
    stripe_checkout_session_id: session.id,
    payment_expires_at: new Date(expiresAt * 1000).toISOString(),
  }).eq("id", order.id).eq("stripe_checkout_attempt_id", attempt.id).neq("status", "cancelled").neq("status", "refunded").in("payment_status", [...PAYMENT_UNPAID_SOURCE_STATES]);

  attachment = order.stripe_checkout_session_id
    ? attachment.eq("stripe_checkout_session_id", order.stripe_checkout_session_id)
    : attachment.is("stripe_checkout_session_id", null);
  const { data: attachedOrder, error: updateError } = await attachment.select("id").maybeSingle();
  // A DB error is ambiguous: another request may already have attached this
  // exact idempotent session. Never expire the winning session on that basis.
  if (updateError) throw updateError;
  if (!attachedOrder) {
    const { data: latest, error: latestError } = await supabase.from("orders")
      .select("status,payment_status,stripe_checkout_session_id")
      .eq("id", order.id).maybeSingle();
    if (latestError) throw latestError;
    if (latest?.stripe_checkout_session_id === session.id && latest.payment_status === "paid") {
      return { clientSecret: null, sessionId: session.id, trackingUrl, paymentDeadline, alreadyPaid: true };
    }
    if (!latest || latest.stripe_checkout_session_id !== session.id ||
        ["cancelled", "refunded"].includes(latest.status) ||
        !PAYMENT_UNPAID_SOURCE_STATES.includes(latest.payment_status)) {
      // A session never attached to this order must not be exposed.
      if (latest && latest.stripe_checkout_session_id !== session.id && session.status === "open") {
        await stripe.checkout.sessions.expire(session.id);
      }
      throw new PublicApiError("La commande a changé. Actualisez et réessayez.", 409, "PAYMENT_ATTEMPT_IN_PROGRESS");
    }
  }

  session = await stripe.checkout.sessions.retrieve(session.id);
  if (session.payment_status === "paid") {
    await markStripeOrderPaid(supabase, session);
    return { clientSecret: null, sessionId: session.id, trackingUrl, paymentDeadline, alreadyPaid: true };
  }
  if (session.status === "complete") throw new PublicApiError("Vérification du paiement en cours.", 409, "PAYMENT_CONFIRMATION_PENDING");
  if (session.status === "open" && Date.now() >= Date.parse(paymentDeadline)) {
    session = await stripe.checkout.sessions.expire(session.id);
  }
  if (session.status === "expired") {
    await markStripeOrderUnpaid(supabase, session, "expired");
    throw new PublicApiError("La session de paiement a expiré.", 409, Date.now() >= Date.parse(paymentDeadline) ? "ORDER_ATTEMPT_CLOSED" : "PAYMENT_ATTEMPT_IN_PROGRESS");
  }
  if (session.status !== "open" || !session.client_secret) {
    throw new Error("La session de paiement Stripe doit être vérifiée.");
  }

  // An expiry webhook for the superseded session may have released the stock
  // between the first reservation and the session attachment. Reconfirm stock
  // AFTER attaching the new session, before handing its client secret out.
  if (order.order_type === "shipping") {
    const { error: finalStockError } = await supabase.rpc("reserve_shop_order_stock", { p_order_id: order.id });
    if (finalStockError) {
      // Do not release a reservation until Stripe has confirmed the session
      // can no longer accept payment. An ambiguous provider response is recoverable.
      const closedSession = await stripe.checkout.sessions.expire(session.id);
      if (closedSession.status !== "expired") throw new Error("La session Stripe doit être vérifiée avant de libérer le stock.");
      const { error: cleanupError } = await supabase.rpc("finalize_shipping_checkout_unpaid", {
        p_order_id: order.id,
        p_session_id: session.id,
        p_new_payment_status: "expired",
      });
      if (cleanupError) console.error("Could not finalize checkout without stock", cleanupError);
      throw finalStockError;
    }
  }

  return {
    clientSecret: session.client_secret,
    sessionId: session.id,
    trackingUrl,
    paymentDeadline, alreadyPaid: false,
  };
}

export async function markStripeOrderPaid(supabase: SupabaseClient, session: Stripe.Checkout.Session) {
  const orderId = session.metadata?.order_id;
  if (!orderId) return;

  const { data: current, error: loadError } = await supabase.from("orders").select("id,order_number,total,environment,payment_method,payment_status,stripe_checkout_session_id,stripe_payment_intent_id").eq("id", orderId).maybeSingle();
  // Propagate transient database errors so Stripe retries the paid webhook.
  if (loadError) throw loadError;
  if (!current || ["refunded", "refund_pending", "refund_failed"].includes(current.payment_status)) return;
  const mismatch = paymentEvidenceMismatch(current, session);
  if (mismatch) {
    // Never issue an invoice or confirm a mismatched provider payment. Keep
    // the webhook retryable and log the category without customer data.
    console.error("Stripe payment evidence mismatch", { orderNumber: current.order_number, reason: mismatch });
    throw new Error("Stripe payment requires reconciliation.");
  }
  const incomingIntentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (current.payment_status === "paid" && current.stripe_payment_intent_id && current.stripe_payment_intent_id !== incomingIntentId) {
    console.error("Distinct Stripe payment on an already paid order", { orderNumber: current.order_number });
    throw new Error("Possible duplicate payment requires reconciliation.");
  }

  // If an older Checkout attempt succeeds after the customer already opened a
  // newer one, accept the successful payment and proactively expire the newer
  // open Session so the same order cannot be paid twice.
  if (current.stripe_checkout_session_id && current.stripe_checkout_session_id !== session.id) {
    const stripe = getStripeServer();
    if (stripe) {
      try {
        const newer = await stripe.checkout.sessions.retrieve(current.stripe_checkout_session_id);
        if (newer.status === "open") await stripe.checkout.sessions.expire(newer.id);
      } catch (expireError) {
        console.warn("Could not expire superseded Stripe Checkout Session", expireError);
      }
    }
  }

  // Webhooks can be delivered more than once or concurrently.
  // Only the first transition to "paid" sets the original payment timestamp.
  if (current.payment_status !== "paid") {
    const paymentIntentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;
    const { error: paidUpdateError } = await supabase.from("orders").update({
      payment_method: "online",
      payment_status: "paid",
      paid_at: new Date().toISOString(),
      stripe_checkout_session_id: session.id,
      stripe_payment_intent_id: paymentIntentId,
      payment_expires_at: null,
    }).eq("id", orderId).neq("payment_status", "paid").neq("payment_status", "refunded").neq("payment_status", "refund_pending").neq("payment_status", "refund_failed");
    if (paidUpdateError) throw paidUpdateError;
  }
  // Keep downstream notifications/invoicing retryable under their own idempotency controls.
  const { error: promoCommitError } = await supabase.rpc("commit_order_promo", { p_order_id: orderId });
  if (promoCommitError) console.error("Promo commit error", promoCommitError);
  // Customer lifecycle: send one confirmation e-mail, then issue the
  // accounting document silently. The invoice stays available in tracking and
  // the customer account without creating a second automatic e-mail.
  try { await sendOrderEmail(supabase, orderId, "confirmation"); }
  catch (emailError) { console.error("Order confirmation email error", emailError); }
  try { await ensureInvoiceForOrder(supabase, orderId); }
  catch (invoiceError) { console.error("Automatic invoice issue error", invoiceError); }
  try { await sendMerchantOrderNotification(supabase, orderId); }
  catch (merchantEmailError) { console.error("Merchant order notification email error", merchantEmailError); }
  try { await sendPickupStaffOrderNotification(supabase, orderId); }
  catch (staffEmailError) { console.error("Pickup staff order notification email error", staffEmailError); }
}

export async function markStripeOrderUnpaid(
  supabase: SupabaseClient,
  session: Stripe.Checkout.Session,
  status: "failed" | "expired",
) {
  const orderId = session.metadata?.order_id;
  if (!orderId) return;

  const { data: order, error: loadError } = await supabase.from("orders")
    .select("payment_status,stripe_checkout_session_id,order_type")
    .eq("id", orderId).maybeSingle();
  if (loadError) throw loadError;
  if (!order || ["paid", "refunded", "refund_pending", "refund_failed"].includes(order.payment_status)) return;
  // Ignore late events from an older payment attempt. Only the currently
  // attached Checkout Session is allowed to release this order's stock.
  if (order.stripe_checkout_session_id && order.stripe_checkout_session_id !== session.id) return;

  // For delivery orders, payment status, stock restoration, and promo
  // restoration MUST commit together. An event replay also heals any
  // historic expired order whose stock is still marked as reserved.
  if (order.order_type === "shipping") {
    const { error: finalizeError } = await supabase.rpc("finalize_shipping_checkout_unpaid", {
      p_order_id: orderId,
      p_session_id: session.id,
      p_new_payment_status: status,
    });
    if (finalizeError) throw finalizeError;
    return;
  }

  // The WHERE clauses are intentionally repeated in the update: another
  // webhook may have completed payment after the initial SELECT.
  let update = supabase.from("orders").update({
    payment_method: "online",
    payment_status: status,
    stripe_checkout_session_id: session.id,
    payment_expires_at: null,
  }).eq("id", orderId).in("payment_status", [...PAYMENT_UNPAID_SOURCE_STATES]);
  update = order.stripe_checkout_session_id
    ? update.eq("stripe_checkout_session_id", session.id)
    : update.is("stripe_checkout_session_id", null);
  const { data: transitioned, error: updateError } = await update.select("id").maybeSingle();
  if (updateError) throw updateError;
  if (!transitioned) return;

  const { error: stockError } = await supabase.rpc("release_shop_order_stock", { p_order_id: orderId });
  if (stockError) throw stockError;
  const { error: promoReleaseError } = await supabase.rpc("release_order_promo", { p_order_id: orderId });
  if (promoReleaseError) console.error("Promo release error", promoReleaseError);
}
