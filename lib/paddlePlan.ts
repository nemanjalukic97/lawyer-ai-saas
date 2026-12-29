export type PaidTier = "solo" | "professional" | "firm"

type PriceIds = Record<PaidTier, string | undefined>

/** Our price for each plan. The only link between a plan name and what is charged. */
export function planPriceIds(): PriceIds {
  return {
    solo: process.env.NEXT_PUBLIC_PADDLE_SOLO_PRICE_ID,
    professional: process.env.NEXT_PUBLIC_PADDLE_PROFESSIONAL_PRICE_ID,
    firm: process.env.NEXT_PUBLIC_PADDLE_FIRM_PRICE_ID,
  }
}

export function isPaidTier(value: unknown): value is PaidTier {
  return value === "solo" || value === "professional" || value === "firm"
}

/**
 * The plan for the prices Paddle lists on a transaction or subscription, or null
 * when they do not name exactly one of ours. Custom data is never consulted: a
 * checkout opened in the browser can put anything there.
 */
export function planFromItems(
  items: unknown,
  priceIds: PriceIds = planPriceIds()
): PaidTier | null {
  if (!Array.isArray(items)) return null

  const found = new Set<PaidTier>()
  for (const item of items) {
    // Items removed from a subscription stay listed as inactive.
    if (item?.status === "inactive") continue
    const priceId: unknown = item?.price?.id
    if (typeof priceId !== "string" || !priceId) continue
    for (const tier of ["solo", "professional", "firm"] as const) {
      if (priceIds[tier] === priceId) found.add(tier)
    }
  }

  return found.size === 1 ? [...found][0] : null
}
