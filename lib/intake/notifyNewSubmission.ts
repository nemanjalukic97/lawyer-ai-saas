import { buildIntakeSubmissionEmail, intakeEmailLanguage } from "@/lib/email/intakeSubmissionEmail"
import { getResend } from "@/lib/email/resend"
import { supabaseAdmin } from "@/lib/supabase/admin"

/**
 * Emails the form's owner that an answer arrived. Runs after the answer is stored and never throws:
 * a failed email must not turn a saved answer into an error for the client.
 */
export async function notifyNewSubmission(form: { id: string; user_id: string; title: string | null }): Promise<void> {
  try {
    const [{ data: profile, error: profileError }, { data: owner, error: ownerError }] = await Promise.all([
      supabaseAdmin
        .from("user_profiles")
        .select("preferred_language, preferred_jurisdiction, deleted_at")
        .eq("id", form.user_id)
        .maybeSingle(),
      supabaseAdmin.auth.admin.getUserById(form.user_id),
    ])
    if (ownerError) throw ownerError
    // The language is a detail: a failed profile read must not cost the lawyer the email.
    if (profileError) console.error("[intake] profile read failed", { formId: form.id, code: profileError.code })
    const p = profile as {
      preferred_language: string | null
      preferred_jurisdiction: string | null
      deleted_at: string | null
    } | null
    const to = owner?.user?.email
    if (!to || p?.deleted_at) return

    const mail = buildIntakeSubmissionEmail({
      language: intakeEmailLanguage(p?.preferred_language, p?.preferred_jurisdiction),
      formId: form.id,
      formTitle: form.title ?? "",
    })
    // Resend returns a refusal as a value; it does not throw.
    const { error } = await getResend().emails.send({ from: "Legantis <noreply@legantis.app>", to: [to], ...mail })
    if (error) throw new Error(error.name)
  } catch (err) {
    console.error("[intake] new-answer email failed", {
      formId: form.id,
      reason: err instanceof Error ? err.message : "unknown",
    })
  }
}
