'use server'

import { after } from "next/server"

import { signupOutcome, type SignupErrorCode } from "@/lib/signupOutcome"
import { createClient } from "@/lib/supabase/server"
import { getSiteUrl } from "@/lib/site-url"

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type SignupState =
  | { status: "idle" }
  | { status: "check_mail"; email: string }
  | {
      status: "error"
      code: SignupErrorCode
      values: { fullName: string; lawFirmName: string; email: string }
    }

// Returned to the page, never put in the URL: the address must not end up in
// browser history or request logs.
export async function signup(
  _previous: SignupState,
  formData: FormData
): Promise<SignupState> {
  const email = String(formData.get("email") ?? "").trim()
  const password = String(formData.get("password") ?? "")
  const fullName = String(formData.get("full_name") ?? "")
  const lawFirmName = String(formData.get("law_firm_name") ?? "")
  const jurisdiction = String(formData.get("jurisdiction") ?? "serbia")
  const values = { fullName, lawFirmName, email }

  if (!EMAIL_REGEX.test(email)) {
    return { status: "error", code: "invalid_email", values }
  }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${await getSiteUrl()}/auth/confirm`,
      data: {
        full_name: fullName,
        law_firm_name: lawFirmName,
        preferred_jurisdiction: jurisdiction,
      },
    },
  })

  const outcome = signupOutcome({ user: data.user, session: data.session, error })

  if (outcome.status === "error") {
    console.error("[signup] failed", { code: error?.code, status: error?.status })
    return { ...outcome, values }
  }
  if (outcome.repeated) {
    console.info("[signup] address already has an account; no mail was sent")
  }
  return { status: "check_mail", email }
}

/**
 * Answers the same for every address, and before the mail is attempted, so neither
 * the reply nor its timing shows whether the address is waiting for confirmation.
 */
export async function resendConfirmation(email: string): Promise<void> {
  if (typeof email !== "string" || !EMAIL_REGEX.test(email)) return

  const supabase = await createClient()
  const emailRedirectTo = `${await getSiteUrl()}/auth/confirm`

  after(async () => {
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo },
    })
    if (error) {
      console.error("[signup] resend failed", { code: error.code, status: error.status })
    }
  })
}
