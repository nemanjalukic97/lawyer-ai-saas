import { NextRequest } from "next/server"

import { paddle } from "@/lib/paddle"
import { alertPaddle, reportPaddleFailure } from "@/lib/paddleFailure"
import { planFromItems } from "@/lib/paddlePlan"
import { applyPaidPlan } from "@/lib/paddlePurchase"
import { createClient } from "@/lib/supabase/server"

export async function POST(req: NextRequest) {
  try {
    if (!paddle) {
      alertPaddle("not_configured", "confirm")
      return Response.json(
        { error: "Paddle is not configured on the server." },
        { status: 500 }
      )
    }

    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 })
    }

    // The transaction id is all we take from the browser. It becomes part of a Paddle address,
    // so it must be an id and nothing else.
    const body = (await req.json().catch(() => null)) as { transactionId?: unknown } | null
    const transactionId = body?.transactionId
    if (typeof transactionId !== "string" || !/^txn_[a-z0-9]{26}$/.test(transactionId)) {
      return Response.json({ error: "Invalid request body" }, { status: 400 })
    }

    const transaction = await paddle.transactions.get(transactionId)

    // "billed" is an issued invoice, not a payment.
    if (transaction.status !== "paid" && transaction.status !== "completed") {
      return Response.json(
        { error: `Transaction not completed (status=${transaction.status})` },
        { status: 400 }
      )
    }

    const buyerId = (transaction.customData as { userId?: unknown } | null)?.userId
    if (buyerId !== user.id) {
      return Response.json({ error: "Transaction does not belong to user" }, { status: 403 })
    }

    // Once there is a subscription, what it is now decides. Otherwise an old payment
    // could be confirmed again after the subscription was cancelled or changed.
    let items: unknown = transaction.items
    if (transaction.subscriptionId) {
      const subscription = await paddle.subscriptions.get(transaction.subscriptionId)
      if (subscription.status !== "active" && subscription.status !== "trialing") {
        return Response.json(
          { error: `Subscription is not active (status=${subscription.status})` },
          { status: 409 }
        )
      }
      items = subscription.items
    }

    const tier = planFromItems(items)
    if (!tier) {
      console.error("[paddle] paid transaction matches no plan", { transactionId })
      return Response.json(
        { error: "The payment does not match any Legantis plan" },
        { status: 400 }
      )
    }

    await applyPaidPlan({
      userId: user.id,
      tier,
      customerId: transaction.customerId,
      subscriptionId: transaction.subscriptionId,
    })

    return Response.json({ ok: true }, { status: 200 })
  } catch (err) {
    console.error("Paddle confirm route error:", err)
    reportPaddleFailure(err, "confirm")
    return Response.json({ error: "Failed to confirm Paddle purchase" }, { status: 500 })
  }
}
