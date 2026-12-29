import type { LanguageCode } from "./types"

/** BCP 47 locale for date/number formatting from UI language. */
export function localeForLanguage(lang: LanguageCode): string {
  switch (lang) {
    case "en":
      return "en-US"
    case "sr":
      return "sr-Latn-RS"
    case "bs":
      // Not "bs-BA": Chrome and Edge ship no Bosnian date names and print "2026 M12 29".
      return "sr-Latn-BA"
    case "hr":
      return "hr-HR"
    case "sl":
      return "sl-SI"
    case "me":
      return "sr-Latn-ME"
  }
}
