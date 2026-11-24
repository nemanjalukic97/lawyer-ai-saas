"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { CURRENCIES, currencySymbol, type Currency } from "@/lib/amountInWords"
import type { ContractJurisdiction } from "@/lib/contractGeneration"

export type ContractCommonValues = {
  documentNumber: string
  placeOfSigning: string
  /** "none" when not set */
  secondaryJurisdiction: ContractJurisdiction | "none"
  currency: Currency
}

export const EMPTY_CONTRACT_COMMON: ContractCommonValues = {
  documentNumber: "",
  placeOfSigning: "",
  secondaryJurisdiction: "none",
  currency: "RSD",
}

type Props = {
  values: ContractCommonValues
  onChange: <K extends keyof ContractCommonValues>(field: K, value: ContractCommonValues[K]) => void
  /** Primary jurisdiction; excluded from the secondary list. */
  jurisdiction: ContractJurisdiction | null
  jurisdictionOptions: Array<{ value: ContractJurisdiction; label: string }>
  t: (key: string) => string
  errors?: Partial<Record<keyof ContractCommonValues, string>>
  /** Which fields to show here; the wizard splits them over two steps. */
  show?: Array<keyof ContractCommonValues>
}

export function ContractCommonFields({
  values,
  onChange,
  jurisdiction,
  jurisdictionOptions,
  t,
  errors,
  show = ["documentNumber", "placeOfSigning", "secondaryJurisdiction", "currency"],
}: Props) {
  const has = (f: keyof ContractCommonValues) => show.includes(f)

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {has("placeOfSigning") && (
        <div className="space-y-1.5">
          <Label htmlFor="placeOfSigning">{t("contractForm.placeOfSigning")}</Label>
          <Input
            id="placeOfSigning"
            required
            value={values.placeOfSigning}
            onChange={(e) => onChange("placeOfSigning", e.target.value)}
          />
          {errors?.placeOfSigning && <p className="text-xs text-destructive">{errors.placeOfSigning}</p>}
        </div>
      )}
      {has("documentNumber") && (
        <div className="space-y-1.5">
          <Label htmlFor="documentNumber">{t("contractForm.documentNumber")}</Label>
          <Input
            id="documentNumber"
            value={values.documentNumber}
            onChange={(e) => onChange("documentNumber", e.target.value)}
          />
          <p className="text-xs text-muted-foreground">{t("contractForm.documentNumberHelp")}</p>
        </div>
      )}
      {has("secondaryJurisdiction") && (
        <div className="space-y-1.5">
          <Label>{t("contractForm.secondaryJurisdiction")}</Label>
          <Select
            value={values.secondaryJurisdiction}
            onValueChange={(v) => onChange("secondaryJurisdiction", v as ContractCommonValues["secondaryJurisdiction"])}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t("contractForm.secondaryJurisdictionNone")}</SelectItem>
              {jurisdictionOptions
                .filter((o) => o.value !== jurisdiction)
                .map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{t("contractForm.secondaryJurisdictionHelp")}</p>
        </div>
      )}
      {has("currency") && (
        <div className="space-y-1.5">
          <Label>{t("contractForm.currency")}</Label>
          <Select value={values.currency} onValueChange={(v) => onChange("currency", v as Currency)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c === currencySymbol(c) ? c : `${c} (${currencySymbol(c)})`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{t("contractForm.currencyHelp")}</p>
        </div>
      )}
    </div>
  )
}
