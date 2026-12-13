"use client"

import { FormEvent, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Loader2, Scale } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { useLanguage } from "@/components/LanguageProvider"
import { LawCaseLawRagTabs } from "@/components/LawCaseLawRagTabs"
import { SimilarCaseOutcomeStatsCard } from "@/components/SimilarCaseOutcomeStatsCard"
import { PredictionDisclaimerFooter } from "@/components/PredictionDisclaimerFooter"
import { OutdatedCaseLawWarningBanner } from "@/components/OutdatedCaseLawWarningBanner"
import { computeSimilarCaseOutcomeStats } from "@/lib/similarCaseOutcomeStats"
import {
  buildPredictionSystemPrompt,
  buildPredictionUserPrompt,
  extractConfidenceLevel,
  parsePredictionMeta,
  sectionConfigForLanguage,
  splitPredictionMeta,
} from "@/lib/predictionPrompts"
import type { RagMetadata } from "@/types/rag"
import { LIMITATION_CLAIM_KINDS, isLimitationClaimKind, mentionsLimitation, type LimitationClaimKind } from "@/lib/limitationClaim"
import { CLAIM_KIND_MIN_FACTS } from "@/lib/claimKindDerivation"
import { ROLES_BY_KIND, isoToYmd, parseDmy, ymdToIso, type DateRole, type WireRoleDates } from "@/lib/limitationDates"

/** The derivation's `dates` (app/api/ai/claim-kind): { role: { date: "d.m.yyyy", quotes } }, anything else dropped. */
function readDerivedDates(raw: unknown): Partial<Record<DateRole, { date: string; quotes: string[] }>> {
  const out: Partial<Record<DateRole, { date: string; quotes: string[] }>> = {}
  if (!raw || typeof raw !== "object") return out
  for (const role of ["maturity", "knowledge", "damageArose"] as const) {
    const v = (raw as Record<string, unknown>)[role] as { date?: unknown; quotes?: unknown } | undefined
    if (!v || typeof v.date !== "string" || !parseDmy(v.date)) continue
    const quotes = Array.isArray(v.quotes) ? v.quotes.filter((q): q is string => typeof q === "string") : []
    out[role] = { date: v.date, quotes }
  }
  return out
}

/** Withheld derivations the form explains to the user (lib/claimKindDerivation.ts). */
const WITHHELD_MESSAGE = {
  outside_taxonomy: "predictions.form.limitationClaim.withheldOutside",
  party_status_not_stated: "predictions.form.limitationClaim.withheldPartyStatus",
  sole_trader: "predictions.form.limitationClaim.withheldSoleTrader",
  party_unsettled_hr: "predictions.form.limitationClaim.withheldPartyUnsettledHr",
} as const
type DerivedWithheld = keyof typeof WITHHELD_MESSAGE
const isDerivedWithheld = (v: unknown): v is DerivedWithheld => typeof v === "string" && v in WITHHELD_MESSAGE

type CaseType =
  | "civil"
  | "property"
  | "inheritance"
  | "commercial"
  | "labor"
  | "family"
  | "criminal"
  | "administrative"
  | "procedural"
  | "misdemeanor"

type Jurisdiction =
  | "serbia"
  | "croatia"
  | "bih_fbih"
  | "bih_rs"
  | "bih_brcko"
  | "montenegro"
  | "slovenia"

type EvidenceQuality = "strong" | "medium" | "weak"

interface Option<T extends string> {
  value: T
  label: string
}

type LocalizedOption<T extends string> = Option<T> & { translationKey: string }

type PredictionDetail = {
  id: string
  case_name: string | null
  case_type: CaseType
  jurisdiction: Jurisdiction
  confidence_level: "high" | "medium" | "low"
  key_factors: string[] | null
  strategic_recommendations: string[] | null
  full_analysis: string | null
  created_at: string
}

const CASE_TYPE_OPTIONS: LocalizedOption<CaseType>[] = [
  { value: "civil", label: "Civil Law", translationKey: "predictions.caseTypes.civil" },
  { value: "property", label: "Property Law", translationKey: "predictions.caseTypes.property" },
  { value: "inheritance", label: "Inheritance Law", translationKey: "predictions.caseTypes.inheritance" },
  { value: "commercial", label: "Commercial Law", translationKey: "predictions.caseTypes.commercial" },
  { value: "labor", label: "Labor Law", translationKey: "predictions.caseTypes.labor" },
  { value: "family", label: "Family Law", translationKey: "predictions.caseTypes.family" },
  { value: "criminal", label: "Criminal Law", translationKey: "predictions.caseTypes.criminal" },
  { value: "administrative", label: "Administrative Law", translationKey: "predictions.caseTypes.administrative" },
  { value: "procedural", label: "Procedural Law", translationKey: "predictions.caseTypes.procedural" },
  { value: "misdemeanor", label: "Misdemeanor Law", translationKey: "predictions.caseTypes.misdemeanor" },
]

