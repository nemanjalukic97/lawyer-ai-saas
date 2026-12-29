export type SignupErrorCode = "invalid_email" | "weak_password" | "busy" | "failed"

type SignupAnswer = {
  user: { identities?: unknown[] | null } | null
  session: unknown
  error: { code?: string; status?: number; message: string } | null
}

type SignupOutcome =
  /** `repeated` is for the server log only. The page must read the same either way. */
  | { status: "check_mail"; repeated: boolean }
  | { status: "error"; code: SignupErrorCode }

/**
 * What the signup page may say. Supabase answers a signup for a confirmed address
 * with a made-up user that has no identities, creates nothing and sends no mail.
 * Every answer that depends on the address must end in the same `check_mail`.
 */
export function signupOutcome({ user, session, error }: SignupAnswer): SignupOutcome {
  if (!error) {
    const repeated = !session && user?.identities?.length === 0
    return { status: "check_mail", repeated }
  }

  const message = error.message.toLowerCase()

  if (
    error.code === "user_already_exists" ||
    error.code === "email_exists" ||
    message.includes("already registered")
  ) {
    return { status: "check_mail", repeated: true }
  }

  // Per address: this one was sent a link less than a minute ago.
  if (message.includes("you can only request this")) {
    return { status: "check_mail", repeated: false }
  }

  if (error.code === "weak_password" || message.includes("password should")) {
    return { status: "error", code: "weak_password" }
  }
  if (error.code === "email_address_invalid" || error.code === "validation_failed") {
    return { status: "error", code: "invalid_email" }
  }
  if (error.status === 429 || message.includes("rate limit")) {
    return { status: "error", code: "busy" }
  }
  return { status: "error", code: "failed" }
}
