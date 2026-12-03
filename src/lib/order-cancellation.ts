import type { SupabaseClient } from "@supabase/supabase-js";
import { getStripeServer, markStripeOrderPaid } from "@/lib/stripe";
import { hasUnattachedCheckoutAttempt } from "@/lib/stripe-attempt-snapshot";
import { sendOrderEmail } from "@/lib/order-email";
import { processRestockNotificationsForOrder } from "@/lib/restock-notifications";

type CancellationActor = "customer" | "admin";

export type OrderCancellationResult =
  | {
      ok: true;
      status: "cancelled";
      paymentStatus: string;
      cancelledNow: boolean;
    }
  | {
      ok: false;
      httpStatus: number;
      error: string;
      cancelled: boolean;
    };

function blocked(error: string, httpStatus = 409): OrderCancellationResult {
  return { ok: false, httpStatus, error, cancelled: false };
}

export async function cancelUnpaidOrder(
  supabase: SupabaseClient,
  orderId: string,
  options: { actor?: CancellationActor } = {},
): Promise<OrderCancellationResult> {
  const actor = options.actor ?? "customer";
  const logPrefix = actor === "admin" ? "Admin order cancel" : "Customer order cancel";

  const { data: order, error } = await supabase
    .from("orders")
    .select(
      "id,order_number,status,payment_status,payment_method,stripe_checkout_session_id,stripe_checkout_attempt_id,stripe_checkout_attempt_previous_session_id,stock_reserved,promo_reserved",
    )
    .eq("id", orderId)
    .maybeSingle();

  if (error) throw error;
  if (!order) return blocked("Commande introuvable.", 404);

  if (
    ["paid", "refunded", "refund_pending", "refund_failed"].includes(
      String(order.payment_status || ""),
    ) ||
    order.status === "refunded"
  ) {
    return blocked(
      "Cette commande a déjà été payée ou remboursée et ne peut plus être simplement annulée.",
    );
  }

  if (["preparing", "ready", "completed"].includes(order.status)) {
    return blocked(
      "Cette commande est déjà en préparation et ne peut plus être annulée.",
    );
  }

  if (hasUnattachedCheckoutAttempt(order)) {
    return blocked("Une tentative Stripe est en cours de vérification. Aucune réservation ne peut être libérée avant confirmation.", 409);
  }

  if (order.stripe_checkout_session_id) {
    const stripe = getStripeServer();
    if (!stripe) {
      return blocked(
        "Le service de paiement est momentanément indisponible.",
        503,
      );
    }

    try {
      const session = await stripe.checkout.sessions.retrieve(
        order.stripe_checkout_session_id,
      );

      if (session.status === "complete") {
        if (session.payment_status === "paid") {
          await markStripeOrderPaid(supabase, session);
          return blocked(
            "Le paiement vient d’être confirmé. La commande ne peut plus être annulée.",
          );
        }

        return blocked(
          "La session de paiement est déjà finalisée et son résultat doit être vérifié avant annulation.",
        );
      }

      if (session.status === "open") {
        const expired = await stripe.checkout.sessions.expire(session.id);
        if (expired.status !== "expired") return blocked("La session Stripe doit être vérifiée avant annulation.", 409);
      } else if (session.status !== "expired") {
        return blocked("La session Stripe doit être vérifiée avant annulation.", 409);
      }
    } catch (stripeError) {
      console.error(`${logPrefix} Stripe error`, stripeError);
      return blocked(
        "Impossible de sécuriser l’annulation du paiement. Réessayez dans un instant.",
        502,
      );
    }
  }

  let cancelledNow = false;
  const nextPaymentStatus =
    order.payment_method === "online" ? "expired" : order.payment_status;

  if (order.status !== "cancelled") {
    let cancellation = supabase
      .from("orders")
      .update({
        status: "cancelled",
        payment_status: nextPaymentStatus,
        payment_expires_at: null,
      })
      .eq("id", order.id)
      .eq("status", "pending")
      .in("payment_status", ["pending", "unpaid", "failed", "expired"]);
    cancellation = order.stripe_checkout_attempt_id
      ? cancellation.eq("stripe_checkout_attempt_id", order.stripe_checkout_attempt_id)
      : cancellation.is("stripe_checkout_attempt_id", null);
    cancellation = order.stripe_checkout_session_id
      ? cancellation.eq("stripe_checkout_session_id", order.stripe_checkout_session_id)
      : cancellation.is("stripe_checkout_session_id", null);
    const { data: cancelledOrder, error: cancelError } = await cancellation.select("id,status,payment_status")
      .maybeSingle();

    if (cancelError) throw cancelError;
    cancelledNow = Boolean(cancelledOrder);

    if (!cancelledOrder) {
      const { data: latest, error: latestError } = await supabase
        .from("orders")
        .select("status,payment_status")
        .eq("id", order.id)
        .maybeSingle();

      if (latestError) throw latestError;

      if (
        latest &&
        ["paid", "refunded", "refund_pending", "refund_failed"].includes(
          String(latest.payment_status || ""),
        )
      ) {
        return blocked(
          "Le paiement vient d’être confirmé ou nécessite un remboursement. La commande ne peut plus être annulée.",
        );
      }

      if (latest?.status !== "cancelled") {
        return blocked(
          "La commande a changé d’état. Actualisez la page avant de réessayer.",
        );
      }
    }
  }

  const { data: latestReservationState, error: reservationStateError } =
    await supabase
      .from("orders")
      .select("status,stock_reserved,promo_reserved,payment_status,stripe_checkout_attempt_id,stripe_checkout_attempt_previous_session_id,stripe_checkout_session_id")
      .eq("id", order.id)
      .single();

  if (reservationStateError) throw reservationStateError;
  if (hasUnattachedCheckoutAttempt(latestReservationState)) {
    return blocked("Une tentative Stripe doit être vérifiée avant de libérer les réservations.", 409);
  }

  if (
    ["paid", "refunded", "refund_pending", "refund_failed"].includes(
      String(latestReservationState.payment_status || ""),
    )
  ) {
    return {
      ok: false,
      httpStatus: 409,
      error:
        "Le paiement vient d’être confirmé ou nécessite un remboursement. Vérification manuelle requise.",
      cancelled: latestReservationState.status === "cancelled",
    };
  }

  if (latestReservationState.stock_reserved) {
    const { error: stockError } = await supabase.rpc(
      "release_shop_order_stock",
      { p_order_id: order.id },
    );

    if (stockError) {
      console.error(`${logPrefix} stock release error`, stockError);
      return {
        ok: false,
        httpStatus: 503,
        error:
          "Commande annulée, mais la libération du stock doit être réessayée.",
        cancelled: true,
      };
    }
  }

  if (latestReservationState.promo_reserved) {
    const { error: promoError } = await supabase.rpc("release_order_promo", {
      p_order_id: order.id,
    });

    if (promoError) {
      console.error(`${logPrefix} promo release error`, promoError);
      return {
        ok: false,
        httpStatus: 503,
        error:
          "Commande annulée, mais la libération du code promo doit être réessayée.",
        cancelled: true,
      };
    }
  }

  try {
    await processRestockNotificationsForOrder(supabase, order.id);
  } catch (restockError) {
    console.error(`${logPrefix} restock notification error`, restockError);
  }

  if (cancelledNow) {
    try {
      await sendOrderEmail(supabase, order.id, "cancellation");
    } catch (emailError) {
      console.error(`${logPrefix} customer email error`, emailError);
    }
  }

  return {
    ok: true,
    status: "cancelled",
    paymentStatus: String(nextPaymentStatus || ""),
    cancelledNow,
  };
}