const JURISDICTION_OPTIONS: LocalizedOption<Jurisdiction>[] = [
  { value: "serbia", label: "Serbia", translationKey: "predictions.jurisdictions.serbia" },
  { value: "croatia", label: "Croatia", translationKey: "predictions.jurisdictions.croatia" },
  {
    value: "bih_fbih",
    label: "Bosnia & Herzegovina - Federation",
    translationKey: "predictions.jurisdictions.bih_fbih",
  },
  {
    value: "bih_rs",
    label: "Bosnia & Herzegovina - Republika Srpska",
    translationKey: "predictions.jurisdictions.bih_rs",
  },
  {
    value: "bih_brcko",
    label: "Bosnia & Herzegovina - Brcko District",
    translationKey: "predictions.jurisdictions.bih_brcko",
  },
  { value: "montenegro", label: "Montenegro", translationKey: "predictions.jurisdictions.montenegro" },
  { value: "slovenia", label: "Slovenia", translationKey: "predictions.jurisdictions.slovenia" },
]

const EVIDENCE_QUALITY_OPTIONS: LocalizedOption<EvidenceQuality>[] = [
  { value: "strong", label: "Strong", translationKey: "predictions.evidenceQuality.strong" },
  { value: "medium", label: "Medium", translationKey: "predictions.evidenceQuality.medium" },
  { value: "weak", label: "Weak", translationKey: "predictions.evidenceQuality.weak" },
]

