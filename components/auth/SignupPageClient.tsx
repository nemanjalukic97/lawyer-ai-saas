"use client"

import { useActionState, useEffect, useRef, useState } from "react"
import { Mail } from "lucide-react"
import Link from "next/link"

import {
  resendConfirmation,
  signup,
  type SignupState,
} from "@/app/(app)/signup/actions"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import JurisdictionSelect from "@/components/JurisdictionSelect"
import AuthSubmitButton from "@/components/auth/AuthSubmitButton"
import { renderAuthDescription } from "@/components/auth/renderAuthDescription"
import { LanguageSwitcher } from "@/components/LanguageSwitcher"
import { useLanguage } from "@/components/LanguageProvider"

const PLAN_KEYS = new Set(["solo", "professional", "firm"])
const RESEND_COOLDOWN_MS = 60_000

type ResendStatus = "idle" | "pending" | "success" | "error"

const INITIAL_STATE: SignupState = { status: "idle" }

type Props = {
  selectedPlanKey?: string | null
}

export function SignupPageClient({ selectedPlanKey }: Props) {
  const { t, language } = useLanguage()
  const [state, formAction] = useActionState(signup, INITIAL_STATE)
  const errorCode = state.status === "error" ? state.code : null
  const values = state.status === "error" ? state.values : null
  const [resendStatus, setResendStatus] = useState<ResendStatus>("idle")
  const cooldownRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const planTierKey =
    selectedPlanKey && PLAN_KEYS.has(selectedPlanKey)
      ? (selectedPlanKey as "solo" | "professional" | "firm")
      : null

  useEffect(() => {
    return () => {
      if (cooldownRef.current) clearTimeout(cooldownRef.current)
    }
  }, [])

  function startCooldown() {
    if (cooldownRef.current) clearTimeout(cooldownRef.current)
    cooldownRef.current = setTimeout(() => {
      setResendStatus("idle")
    }, RESEND_COOLDOWN_MS)
  }

  async function handleResend(email: string) {
    if (resendStatus !== "idle") return
    setResendStatus("pending")
    try {
      await resendConfirmation(email)
      setResendStatus("success")
    } catch {
      setResendStatus("error")
    }
    startCooldown()
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4 py-12 sm:py-16">
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/"
            className="group inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <span className="text-base transition-transform duration-200 group-hover:scale-110">
              ←
            </span>
            <span>{t("auth.returnToHomepage")}</span>
          </Link>
          <LanguageSwitcher />
        </div>

        {state.status === "check_mail" ? (
          <Card className="w-full space-y-4 p-6">
            <div className="flex flex-col items-center space-y-3 text-center">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Mail className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="w-full space-y-3">
                <div className="space-y-1">
                  <h1 className="text-xl font-semibold tracking-tight">
                    {t("auth.signupSuccessTitle")}
                  </h1>
                  <p className="text-sm text-muted-foreground">
                    {t("auth.signupSuccessBody1")}
                  </p>
                </div>
                <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-950 dark:text-amber-100">
                  {t("auth.signupSuccessSpam")}
                </div>
                <p className="text-sm text-muted-foreground">
                  {t("auth.signupSuccessExisting")}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t("auth.signupSuccessFirmTrial")}
                </p>
              </div>
              <div className="w-full space-y-2 pt-1">
                <Button asChild className="w-full">
                  <Link href="/login">{t("auth.signupSuccessLogin")}</Link>
                </Button>
                {resendStatus === "success" ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    {t("auth.signupSuccessResent")}
                  </p>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={resendStatus !== "idle"}
                      onClick={() => handleResend(state.email)}
                    >
                      {resendStatus === "pending"
                        ? t("auth.signupSuccessResending")
                        : t("auth.signupSuccessResend")}
                    </Button>
                    {resendStatus === "error" ? (
                      <p role="alert" className="text-sm text-destructive">
                        {t("auth.signupSuccessResendError")}
                      </p>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          </Card>
        ) : (
          <Card className="w-full space-y-6 p-6">
            <div className="space-y-2 text-center">
              <h1 className="text-2xl font-semibold tracking-tight">
                {t("auth.signupTitle")}
              </h1>
              <p className="text-sm text-muted-foreground">
                {renderAuthDescription(
                  t("auth.signupDescription"),
                  language,
                  "signup"
                )}
              </p>
              {planTierKey ? (
                <p className="text-xs text-muted-foreground">
                  {t("auth.planSelected", {
                    plan: t(`dashboard.planTier.${planTierKey}`),
                  })}
                </p>
              ) : null}
            </div>

            <form className="space-y-4" action={formAction}>
              <div className="space-y-2">
                <Label htmlFor="full_name">{t("auth.fullNameLabel")}</Label>
                <Input
                  id="full_name"
                  name="full_name"
                  type="text"
                  autoComplete="name"
                  defaultValue={values?.fullName}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="law_firm_name">{t("auth.lawFirmLabel")}</Label>
                <Input
                  id="law_firm_name"
                  name="law_firm_name"
                  type="text"
                  autoComplete="organization"
                  defaultValue={values?.lawFirmName}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label>{t("auth.jurisdictionLabel")}</Label>
                <JurisdictionSelect />
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">{t("auth.emailLabel")}</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  defaultValue={values?.email}
                  required
                  pattern="^[^@\s]+@[^@\s]+\.[^@\s]+$"
                  title={t("auth.emailInvalidTitle")}
                />
                {errorCode === "invalid_email" ? (
                  <p className="mt-1 text-sm text-red-500">
                    {t("auth.invalidEmailError")}
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <Label htmlFor="password">{t("auth.passwordLabel")}</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                />
                {errorCode === "weak_password" ? (
                  <p className="mt-1 text-sm text-red-500">
                    {t("auth.weakPasswordError")}
                  </p>
                ) : null}
              </div>

              {errorCode === "busy" || errorCode === "failed" ? (
                <p role="alert" className="text-sm text-destructive">
                  {t(
                    errorCode === "busy"
                      ? "auth.signupBusyError"
                      : "auth.signupFailedError"
                  )}
                </p>
              ) : null}

              <AuthSubmitButton
                className="w-full"
                loadingKey="auth.creatingAccount"
              >
                {t("auth.signupButton")}
              </AuthSubmitButton>
            </form>

            <p className="text-sm text-center text-muted-foreground">
              {t("auth.alreadyHaveAccount")}{" "}
              <Link
                href="/login"
                className="font-medium text-primary hover:underline"
              >
                {t("auth.loginButton")}
              </Link>
            </p>
          </Card>
        )}
      </div>
    </div>
  )
}
