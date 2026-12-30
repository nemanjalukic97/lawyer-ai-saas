import { NextRequest } from "next/server"

import { paddle } from "@/lib/paddle"
import { alertPaddle, reportPaddleFailure } from "@/lib/paddleFailure"
import { isPaidTier, planPriceIds } from "@/lib/paddlePlan"
import { createClient } from "@/lib/supabase/server"

function extractTransactionId(transaction: unknown): string | null {
  if (!transaction || typeof transaction !== "object") return null
  const t = transaction as Record<string, unknown>
  if (typeof t.id === "string") return t.id
  const data = t.data
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>
    if (typeof d.id === "string") return d.id
  }
  return null
}

export async function POST(req: NextRequest) {
  try {
    if (!paddle) {
      alertPaddle("not_configured", "checkout")
      return Response.json(
        {
          error:
            "Paddle is not configured. Set PADDLE_API_KEY (and optionally PADDLE_ENV) plus price IDs in .env.local.",
        },
        { status: 400 }
      )
    }
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 })
    }

    // The browser names the plan to buy; the price comes from our own settings.
    const body = (await req.json().catch(() => null)) as { tier?: unknown } | null
    const tier = body?.tier
    if (!isPaidTier(tier)) {
      return Response.json({ error: "Invalid request body" }, { status: 400 })
    }

    const priceId = planPriceIds()[tier]
    if (!priceId) {
      console.error("[paddle] no price configured for plan", { tier })
      return Response.json({ error: "This plan is not available" }, { status: 500 })
    }

    const transaction: unknown = await paddle.transactions.create({
      items: [{ priceId, quantity: 1 }],
      customData: { userId: user.id },
    })

    const transactionId = extractTransactionId(transaction)

    if (!transactionId) {
      return Response.json(
        { error: "Failed to create transaction" },
        { status: 500 }
      )
    }

    return Response.json({ transactionId }, { status: 200 })
  } catch (error) {
    // Detailed logging for debugging 500s in the checkout flow
    console.error("Paddle checkout route error:", error)
    reportPaddleFailure(error, "checkout")
    const errRecord = (error && typeof error === "object" ? (error as Record<string, unknown>) : null) ?? null
    const errorCode = typeof errRecord?.code === "string" ? (errRecord.code as string) : null
    const errorDetail =
      typeof errRecord?.detail === "string"
        ? (errRecord.detail as string)
        : error instanceof Error
          ? error.message
          : null

    // Paddle returns this when the vendor account has not set checkout settings yet.
    if (errorCode === "transaction_default_checkout_url_not_set") {
      return Response.json(
        {
          error:
            "Paddle sandbox is missing a Default Payment Link. In Paddle sandbox go to https://sandbox-vendors.paddle.com/checkout-settings and set a Default payment link (localhost is allowed), then try again.",
          code: errorCode,
          detail: errorDetail,
        },
        { status: 400 }
      )
    }

    const errorMessage = errorDetail ?? "Unknown Paddle error"

    return Response.json(
      { error: `Paddle checkout failed: ${errorMessage}` },
      { status: 500 }
    )
  }
}

