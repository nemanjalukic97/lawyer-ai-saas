import type { LanguageCode } from "@/lib/i18n/types"
import { explicitProfileLanguage } from "@/lib/resolve-initial-language"

type Copy = { subject: string; body: string; open: string; signOff: string }

const COPY: Record<LanguageCode, Copy> = {
  en: {
    subject: "New intake form answer: {form}",
    body: "Someone has filled in your intake form “{form}”. The answers are in Legantis.",
    open: "View the answers",
    signOff: "Kind regards,",
  },
  sr: {
    subject: "Nova prijava: {form}",
    body: "Popunjen je Vaš formular „{form}”. Odgovori su u Legantisu.",
    open: "Pogledajte odgovore",
    signOff: "Srdačan pozdrav,",
  },
  bs: {
    subject: "Nova prijava: {form}",
    body: "Popunjen je Vaš formular „{form}”. Odgovori su u Legantisu.",
    open: "Pogledajte odgovore",
    signOff: "Srdačan pozdrav,",
  },
  hr: {
    subject: "Nova prijava: {form}",
    body: "Ispunjen je Vaš obrazac „{form}”. Odgovori su u Legantisu.",
    open: "Pogledajte odgovore",
    signOff: "Srdačan pozdrav,",
  },
  sl: {
    subject: "Nova prijava: {form}",
    body: "Izpolnjen je vaš obrazec »{form}«. Odgovori so v Legantisu.",
    open: "Oglejte si odgovore",
    signOff: "Lep pozdrav,",
  },
  me: {
    subject: "Nova prijava: {form}",
    body: "Popunjen je Vaš formular „{form}”. Odgovori su u Legantisu.",
    open: "Pogledajte odgovore",
    signOff: "Srdačan pozdrav,",
  },
}

const LANGUAGE_BY_JURISDICTION: Record<string, LanguageCode> = {
  serbia: "sr",
  croatia: "hr",
  bih_fbih: "bs",
  bih_rs: "bs",
  bih_brcko: "bs",
  montenegro: "me",
  slovenia: "sl",
}

/** The language the lawyer chose; else their jurisdiction's. The stored `en` is not a choice. */
export function intakeEmailLanguage(
  preferredLanguage: string | null | undefined,
  jurisdiction: string | null | undefined,
): LanguageCode {
  return explicitProfileLanguage(preferredLanguage) ?? LANGUAGE_BY_JURISDICTION[jurisdiction ?? ""] ?? "sr"
}

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

/** Names the form and links to it. It carries nothing the client wrote. */
export function buildIntakeSubmissionEmail(input: {
  language: LanguageCode
  formId: string
  formTitle: string
}): { subject: string; html: string; text: string } {
  const copy = COPY[input.language]
  const title = input.formTitle.replace(/\s+/g, " ").trim() || "Legantis"
  const fill = (s: string) => s.replace("{form}", () => title)
  const link = `https://www.legantis.app/dashboard/intake/${encodeURIComponent(input.formId)}/submissions`

  const html = `
    <div style="font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial;">
      <p>${escapeHtml(fill(copy.body))}</p>
      <p><a href="${escapeHtml(link)}" style="display:inline-block; padding: 10px 14px; background: #111827; color: #ffffff; border-radius: 8px; text-decoration: none;">${escapeHtml(copy.open)}</a></p>
      <p>${escapeHtml(copy.signOff)}<br/>Legantis</p>
    </div>
  `.trim()

  return {
    subject: fill(copy.subject),
    html,
    text: [fill(copy.body), "", `${copy.open}: ${link}`, "", copy.signOff, "Legantis"].join("\n"),
  }
}
