import type { PaidTier } from "@/lib/paddlePlan"
import { supabaseAdmin } from "@/lib/supabase/admin"

/**
 * Writes a paid plan to the buyer, or to the firm our own records say they belong
 * to. The firm is looked up here because custom data can be set in the browser.
 */
export async function applyPaidPlan(args: {
  userId: string
  tier: PaidTier
  customerId: string | null
  subscriptionId: string | null
}): Promise<void> {
  const { data: profile, error: profileError } = await supabaseAdmin
    .from("user_profiles")
    .select("law_firm_id")
    .eq("id", args.userId)
    .maybeSingle<{ law_firm_id: string | null }>()

  if (profileError) throw new Error("Failed to load the buyer's profile")
  if (!profile) throw new Error("No profile for the buyer")

  const update = {
    subscription_tier: args.tier,
    subscription_status: "active" as const,
    ...(args.customerId ? { stripe_customer_id: args.customerId } : {}),
    ...(args.subscriptionId ? { stripe_subscription_id: args.subscriptionId } : {}),
  }

  const { error } = profile.law_firm_id
    ? await supabaseAdmin.from("law_firms").update(update).eq("id", profile.law_firm_id)
    : await supabaseAdmin.from("user_profiles").update(update).eq("id", args.userId)

  if (error) throw new Error("Failed to save the paid plan")
}
