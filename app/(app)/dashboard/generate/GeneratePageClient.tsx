"use client"

import { FormEvent, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"

import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@/components/ui/select"
import { FileText, Loader2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import type { TablesInsert } from "@/lib/supabase/types"
import { aiErrorText } from "@/lib/aiErrorMessage"
import { useLanguage } from "@/components/LanguageProvider"
import { ContractDocumentView } from "@/components/ContractDocumentView"
import {
  ContractCommonFields,
  EMPTY_CONTRACT_COMMON,
  type ContractCommonValues,
} from "@/components/ContractCommonFields"
import type { StoredContractDocument } from "@/lib/contractDocument"
import {
  DEFAULT_CURRENCY_BY_JURISDICTION,
  prepareContractRequest,
  readStoredContract,
  renderAmounts,
  toStoredContract,
  type ContractAmountInput,
  type ContractDateInput,
} from "@/lib/contractGeneration"
import { ContractValidationError, requestContractDocument } from "@/lib/contractClient"
import { downloadContractDocx, printContractPdf } from "@/lib/contractDownload"
import {
  renderContractHtmlFragment,
  renderContractPlainText,
} from "@/lib/contractRender"
import { LawCaseLawRagTabs } from "@/components/LawCaseLawRagTabs"
import { OutdatedCaseLawWarningBanner } from "@/components/OutdatedCaseLawWarningBanner"
import { buildCaseLawAppendixSection } from "@/lib/formatCaseLawAppendix"
import type { RagMetadata } from "@/types/rag"
import {
  retrievalQueryForDocument,
  SHORT_RETRIEVAL_DOCUMENT_TYPES,
} from "@/lib/documentRetrievalQuery"

type DocumentType =
  | "nda"
  | "employment"
  | "power_of_attorney"
  | "sales"
  | "lease"
  | "service"

type Jurisdiction =
  | "serbia"
  | "croatia"
  | "bih_fbih"
  | "bih_rs"
  | "bih_brcko"
  | "montenegro"
  | "slovenia"

interface Option<T extends string> {
  value: T
  label: string
}

type DocumentDetail = {
  id: string
  title: string
  document_type: DocumentType
  jurisdiction: Jurisdiction
  status: string
  content: string
  stored: StoredContractDocument | null
  created_at: string
}

type TemplateDetail = {
  id: string
  title: string
  contract_type: DocumentType | null
  document_type: "power_of_attorney" | "other" | null
  jurisdiction: Jurisdiction | null
  content: string
}

const DOCUMENT_TYPE_OPTIONS: Option<DocumentType>[] = [
  { value: "nda", label: "NDA (Non-Disclosure Agreement)" },
  { value: "employment", label: "Employment Contract" },
  { value: "power_of_attorney", label: "Power of Attorney" },
  { value: "sales", label: "Sales Contract" },
  { value: "lease", label: "Lease Agreement" },
  { value: "service", label: "Service Agreement" },
]

const JURISDICTION_OPTIONS: Option<Jurisdiction>[] = [
  { value: "serbia", label: "Serbia" },
  { value: "croatia", label: "Croatia" },
  {
    value: "bih_fbih",
    label: "Bosnia & Herzegovina - Federation",
  },
  {
    value: "bih_rs",
    label: "Bosnia & Herzegovina - Republika Srpska",
  },
  {
    value: "bih_brcko",
    label: "Bosnia & Herzegovina - Brcko District",
  },
  { value: "montenegro", label: "Montenegro" },
  { value: "slovenia", label: "Slovenia" },
]

type FieldConfig = {
  name: string
  label: string
  type?: "text" | "date"
  translationKey?: string
  /** A monetary amount: parsed, rendered in figures and words, sent as a placeholder. */
  amount?: boolean
}

const BASE_FIELDS: FieldConfig[] = [
  {
    name: "party1FullName",
    label: "Party 1 Full name",
    translationKey: "generate.form.fields.party1FullName",
  },
  {
    name: "party1Address",
    label: "Party 1 Address",
    translationKey: "generate.form.fields.party1Address",
  },
  {
    name: "party2FullName",
    label: "Party 2 Full name",
    translationKey: "generate.form.fields.party2FullName",
  },
  {
    name: "party2Address",
    label: "Party 2 Address",
    translationKey: "generate.form.fields.party2Address",
  },
  {
    name: "date",
    label: "Date",
    type: "date",
    translationKey: "generate.form.fields.date",
  } as FieldConfig,
]

const ADDITIONAL_FIELDS: Record<DocumentType, FieldConfig[]> = {
  employment: [
    {
      name: "employeeName",
      label: "Employee Name",
      translationKey: "generate.fields.employeeName",
    },
    {
      name: "employerName",
      label: "Employer Name",
      translationKey: "generate.fields.employerName",
    },
    {
      name: "position",
      label: "Position",
      translationKey: "generate.fields.position",
    },
    {
      name: "startDate",
      label: "Start Date",
      type: "date",
      translationKey: "generate.fields.startDate",
    },
    {
      name: "grossSalary",
      label: "Gross salary",
      translationKey: "contractForm.grossSalary",
      amount: true,
    },
    {
      name: "workLocation",
      label: "Place of work (full address)",
      translationKey: "contractForm.workLocationAddress",
    },
  ],
  nda: [
    {
      name: "confidentialDescription",
      label: "Confidential Information Description",
      translationKey: "generate.form.fields.confidentialDescription",
    },
    {
      name: "ndaDuration",
      label: "Duration",
      translationKey: "generate.form.fields.ndaDuration",
    },
  ],
  lease: [
    {
      name: "propertyAddress",
      label: "Property Address",
      translationKey: "contractForm.propertyAddressOptional",
    },
    {
      name: "monthlyRent",
      label: "Monthly Rent",
      translationKey: "generate.fields.monthlyRent",
      amount: true,
    },
    {
      name: "leaseDuration",
      label: "Duration",
      translationKey: "generate.fields.duration",
    },
    {
      name: "landlordName",
      label: "Landlord Name",
      translationKey: "generate.fields.landlordName",
    },
    {
      name: "tenantName",
      label: "Tenant Name",
      translationKey: "generate.fields.tenantName",
    },
    {
      name: "courtVenue",
      label: "Competent court",
      translationKey: "contractForm.courtVenue",
    },
  ],
  sales: [
    {
      name: "sellerName",
      label: "Seller Name",
      translationKey: "generate.fields.sellerName",
    },
    {
      name: "buyerName",
      label: "Buyer Name",
      translationKey: "generate.fields.buyerName",
    },
    {
      name: "itemDescription",
      label: "Item Description",
      translationKey: "generate.fields.itemDescription",
    },
    {
      name: "price",
      label: "Price",
      translationKey: "generate.fields.price",
      amount: true,
    },
  ],
  service: [
    {
      name: "serviceProvider",
      label: "Service Provider",
      translationKey: "generate.fields.serviceProvider",
    },
    {
      name: "clientName",
      label: "Client Name",
      translationKey: "generate.fields.clientName",
    },
    {
      name: "serviceDescription",
      label: "Service Description",
      translationKey: "generate.fields.serviceDescription",
    },
    {
      name: "paymentTerms",
      label: "Payment Terms",
      translationKey: "generate.fields.paymentTerms",
    },
  ],
  power_of_attorney: [
    {
      name: "principalName",
      label: "Principal Name",
      translationKey: "generate.fields.principalName",
    },
    {
      name: "agentName",
      label: "Agent Name",
      translationKey: "generate.fields.agentName",
    },
    {
      name: "scopeOfAuthority",
      label: "Scope of Authority",
      translationKey: "generate.fields.scopeOfAuthority",
    },
  ],
}

type FormValues = Record<string, string>

function outputLanguageNameFromUiLanguage(
  uiLanguage: ReturnType<typeof useLanguage>["language"]
): string {
  switch (uiLanguage) {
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
}

function humanizeDocumentType(documentType: DocumentType): string {
  const option = DOCUMENT_TYPE_OPTIONS.find((opt) => opt.value === documentType)
  return option?.label ?? "Legal Document"
}

function labelForDocumentType(
  documentType: DocumentType,
  t: (key: string) => string
): string {
  const key = `generate.documentTypes.${documentType}`
  const translated = t(key)
  if (translated && translated !== key) return translated
  return humanizeDocumentType(documentType)
}

function labelForJurisdiction(jurisdiction: Jurisdiction): string {
  const option = JURISDICTION_OPTIONS.find((opt) => opt.value === jurisdiction)
  return option?.label ?? jurisdiction
}

function buildFileNameBase(documentType: DocumentType, jurisdiction: Jurisdiction): string {
  const documentLabel = humanizeDocumentType(documentType)
  const jurisdictionLabel = labelForJurisdiction(jurisdiction)

  const raw = `${documentLabel}_${jurisdictionLabel}`

  return raw
    .replace(/[()]/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
}

/** Fields that are not passed to the model as details. */
const NON_DETAIL_FIELDS = new Set(["date", "courtVenue"])

type Props = {
  selectedId: string | null
  templateId?: string | null
}

export default function GeneratePageClient({ selectedId, templateId }: Props) {
  const supabase = useMemo(() => createClient(), [])
  const { t, language: uiLanguage } = useLanguage()

  const [documentType, setDocumentType] = useState<DocumentType>("nda")
  const [jurisdiction, setJurisdiction] = useState<Jurisdiction>("serbia")

  const [formValues, setFormValues] = useState<FormValues>({})
  const [common, setCommon] = useState<ContractCommonValues>({
    ...EMPTY_CONTRACT_COMMON,
    currency: DEFAULT_CURRENCY_BY_JURISDICTION.serbia,
  })
  const currencyTouchedRef = useRef(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorDetails, setErrorDetails] = useState<string[]>([])
  const [stored, setStored] = useState<StoredContractDocument | null>(null)
  // File names read this, not the form: the form can change while `stored` stays.
  const [generatedFrom, setGeneratedFrom] = useState<{
    documentType: DocumentType
    jurisdiction: Jurisdiction
  } | null>(null)
  const [ragData, setRagData] = useState<RagMetadata | null>(null)
  /** null: nothing to report yet (no document, or the save is still running). */
  const [saveResult, setSaveResult] = useState<"saved" | "failed" | null>(null)

  const [loadedTemplateTitle, setLoadedTemplateTitle] = useState<string | null>(
    null
  )

  const [detail, setDetail] = useState<DocumentDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  // Default currency follows the jurisdiction until the user picks one.
  useEffect(() => {
    if (currencyTouchedRef.current) return
    setCommon((prev) => ({ ...prev, currency: DEFAULT_CURRENCY_BY_JURISDICTION[jurisdiction] }))
  }, [jurisdiction])

  function handleCommonChange<K extends keyof ContractCommonValues>(
    field: K,
    value: ContractCommonValues[K]
  ) {
    if (field === "currency") currencyTouchedRef.current = true
    setCommon((prev) => ({ ...prev, [field]: value }))
  }

  useEffect(() => {
    let isMounted = true

    async function loadTemplate() {
      if (!templateId) return

      try {
        const { data, error } = await supabase
          .from("templates")
          .select(
            "id, title, contract_type, document_type, jurisdiction, content, template_translations(language_code,title,description,content,content_html)"
          )
          .eq("id", templateId)
          .is("deleted_at", null)
          .maybeSingle()

        if (error) {
          throw error
        }

        if (!isMounted || !data) return

        const raw = data as any
        const tr =
          uiLanguage !== "en" && Array.isArray(raw.template_translations)
            ? raw.template_translations.find(
                (t: any) => t.language_code === uiLanguage
              )
            : null

        const template: TemplateDetail = {
          id: raw.id,
          title: (tr?.title as string | undefined) ?? raw.title,
          contract_type: (raw.contract_type as DocumentType | null) ?? null,
          document_type:
            (raw.document_type as TemplateDetail["document_type"]) ?? null,
          jurisdiction: (raw.jurisdiction as Jurisdiction | null) ?? null,
          content: (tr?.content as string | undefined) ?? raw.content,
        }

        if (template.document_type === "power_of_attorney") {
          setDocumentType("power_of_attorney")
        } else if (template.contract_type) {
          setDocumentType(template.contract_type)
        }
        if (template.jurisdiction) {
          setJurisdiction(template.jurisdiction)
        }
        setLoadedTemplateTitle(template.title)
      } catch (error) {
        if (process.env.NODE_ENV !== "production") {
          // eslint-disable-next-line no-console
          console.error("Failed to load template:", error)
        }
      }
    }

    void loadTemplate()

    return () => {
      isMounted = false
    }
  }, [supabase, templateId, uiLanguage])

  const additionalFields = useMemo(
    () => ADDITIONAL_FIELDS[documentType],
    [documentType]
  )

  const outputLanguageName = useMemo(
    () => outputLanguageNameFromUiLanguage(uiLanguage),
    [uiLanguage]
  )

  const requiredFieldNames = useMemo(
    () =>
      ["party1FullName", "party1Address", "party2FullName", "party2Address", "date"],
    []
  )

  const isFormComplete = useMemo(() => {
    return (
      common.placeOfSigning.trim().length > 0 &&
      requiredFieldNames.every((name) => {
        const v = formValues[name]
        return typeof v === "string" && v.trim().length > 0
      })
    )
  }, [formValues, requiredFieldNames, common.placeOfSigning])

  const caseLawAppendix = useMemo(
    () =>
      buildCaseLawAppendixSection(ragData?.caseLawSources ?? [], {
        title: t("generate.result.caseLawSection.title"),
        basedOn: t("generate.result.caseLawSection.basedOn"),
      }),
    [ragData?.caseLawSources, t]
  )

  function handleFieldChange(name: string, value: string) {
    setFormValues((prev) => ({
      ...prev,
      [name]: value,
    }))
  }

  useEffect(() => {
    // Default date to today so we avoid placeholder output.
    const today = new Date().toISOString().slice(0, 10)
    setFormValues((prev) => ({
      ...prev,
      date: typeof prev.date === "string" && prev.date.trim() ? prev.date : today,
    }))
  }, [])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()

    if (!isFormComplete) {
      setError(
        common.placeOfSigning.trim()
          ? "Please fill in Full name, Address, and Date before generating."
          : t("contractForm.placeRequired")
      )
      return
    }

    const fields = ADDITIONAL_FIELDS[documentType]
    const amountInputs: ContractAmountInput[] = fields
      .filter((f) => f.amount)
      .map((f) => ({ key: f.name, label: f.label, raw: formValues[f.name] ?? "" }))
    // Date fields become {{date:key}} placeholders, formatted by the renderer.
    const dateInputs: ContractDateInput[] = fields
      .filter((f) => f.type === "date" && !NON_DETAIL_FIELDS.has(f.name))
      .map((f) => ({ key: f.name, label: f.label, iso: formValues[f.name] ?? "" }))
    const amountCheck = renderAmounts(amountInputs, common.currency, uiLanguage)
    if (amountCheck.errors.length) {
      const bad = amountCheck.errors
        .map((e) => {
          const f = fields.find((x) => x.name === e.key)
          return f?.translationKey ? t(f.translationKey) : e.label
        })
        .join(", ")
      setError(`${bad}: ${t("contractForm.amountInvalid")}`)
      setErrorDetails([])
      return
    }

    setError(null)
    setErrorDetails([])
    // The document on screen and its sources stay until the new one arrives, so a failed
    // generation leaves the lawyer with what they had.
    setIsGenerating(true)

    const courtVenue = documentType === "lease" ? formValues.courtVenue ?? "" : ""

    try {
      const details = [
        { label: "Party 1 full name", value: formValues.party1FullName ?? "" },
        { label: "Party 1 address", value: formValues.party1Address ?? "" },
        { label: "Party 2 full name", value: formValues.party2FullName ?? "" },
        { label: "Party 2 address", value: formValues.party2Address ?? "" },
        ...fields
          .filter((f) => !f.amount && f.type !== "date" && !NON_DETAIL_FIELDS.has(f.name))
          .map((f) => ({ label: f.label, value: formValues[f.name] ?? "" })),
      ]

      const prepared = prepareContractRequest({
        documentKind: humanizeDocumentType(documentType),
        documentKey: documentType,
        jurisdiction,
        secondaryJurisdiction:
          common.secondaryJurisdiction === "none" ? null : common.secondaryJurisdiction,
        language: uiLanguage,
        documentNumber: common.documentNumber,
        placeOfSigning: common.placeOfSigning,
        date: formValues.date ?? "",
        currency: common.currency,
        details,
        amounts: amountInputs,
        dates: dateInputs,
        courtVenue,
      })

      const documentCategoryMap: Record<string, string> = {
        "nda": "confidentiality",
        "employment": "labor",
        "power_of_attorney": "civil",
        "sales": "civil",
        "lease": "civil",
        "service": "civil",
      }

      const mappedCategory = documentCategoryMap[documentType]
        ?? "civil"
      const retrievalQuery = SHORT_RETRIEVAL_DOCUMENT_TYPES.has(documentType)
        ? retrievalQueryForDocument(documentType, jurisdiction)
        : null

      const { document, rag } = await requestContractDocument({
        prepared,
        featureType: "document_generation",
        jurisdiction,
        category: mappedCategory,
        outputLanguage: outputLanguageName,
        retrievalQuery,
      })

      const nextStored = toStoredContract(document, uiLanguage, prepared.amounts, courtVenue, prepared.dates)
      // All together: the new document must never appear with the old one's sources.
      setRagData(rag)
      setStored(nextStored)
      setGeneratedFrom({ documentType, jurisdiction })
      setSaveResult(null)

      let saved = false
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser()

        if (user) {
          const documentTypeLabel = humanizeDocumentType(documentType)
          const jurisdictionLabel = labelForJurisdiction(jurisdiction)

          const insertPayload: TablesInsert<"documents"> = {
            user_id: user.id,
            title: `${documentTypeLabel} - ${jurisdictionLabel}`,
            document_type: documentType,
            jurisdiction,
            content: renderContractPlainText(nextStored),
            content_html: renderContractHtmlFragment(nextStored),
            status: "draft",
            ai_generated: true,
            generation_params: {
              outputLanguage: outputLanguageName,
              uiLanguage,
              formValues,
              common,
              contractDocument: nextStored,
            } as unknown as TablesInsert<"documents">["generation_params"],
          }

          // A refused insert does not throw: it comes back as `error`.
          const { error: insertError } = await supabase.from("documents").insert(insertPayload)
          if (insertError) throw new Error(insertError.message)
          saved = true
        }
      } catch (saveError) {
        if (process.env.NODE_ENV !== "production") {
          // eslint-disable-next-line no-console
          console.error(
            "Failed to save generated document:",
            saveError instanceof Error ? saveError.message : String(saveError)
          )
        }
      }
      // Not signed in any more counts as not saved, too.
      setSaveResult(saved ? "saved" : "failed")
    } catch (err) {
      if (err instanceof ContractValidationError) {
        setError(t("contractForm.validationFailed"))
        setErrorDetails(err.details)
      } else {
        setError(aiErrorText(err, t, "aiErrors.failed"))
      }
    } finally {
      setIsGenerating(false)
    }
  }

  const baseAndAdditionalFields: FieldConfig[] = useMemo(
    () => [...BASE_FIELDS, ...additionalFields],
    [additionalFields]
  )

  function handleDownloadPdf() {
    if (!stored || !generatedFrom) return
    printContractPdf(stored, buildFileNameBase(generatedFrom.documentType, generatedFrom.jurisdiction) || "document")
  }

  async function handleDownloadDocx() {
    if (!stored || !generatedFrom) return
    try {
      await downloadContractDocx(stored, buildFileNameBase(generatedFrom.documentType, generatedFrom.jurisdiction) || "document")
    } catch (downloadError) {
      if (process.env.NODE_ENV !== "production") {
        // eslint-disable-next-line no-console
        console.error(
          "Failed to download DOCX:",
          downloadError instanceof Error
            ? downloadError.message
            : String(downloadError)
        )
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
          .from("documents")
          .select(
            "id, title, document_type, jurisdiction, status, content, generation_params, created_at"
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
          setDetailError("Record not found")
          return
        }

        const detail: DocumentDetail = {
          id: data.id,
          title: data.title,
          document_type: data.document_type,
          jurisdiction: data.jurisdiction,
          status: data.status,
          content: data.content,
          stored: readStoredContract(
            (data.generation_params as { contractDocument?: unknown } | null)?.contractDocument
          ),
          created_at: data.created_at,
        }

        setDetail(detail)
      } catch (error) {
        if (!isMounted) return
        if (process.env.NODE_ENV !== "production") {
          // eslint-disable-next-line no-console
          console.error("Failed to load document detail:", error)
        }
        setDetail(null)
        setDetailError("Record not found")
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
  }, [selectedId, supabase])

  return (
    <div className="min-h-screen bg-background px-4 py-10">
      <div className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-[minmax(0,2fr),minmax(0,1.2fr)]">
        <div className="flex flex-col gap-8">
          <header className="mb-8 pb-6 border-b border-border/40 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <p className="text-xs font-medium tracking-widest text-muted-foreground/40 uppercase mb-2">
                {t("generate.header.kicker")}
              </p>
              <h1 className="text-3xl font-bold tracking-tight text-foreground">
                {t("generate.header.title")}
              </h1>
              <p className="mt-1.5 text-sm text-muted-foreground/70 max-w-2xl">
                {t("generate.header.subtitle")}
              </p>
            </div>
            <div className="shrink-0 mt-1">
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard">{t("generate.header.back")}</Link>
              </Button>
            </div>
          </header>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr),minmax(0,1.2fr)]">
            <Card className="rounded-xl border border-border/40 bg-muted/10 p-6">
              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="grid gap-4 md:grid-cols-3">
                  <div className="space-y-2">
                    <Label className="mb-1.5 text-xs font-medium text-muted-foreground/70">
                      {t("generate.form.documentType.label")}
                    </Label>
                    <Select
                      value={documentType}
                      onValueChange={(value) =>
                        setDocumentType(value as DocumentType)
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue
                          placeholder={t(
                            "generate.form.documentType.placeholder"
                          )}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {DOCUMENT_TYPE_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {labelForDocumentType(option.value, t)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label className="mb-1.5 text-xs font-medium text-muted-foreground/70">
                      {t("generate.form.jurisdiction.label")}
                    </Label>
                    <Select
                      value={jurisdiction}
                      onValueChange={(value) =>
                        setJurisdiction(value as Jurisdiction)
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue
                          placeholder={t(
                            "generate.form.jurisdiction.placeholder"
                          )}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {JURISDICTION_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {t("generate.form.details.title")}
                  </p>

                  <ContractCommonFields
                    values={common}
                    onChange={handleCommonChange}
                    jurisdiction={jurisdiction}
                    jurisdictionOptions={JURISDICTION_OPTIONS}
                    t={t}
                  />

                  <div className="grid gap-4 md:grid-cols-2">
                    {baseAndAdditionalFields.map((field) => (
                      <div key={field.name} className="space-y-1.5">
                        <Label htmlFor={field.name}>
                          {field.translationKey ? t(field.translationKey) : field.label}
                        </Label>
                        <Input
                          id={field.name}
                          type={field.type ?? "text"}
                          inputMode={field.amount ? "decimal" : undefined}
                          value={formValues[field.name] ?? ""}
                          required={requiredFieldNames.includes(field.name)}
                          onChange={(event) =>
                            handleFieldChange(field.name, event.target.value)
                          }
                        />
                        {field.amount ? (
                          <p className="text-xs text-muted-foreground">
                            {t("contractForm.amountHelp")} · {common.currency}
                          </p>
                        ) : field.name === "courtVenue" ? (
                          <p className="text-xs text-muted-foreground">
                            {t("contractForm.courtVenueHelp")}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  <p className="text-xs text-muted-foreground">
                    {t("generate.form.details.help")}
                  </p>
                </div>

                {error && (
                  <div className="space-y-1 text-sm text-destructive" role="alert">
                    <p>{error}</p>
                    {errorDetails.length > 0 && (
                      <>
                        <p className="text-xs font-medium">{t("contractForm.validationDetails")}</p>
                        <ul className="list-disc pl-5 text-xs">
                          {errorDetails.map((d, i) => (
                            <li key={i}>{d}</li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" disabled={isGenerating || !isFormComplete}>
                    {isGenerating && (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    )}
                    {isGenerating
                      ? t("generate.form.actions.generating")
                      : t("generate.form.actions.generate")}
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    {t("generate.form.actions.note")}
                  </p>
                </div>
              </form>
            </Card>

            <Card className="flex min-h-[420px] flex-col rounded-xl border border-border/40 bg-muted/10 p-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold">
                    {t("generate.result.title")}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("generate.result.subtitle")}
                  </p>
                </div>
                {stored && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadPdf}
                      disabled={!stored}
                    >
                      {t("generate.result.downloadPdf")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadDocx}
                      disabled={!stored}
                    >
                      {t("generate.result.downloadDocx")}
                    </Button>
                  </div>
                )}
              </div>

              {saveResult === "saved" && (
                <p className="mt-3 text-xs font-medium text-emerald-600">
                  {t("generate.result.saved")}
                </p>
              )}
              {saveResult === "failed" && (
                <p className="mt-3 text-sm font-medium text-destructive" role="alert">
                  {t("generate.result.notSaved")}
                </p>
              )}

              {stored && (isGenerating || error) ? (
                <p
                  className="mt-4 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm font-medium dark:border-amber-700 dark:bg-amber-950/40"
                  role="status"
                >
                  {isGenerating && <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />}
                  {t(isGenerating ? "generate.result.oldWhileGenerating" : "generate.result.oldVersion")}
                </p>
              ) : null}

              <div className="mt-4 flex-1 rounded-md border bg-muted/40 p-4">
                {stored ? (
                  <div className={`max-h-[720px] overflow-y-auto ${isGenerating ? "opacity-40" : ""}`} aria-busy={isGenerating}>
                    <ContractDocumentView stored={stored} />
                    {caseLawAppendix ? (
                      <pre className="mt-4 whitespace-pre-wrap text-xs font-serif leading-relaxed text-muted-foreground">
                        {caseLawAppendix}
                      </pre>
                    ) : null}
                  </div>
                ) : loadedTemplateTitle ? (
                  <p className="text-sm text-muted-foreground">
                    {t("generate.result.templateLoaded.prefix")}{" "}
                    <span className="font-medium">{loadedTemplateTitle}</span>.{" "}
                    {t("generate.result.templateLoaded.suffix")}
                  </p>
                ) : (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted/60">
                      <FileText className="h-5 w-5 text-muted-foreground/40" />
                    </div>
                    <p className="text-sm text-muted-foreground/60">
                      {t("generate.result.emptyShort")}
                    </p>
                  </div>
                )}
              </div>
              {ragData ? <LawCaseLawRagTabs ragData={ragData} /> : null}
              <OutdatedCaseLawWarningBanner
                caseLawSources={ragData?.caseLawSources ?? []}
              />
            </Card>
          </div>
        </div>

        <Card className="h-fit space-y-4 rounded-xl border border-border/40 bg-muted/10 p-6">
          <h2 className="text-base font-semibold">
            {t("generate.sidebar.title")}
          </h2>
          {!selectedId ? (
            <div className="space-y-3">
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted/60">
                  <FileText className="h-5 w-5 text-muted-foreground/40" />
                </div>
                <p className="text-sm text-muted-foreground/60">
                  {t("generate.result.emptyShort")}
                </p>
                <Button asChild variant="outline" size="sm" className="mt-2">
                  <Link href="/dashboard/activity">
                    {t("generate.sidebar.viewActivity")}
                  </Link>
                </Button>
              </div>
            </div>
          ) : detailLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{t("generate.sidebar.loading")}</span>
            </div>
          ) : detailError ? (
            <p className="text-sm text-destructive">{detailError}</p>
          ) : detail ? (
            <div className="space-y-3 text-sm">
              <div>
                <p className="font-medium">{detail.title}</p>
                <p className="text-xs text-muted-foreground">
                  {labelForDocumentType(detail.document_type, t)} ·{" "}
                  {labelForJurisdiction(detail.jurisdiction)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("generate.sidebar.status")} {detail.status}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("generate.sidebar.created")}{" "}
                  {new Date(detail.created_at).toLocaleDateString()}
                </p>
              </div>
              <div className="space-y-1 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">Content</p>
                <div className="max-h-96 overflow-y-auto rounded-md border bg-muted/40 p-3">
                  {detail.stored ? (
                    <ContractDocumentView stored={detail.stored} className="text-[10px]" />
                  ) : (
                    <pre className="whitespace-pre-wrap">{detail.content}</pre>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  )
}

