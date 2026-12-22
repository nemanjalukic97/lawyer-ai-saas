/**
 * NOT SCHEDULED since 2026-12-22: removed from vercel.json before its first production send.
 * Before adding it back (08:00 UTC on the 1st, every third month), fix: "new" means created_at in
 * the last 90 days, which is the day we imported or repaired a row, not the day a law was passed;
 * the query returns only the first 1,000 rows, so which laws and which users get in is arbitrary.
 *
 * Required env vars (Vercel):
 * - CRON_SECRET
 * - RESEND_API_KEY
 * - SUPABASE_SERVICE_ROLE_KEY
 * - NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL)
 */

import { sendLegalArticlesNotifications } from "@/lib/legal-articles/sendLegalArticlesNotifications"

function unauthorized() {
  return Response.json({ error: "Unauthorized" }, { status: 401 })
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) return unauthorized()

  const auth = request.headers.get("authorization") ?? ""
  const expected = `Bearer ${secret}`
  if (auth !== expected) return unauthorized()

  const result = await sendLegalArticlesNotifications()
  return Response.json(result)
}
