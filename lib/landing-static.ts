import { resolveInitialLanguage, type ResolvedUiLang } from "@/lib/resolve-initial-language"

/** Internal path of the prerendered landing copies; never linked, only rewritten to. */
export const LANDING_STATIC_PREFIX = "/landing-static"

export const LANDING_STATIC_LANGS: readonly ResolvedUiLang[] = ["en", "sr", "bs", "hr", "sl", "me"]

/**
 * The language an anonymous visitor gets: explicit cookie, else Accept-Language, else sr.
 * Same order as resolveRequestUiLanguage minus the profile, which needs a signed-in user.
 */
export function anonymousLandingLanguage(input: {
  languageCookie?: string
  chosenCookie?: string
  acceptLanguage: string | null
}): ResolvedUiLang {
  return resolveInitialLanguage({ ...input, profileLanguage: null })
}

export function landingStaticPath(lang: ResolvedUiLang): string {
  return `${LANDING_STATIC_PREFIX}/${lang}`
}
