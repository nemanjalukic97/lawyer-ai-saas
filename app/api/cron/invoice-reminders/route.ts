/**
 * NOT SCHEDULED since 2026-12-22: removed from vercel.json before it sent anything from production.
 * Before adding it back ("0 8 * * *"), fix: timing counts from sent_at and ignores due_date, so
 * "Final notice: now overdue" goes out on day 14 even when the payment term is longer; an old invoice
 * jumps straight to that notice; the date is printed month-first; a saved language such as
 * "Serbian" falls back to English; a send rejected by Resend is recorded as sent.
 *
 * Required env vars (Vercel):
 * - CRON_SECRET
 * - RESEND_API_KEY
 * - SUPABASE_SERVICE_ROLE_KEY
 */

import { sendInvoiceReminders } from "@/lib/invoices/sendInvoiceReminders"

function unauthorized() {
  return Response.json({ error: "Unauthorized" }, { status: 401 })
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) return unauthorized()

  const auth = request.headers.get("authorization") ?? ""
  const expected = `Bearer ${secret}`
  if (auth !== expected) return unauthorized()

  const result = await sendInvoiceReminders()
  return Response.json(result)
}