function cleanMarkdown(text: string): string {
  return text
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/#{1,6}\s/g, "")
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function parseAmountInDispute(raw: string): number | null {
  if (!raw.trim()) return null

  const cleaned = raw.replace(/[^0-9,.\-]/g, "").replace(",", ".")
  const value = Number.parseFloat(cleaned)
  if (Number.isNaN(value)) return null
  return value
}

type ClientProps = {
  selectedId: string | null
  prefillMatterId?: string | null
}

export default function PredictionsPageClient({ selectedId, prefillMatterId }: ClientProps) {
  const supabase = useMemo(() => createClient(), [])
  const { t, language } = useLanguage()

  const outputLanguageName = useMemo(() => {
    switch (language) {
      case "sr":
        return "Serbian"
      case "bs":
        return "Bosnian"
      case "hr":
        return "Croatian"
      case "sl":
        return "Slovenian"
      case "me":
        return "Montenegrin"
      default:
        return "English"
    }
  }, [language])

  const sections = useMemo(() => sectionConfigForLanguage(language), [language])

  const [caseType, setCaseType] = useState<CaseType>("civil")
  const [jurisdiction, setJurisdiction] = useState<Jurisdiction>("serbia")
  /** "none" sends nothing; otherwise the route maps it to the governing limitation article. */
  const [limitationClaim, setLimitationClaim] = useState<LimitationClaimKind | "none" | "other">("none")
  const [limitationClaimMissing, setLimitationClaimMissing] = useState(false)
  /**
   * Who set the kind: "derived" = filled in from the facts (app/api/ai/claim-kind) and not
   * changed since; "user" = chosen by the user, never overwritten by a later derivation.
   */
  const [claimSource, setClaimSource] = useState<"none" | "derived" | "user">("none")
  const [derivedBasis, setDerivedBasis] = useState<string | null>(null)
  /** The derivation withheld the kind for a reason the user can act on: shown under the field. */
  const [derivedWithheld, setDerivedWithheld] = useState<DerivedWithheld | null>(null)
  /** The derivation in flight, so a submit can wait for it. Resolves to the derived kind or null. */
  const derivationRef = useRef<{ promise: Promise<LimitationClaimKind | null>; abort: AbortController } | null>(null)
  /**
   * The dates that start the periods, by role (lib/limitationDates.ts). `derivedDates` come from the
   * same derivation call, each with the phrase of the facts it rests on; `userDates` are what the user
   * typed or cleared (yyyy-mm-dd, "" = cleared) and always win over a derived date.
   */
  const [derivedDates, setDerivedDates] = useState<Partial<Record<DateRole, { date: string; quotes: string[] }>>>({})
  const [userDates, setUserDates] = useState<Partial<Record<DateRole, string>>>({})
  const claimSourceRef = useRef(claimSource)
  useEffect(() => {
    claimSourceRef.current = claimSource
  }, [claimSource])
  const [matterId, setMatterId] = useState<string>(prefillMatterId ?? "")
  const [matterOptions, setMatterOptions] = useState<
    Array<{ id: string; title: string; matter_number: string }>
  >([])
  const [keyFacts, setKeyFacts] = useState("")
  const [evidenceQuality, setEvidenceQuality] =
    useState<EvidenceQuality>("medium")
  const [amountInDispute, setAmountInDispute] = useState("")
  const [additionalContext, setAdditionalContext] = useState("")
  /**
   * The claim kind decides which limitation article the analysis applies. Without it, the model's
   * article choice cannot be checked (measured 2026-12-02), so it is required when what the user
   * typed mentions limitation; otherwise it stays optional and the guard is the net.
   */
  const limitationRequired = useMemo(
    () => mentionsLimitation(`${keyFacts}\n${additionalContext}`),
    [keyFacts, additionalContext],
  )

  /** The roles the chosen kind needs, and what the form sends for each: the user's date, else the derived one. */
  const neededRoles: DateRole[] = isLimitationClaimKind(limitationClaim) ? (ROLES_BY_KIND[limitationClaim] ?? []) : []
  const roleValue = (role: DateRole): { iso: string; source: "derived" | "user" | null; quotes: string[] } => {
    if (role in userDates) return { iso: userDates[role] ?? "", source: userDates[role] ? "user" : null, quotes: [] }
    const d = derivedDates[role]
    const ymd = d ? parseDmy(d.date) : null
    return ymd ? { iso: ymdToIso(ymd), source: "derived", quotes: d!.quotes } : { iso: "", source: null, quotes: [] }
  }
  const wireDates: WireRoleDates = {}
  for (const role of neededRoles) {
    const v = roleValue(role)
    const ymd = v.iso ? isoToYmd(v.iso) : null
    if (ymd && v.source) wireDates[role] = { date: `${ymd.day}.${ymd.month}.${ymd.year}`, source: v.source, ...(v.source === "derived" ? { quotes: v.quotes } : {}) }
  }

  /**
   * Pre-fill the kind of claim and the start dates from the facts, 1.2 s after typing stops. The
   * dates are read even when the user chose the kind, so the kind they chose can use them.
   */
  useEffect(() => {
    const facts = keyFacts.trim()
    if (facts.length < CLAIM_KIND_MIN_FACTS) {
      setDerivedWithheld(null)
      setDerivedDates({})
      return
    }
    const abort = new AbortController()
    let resolveOuter: (k: LimitationClaimKind | null) => void = () => {}
    const promise = new Promise<LimitationClaimKind | null>((r) => (resolveOuter = r))
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/ai/claim-kind", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // The commercial article's parties differ by act, so the decision needs the jurisdiction.
          body: JSON.stringify({ facts: keyFacts, context: additionalContext, jurisdiction }),
          signal: abort.signal,
        })
        const data = res.ok ? ((await res.json()) as { kind?: unknown; basis?: unknown; withheld?: unknown; dates?: unknown }) : null
        if (abort.signal.aborted) return resolveOuter(null)
        setDerivedDates(readDerivedDates(data?.dates))
        if (claimSourceRef.current === "user") return resolveOuter(null)
        const kind = isLimitationClaimKind(data?.kind) ? data.kind : null
        setDerivedWithheld(isDerivedWithheld(data?.withheld) ? data.withheld : null)
        if (kind) {
          setLimitationClaim(kind)
          setClaimSource("derived")
          setDerivedBasis(typeof data?.basis === "string" ? data.basis : null)
          setLimitationClaimMissing(false)
        } else if (claimSourceRef.current === "derived") {
          // Withheld now: clear the value this form filled in, never a user's choice.
          setLimitationClaim("none")
          setClaimSource("none")
          setDerivedBasis(null)
        }
        resolveOuter(kind)
      } catch {
        resolveOuter(null)
      } finally {
        if (derivationRef.current?.abort === abort) derivationRef.current = null
      }
    }, 1200)
    derivationRef.current = { promise, abort }
    return () => {
      clearTimeout(timer)
      abort.abort()
      resolveOuter(null)
    }
  }, [keyFacts, additionalContext, jurisdiction])

  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [predictionContent, setPredictionContent] = useState("")
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [ragData, setRagData] = useState<RagMetadata | null>(null)

  const similarCaseStats = useMemo(
    () => computeSimilarCaseOutcomeStats(ragData?.caseLawSources ?? []),
    [ragData?.caseLawSources],
  )

  const [detail, setDetail] = useState<PredictionDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  useEffect(() => {
    async function loadMatters() {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) return

      const { data } = await supabase
        .from("matters")
        .select("id, title, matter_number")
        .eq("user_id", user.id)
        .eq("status", "open")
        .order("created_at", { ascending: false })

      if (data) {
        setMatterOptions(
          (data as Array<Record<string, unknown>>).map((m) => ({
            id: String(m.id),
            title: String(m.title ?? ""),
            matter_number: String(m.matter_number ?? ""),
          }))
        )
      }
    }
    void loadMatters()
  }, [])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()

    setRagData(null)
    setError(null)
    setSaveSuccess(false)
    setPredictionContent("")

    if (!caseType || !jurisdiction || !keyFacts.trim()) {
      setError(
        t("predictions.errors.missingRequired")
      )
      return
    }

    // A derivation still running: wait for it (it is short). If it fills a required field now,
    // stop once so the user sees the kind before the analysis applies it.
    const pending = derivationRef.current
    if (pending) {
      const derived = await Promise.race([pending.promise, new Promise<null>((r) => setTimeout(() => r(null), 6000))])
      if (derived && limitationRequired && claimSource !== "user") {
        setError(t("predictions.errors.limitationClaimFilledCheck"))
        return
      }
    }

    if (limitationRequired && limitationClaim === "none") {
      setLimitationClaimMissing(true)
      setError(t("predictions.errors.limitationClaimRequired"))
      return
    }

    setIsLoading(true)

    try {
      const systemPrompt = buildPredictionSystemPrompt(jurisdiction, outputLanguageName, sections)
      const userPrompt = buildPredictionUserPrompt(
        caseType,
        jurisdiction,
        keyFacts,
        evidenceQuality,
        amountInDispute,
        additionalContext
      )

      const mappedCategory = caseType

      const body = {
        systemPrompt,
        userPrompt,
        featureType: "case_prediction",
        jurisdiction: jurisdiction,
        category: mappedCategory,
        outputLanguage: outputLanguageName,
        ...(isLimitationClaimKind(limitationClaim)
          ? { limitationClaim, limitationClaimSource: claimSource === "derived" ? "derived" : "user", limitationDates: wireDates }
          : {}),
      }
      const response = await fetch("/api/ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      })

      if (!response.ok) {
        let message = `Failed to generate prediction (status ${response.status})`

        try {
          const data = (await response.json()) as { error?: string }
          if (data?.error) {
            message = data.error
          }
        } catch {
          // ignore JSON parse errors and use default message
        }

        throw new Error(message)
      }

      const data = (await response.json()) as {
        content?: string
        rag?: RagMetadata
      }
      const raw = data.content ?? ""
      if (data.rag) setRagData(data.rag)
      const { visible: content, meta } = splitPredictionMeta(raw)

      setPredictionContent(content)

      try {
        const {
          data: { user },
        } = await supabase.auth.getUser()

        if (!user) {
          setError(t("predictions.errors.mustBeLoggedInToSave"))
          return
        }

        const amountValue = parseAmountInDispute(amountInDispute)
        const parsed = parsePredictionMeta(meta)
        const confidenceLevel =
          parsed.confidenceLevel ?? extractConfidenceLevel(content)

        type CasePredictionInsert = {
          user_id: string
          case_type: CaseType
          jurisdiction: Jurisdiction
          case_facts: string
          amount_in_dispute: number | null
          evidence_quality: EvidenceQuality
          outcome_probability: number | null
          confidence_level: "high" | "medium" | "low"
          full_analysis: string
          matter_id?: string | null
        }

        const insertRow: CasePredictionInsert = {
          user_id: user.id,
          case_type: caseType,
          jurisdiction,
          case_facts: keyFacts.trim(),
          amount_in_dispute: amountValue,
          evidence_quality: evidenceQuality,
          outcome_probability: null,
          confidence_level: confidenceLevel,
          full_analysis: content,
          matter_id: matterId === "none" ? null : (matterId || null),
        }

        await supabase.from("case_predictions").insert(insertRow)

        setSaveSuccess(true)
      } catch (saveError) {
        if (process.env.NODE_ENV !== "production") {
          // eslint-disable-next-line no-console
          console.error(
            "Failed to save case prediction:",
            saveError instanceof Error ? saveError.message : String(saveError)
          )
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t("predictions.errors.generateFailed")
      )
    } finally {
      setIsLoading(false)
    }
  }

  function handleDownloadPdf() {
    if (!predictionContent) return

    try {
      const cleaned = cleanMarkdown(predictionContent)
      const disclaimerTitle = t("predictions.disclaimer.title")
      const disclaimerBody = t("predictions.disclaimer.body")
      const printWindow = window.open("", "_blank")
      if (!printWindow) return

      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="UTF-8">
            <title>Case Prediction Analysis</title>
            <style>
              body {
                font-family: Arial, sans-serif;
                font-size: 12pt;
                line-height: 1.6;
                margin: 50px;
                color: #000;
              }
              pre {
                white-space: pre-wrap;
                font-family: Arial, sans-serif;
              }
              .disclaimer {
                margin-top: 28px;
                padding-top: 16px;
                border-top: 1px solid #ccc;
              }
              .disclaimer h2 {
                font-size: 11pt;
                letter-spacing: 0.04em;
                margin: 0 0 8px 0;
              }
              .disclaimer p {
                font-size: 10pt;
                margin: 0;
              }
            </style>
          </head>
          <body>
            <pre>${escapeHtml(cleaned)}</pre>
            <section class="disclaimer">
              <h2>${escapeHtml(disclaimerTitle)}</h2>
              <p>${escapeHtml(disclaimerBody)}</p>
            </section>
          </body>
        </html>
      `)

      printWindow.document.close()
      printWindow.focus()
      printWindow.print()
    } catch (error) {
      if (process.env.NODE_ENV !== "production") {
        // eslint-disable-next-line no-console
        console.error("Failed to download PDF:", error)
      }
    }
  }

  useEffect(() => {
    let isMounted = true

    async function loadDetail() {
      if (!selectedId) {
        setDetail(null)
        setDetailError(null)
        return
      }

      setDetailLoading(true)
      setDetailError(null)

      try {
        const { data, error } = await supabase
          .from("case_predictions")
          .select(
            "id, case_name, case_type, jurisdiction, confidence_level, key_factors, strategic_recommendations, full_analysis, created_at"
          )
          .eq("id", selectedId)
          .is("deleted_at", null)
          .maybeSingle()

        if (error) {
          throw error
        }

        if (!isMounted) return

        if (!data) {
          setDetail(null)
          setDetailError(t("predictions.sidebar.recordNotFound"))
          return
        }

        const detail: PredictionDetail = {
          id: data.id,
          case_name: data.case_name ?? null,
          case_type: data.case_type,
          jurisdiction: data.jurisdiction,
          confidence_level: data.confidence_level,
          key_factors: (data.key_factors as string[] | null) ?? null,
          strategic_recommendations:
            (data.strategic_recommendations as string[] | null) ?? null,
          full_analysis: data.full_analysis ?? null,
          created_at: data.created_at,
        }

        setDetail(detail)
      } catch (error) {
        if (!isMounted) return
        if (process.env.NODE_ENV !== "production") {
          // eslint-disable-next-line no-console
          console.error("Failed to load prediction detail:", error)
        }
        setDetail(null)
        setDetailError(t("predictions.sidebar.recordNotFound"))
      } finally {
        if (isMounted) {
          setDetailLoading(false)
        }
      }
    }

    void loadDetail()

    return () => {
      isMounted = false
    }
  }, [selectedId, supabase, t])

  return (
    <div className="min-h-screen bg-background px-4 py-10">
      <div className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-[minmax(0,2fr),minmax(0,1.2fr)]">
        <div className="flex flex-col gap-8">
          <header className="mb-8 pb-6 border-b border-border/40 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <p className="text-xs font-medium tracking-widest text-muted-foreground/40 uppercase mb-2">
                {t("predictions.header.kicker")}
              </p>
              <h1 className="text-3xl font-bold tracking-tight text-foreground">
                {t("predictions.header.title")}
              </h1>
              <p className="mt-1.5 text-sm text-muted-foreground/70 max-w-2xl">
                {t("predictions.header.subtitle")}
              </p>
            </div>
            <div className="shrink-0 mt-1">
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard">{t("predictions.header.back")}</Link>
              </Button>
            </div>
          </header>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr),minmax(0,1.2fr)]">
            <Card className="rounded-xl border border-border/40 bg-muted/10 p-6">
              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label className="mb-1.5 text-xs font-medium text-muted-foreground/70">
                      {t("predictions.form.caseType.label")}
                    </Label>
                    <Select
                      value={caseType}
                      onValueChange={(value) => setCaseType(value as CaseType)}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder={t("predictions.form.caseType.placeholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        {CASE_TYPE_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {(() => {
                              const translated = t(option.translationKey)
                              return translated === option.translationKey ? option.label : translated
                            })()}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label className="mb-1.5 text-xs font-medium text-muted-foreground/70">
                      {t("predictions.form.jurisdiction.label")}
                    </Label>
                    <Select
                      value={jurisdiction}
                      onValueChange={(value) =>
                        setJurisdiction(value as Jurisdiction)
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder={t("predictions.form.jurisdiction.placeholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        {JURISDICTION_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {(() => {
                              const translated = t(option.translationKey)
                              return translated === option.translationKey ? option.label : translated
                            })()}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="limitationClaim" className="mb-1.5 text-xs font-medium text-muted-foreground/70">
                    {t("predictions.form.limitationClaim.label")}
                    {limitationRequired ? " *" : ""}
                  </Label>
                  <Select
                    value={limitationClaim}
                    onValueChange={(value) => {
                      setLimitationClaim(value as LimitationClaimKind | "none" | "other")
                      setClaimSource("user")
                      setDerivedBasis(null)
                      setLimitationClaimMissing(false)
                    }}
                  >
                    <SelectTrigger
                      id="limitationClaim"
                      className={limitationClaimMissing && limitationRequired ? "w-full border-destructive" : "w-full"}
                      aria-required={limitationRequired}
                      aria-invalid={limitationClaimMissing && limitationRequired}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(["none", ...LIMITATION_CLAIM_KINDS, "other"] as const).map((value) => (
                        <SelectItem key={value} value={value}>
                          {t(`predictions.form.limitationClaim.${value}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {claimSource === "derived" && limitationClaim !== "none" ? (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      {derivedBasis
                        ? t("predictions.form.limitationClaim.derived", { basis: derivedBasis })
                        : t("predictions.form.limitationClaim.derivedNoBasis")}
                    </p>
                  ) : null}
                  {derivedWithheld && limitationClaim === "none" ? (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      {t(WITHHELD_MESSAGE[derivedWithheld])}
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground/70">
                    {t("predictions.form.limitationClaim.help")}
                  </p>
                  {limitationRequired ? (
                    <p className={limitationClaimMissing && limitationRequired ? "text-xs text-destructive" : "text-xs text-muted-foreground/70"}>
                      {t("predictions.form.limitationClaim.required")}
                    </p>
                  ) : null}
                  {neededRoles.length ? (
                    <div className="mt-3 space-y-3 rounded-md border border-border/60 p-3" data-testid="limitation-start-dates">
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">{t("predictions.form.limitationClaim.startDates.title")}</p>
                        <p className="text-xs text-muted-foreground/70">{t("predictions.form.limitationClaim.startDates.help")}</p>
                      </div>
                      {neededRoles.map((role) => {
                        const v = roleValue(role)
                        const id = `limitationDate-${role}`
                        return (
                          <div key={role} className="space-y-1">
                            <Label htmlFor={id} className="text-xs font-medium text-muted-foreground/70">
                              {t(`predictions.form.limitationClaim.startDates.${role}`)}
                            </Label>
                            <Input
                              id={id}
                              type="date"
                              value={v.iso}
                              onChange={(e) => setUserDates((u) => ({ ...u, [role]: e.target.value }))}
                              className="w-full sm:w-56"
                            />
                            {v.source === "derived" ? (
                              <p className="text-xs text-amber-700 dark:text-amber-400">
                                {t("predictions.form.limitationClaim.startDates.fromFacts", { quote: v.quotes[0] ?? "" })}
                              </p>
                            ) : v.source === "user" ? (
                              <p className="text-xs text-muted-foreground/70">{t("predictions.form.limitationClaim.startDates.user")}</p>
                            ) : (
                              <p className="text-xs text-amber-700 dark:text-amber-400">
                                {t("predictions.form.limitationClaim.startDates.missing", {
                                  need: t(`predictions.form.limitationClaim.startDates.need.${role}`),
                                })}
                              </p>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <Label className="mb-1.5 text-xs font-medium text-muted-foreground/70">
                    {t("matters.title")}
                  </Label>
                  <Select
                    value={matterId}
                    onValueChange={(v) => setMatterId(v)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder={t("matters.select.placeholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t("matters.select.none")}</SelectItem>
                      {matterOptions.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {`${m.matter_number} — ${m.title}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground/40">
                    {t("matters.select.help")}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label
                    htmlFor="keyFacts"
                    className="mb-1.5 text-xs font-medium text-muted-foreground/70"
                  >
                    {t("predictions.form.keyFacts.label")}
                  </Label>
                  <Textarea
                    id="keyFacts"
                    value={keyFacts}
                    onChange={(event) => setKeyFacts(event.target.value)}
                    rows={4}
                    placeholder={t("predictions.form.keyFacts.placeholder")}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("predictions.form.keyFacts.help")}
                  </p>
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div className="space-y-2">
                    <Label className="mb-1.5 text-xs font-medium text-muted-foreground/70">
                      {t("predictions.form.evidenceQuality.label")}
                    </Label>
                    <Select
                      value={evidenceQuality}
                      onValueChange={(value) =>
                        setEvidenceQuality(value as EvidenceQuality)
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder={t("predictions.form.evidenceQuality.placeholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        {EVIDENCE_QUALITY_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {(() => {
                              const translated = t(option.translationKey)
                              return translated === option.translationKey ? option.label : translated
                            })()}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label
                      htmlFor="amountInDispute"
                      className="mb-1.5 text-xs font-medium text-muted-foreground/70"
                    >
                      {t("predictions.form.amountInDispute.label")}
                    </Label>
                    <Input
                      id="amountInDispute"
                      value={amountInDispute}
                      onChange={(event) => setAmountInDispute(event.target.value)}
                      placeholder={t("predictions.form.amountInDispute.placeholder")}
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("predictions.form.amountInDispute.help")}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label
                      htmlFor="additionalContext"
                      className="mb-1.5 text-xs font-medium text-muted-foreground/70"
                    >
                      {t("predictions.form.additionalContext.label")}
                    </Label>
                    <Textarea
                      id="additionalContext"
                      value={additionalContext}
                      onChange={(event) =>
                        setAdditionalContext(event.target.value)
                      }
                      rows={3}
                      placeholder={t("predictions.form.additionalContext.placeholder")}
                    />
                  </div>
                </div>

                {error && (
                  <p className="text-sm text-destructive" role="alert">
                    {error}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" disabled={isLoading}>
                    {isLoading && (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    )}
                    {isLoading ? t("predictions.form.actions.loading") : t("predictions.form.actions.submit")}
                  </Button>
                  <p className="text-xs text-muted-foreground/40">
                    {t("predictions.form.actions.note")}
                  </p>
                </div>
              </form>
            </Card>

            <Card className="flex min-h-[420px] flex-col rounded-xl border border-border/40 bg-muted/10 p-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold">
                    {t("predictions.result.title")}
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground/60">
                    {t("predictions.result.subtitle")}
                  </p>
                </div>
                {predictionContent && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadPdf}
                    disabled={!predictionContent}
                  >
                    {t("predictions.result.downloadPdf")}
                  </Button>
                )}
              </div>

              {saveSuccess && (
                <p className="mt-3 text-xs font-medium text-emerald-600">
                  {t("predictions.result.saved")}
                </p>
              )}

              <div className="mt-4 flex-1 rounded-md border bg-muted/40 p-4">
                {predictionContent ? (
                  <>
                    {ragData?.limitationGuard?.governingArticle && isLimitationClaimKind(ragData.limitationGuard.claim) ? (
                      <p className="mb-3 rounded border border-amber-300/60 bg-amber-50/60 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-200">
                        {t(
                          ragData.limitationGuard.claimSource === "derived"
                            ? "predictions.result.limitationAppliedDerived"
                            : "predictions.result.limitationAppliedUser",
                          {
                            kind: t(`predictions.form.limitationClaim.${ragData.limitationGuard.claim}`),
                            article: ragData.limitationGuard.governingArticle,
                          },
                        )}
                        {ragData.limitationGuard.claim === "criminal_damages" ? (
                          <span className="mt-1 block">{t("predictions.result.limitationIndeterminate")}</span>
                        ) : null}
                      </p>
                    ) : null}
                    <pre className="max-h-[560px] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                      {predictionContent}
                    </pre>
                    <SimilarCaseOutcomeStatsCard stats={similarCaseStats} />
                    <PredictionDisclaimerFooter />
                    <OutdatedCaseLawWarningBanner
                      caseLawSources={ragData?.caseLawSources ?? []}
                    />
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted/60">
                      <Scale className="h-5 w-5 text-muted-foreground/40" />
                    </div>
                    <p className="text-sm text-muted-foreground/60">
                      {t("predictions.result.emptyShort")}
                    </p>
                  </div>
                )}
                {ragData ? <LawCaseLawRagTabs ragData={ragData} /> : null}
              </div>
            </Card>
          </div>
        </div>

        <Card className="h-fit space-y-4 rounded-xl border border-border/40 bg-muted/10 p-6">
          <h2 className="text-base font-semibold">{t("predictions.sidebar.title")}</h2>
          {!selectedId ? (
            <div className="space-y-3">
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted/60">
                  <Scale className="h-5 w-5 text-muted-foreground/40" />
                </div>
                <p className="text-sm text-muted-foreground/60">
                  {t("predictions.result.emptyShort")}
                </p>
                <Button asChild variant="outline" size="sm" className="mt-2">
                  <Link href="/dashboard/activity">
                    {t("predictions.sidebar.viewActivity")}
                  </Link>
                </Button>
              </div>
            </div>
          ) : detailLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{t("predictions.sidebar.loading")}</span>
            </div>
          ) : detailError ? (
            <p className="text-sm text-destructive">{detailError}</p>
          ) : detail ? (
            <div className="space-y-3 text-sm">
              <div>
                <p className="font-medium">
                  {detail.case_name || t("predictions.sidebar.fallbackCaseName")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {(() => {
                    const opt = CASE_TYPE_OPTIONS.find((o) => o.value === detail.case_type)
                    const translated = opt ? t(opt.translationKey) : detail.case_type
                    const caseLabel = opt && translated !== opt.translationKey ? translated : (opt?.label ?? detail.case_type)
                    const jOpt = JURISDICTION_OPTIONS.find((o) => o.value === detail.jurisdiction)
                    const jTranslated = jOpt ? t(jOpt.translationKey) : detail.jurisdiction
                    const jurLabel = jOpt && jTranslated !== jOpt.translationKey ? jTranslated : (jOpt?.label ?? detail.jurisdiction)
                    return `${caseLabel} · ${jurLabel}`
                  })()}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("predictions.sidebar.created")}{" "}
                  {new Date(detail.created_at).toLocaleDateString()}
                </p>
              </div>
              <div className="space-y-1 text-xs text-muted-foreground">
                <p>
                  {t("predictions.sidebar.confidenceLevel")}{" "}
                  {t(`predictions.confidenceLevels.${detail.confidence_level}`)}
                </p>
              </div>
              {detail.key_factors && detail.key_factors.length > 0 && (
                <div className="space-y-1 text-xs text-muted-foreground">
                  <p className="font-medium text-foreground">
                    {t("predictions.sidebar.keyFactors")}
                  </p>
                  <ul className="list-inside list-disc space-y-1">
                    {detail.key_factors.map((factor, index) => (
                      <li key={index}>{factor}</li>
                    ))}
                  </ul>
                </div>
              )}
              {detail.strategic_recommendations &&
                detail.strategic_recommendations.length > 0 && (
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p className="font-medium text-foreground">
                      {t("predictions.sidebar.recommendations")}
                    </p>
                    <ul className="list-inside list-disc space-y-1">
                      {detail.strategic_recommendations.map((rec, index) => (
                        <li key={index}>{rec}</li>
                      ))}
                    </ul>
                  </div>
                )}
              {detail.full_analysis && (
                <div className="space-y-1 text-xs text-muted-foreground">
                  <p className="font-medium text-foreground">
                    {t("predictions.sidebar.fullAnalysis")}
                  </p>
                  <div className="max-h-64 overflow-y-auto rounded-md border bg-muted/40 p-3">
                    <pre className="whitespace-pre-wrap">
                      {detail.full_analysis}
                    </pre>
                  </div>
                  <PredictionDisclaimerFooter className="mt-2" />
                </div>
              )}
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  )
}

