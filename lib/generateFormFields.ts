/**
 * What the Generate page asks for, by document type, and how it reaches the model.
 */

import { CONTRACT_FIELD_LABELS } from "./contractFieldLabels"
import type { ContractAmountInput, ContractDateInput } from "./contractGeneration"

export type DocumentType =
  | "nda"
  | "employment"
  | "power_of_attorney"
  | "sales"
  | "lease"
  | "service"

export type FieldConfig = {
  name: string
  label: string
  type?: "text" | "date"
  translationKey?: string
  /** A monetary amount: parsed, rendered in figures and words, sent as a placeholder. */
  amount?: boolean
}

/** A party's name or address: the stored field is party1/party2, the label is the party's role. */
const party = (name: string, label: string, translationKey: string): FieldConfig => ({ name, label, translationKey })

/** Role fields, in the contract wizard's words. */
const roles = (first: string, second: string): FieldConfig[] => [
  party("party1FullName", CONTRACT_FIELD_LABELS[`${first}Name`], `contracts.fields.${first}Name`),
  party("party1Address", CONTRACT_FIELD_LABELS[`${first}Address`], `contracts.fields.${first}Address`),
  party("party2FullName", CONTRACT_FIELD_LABELS[`${second}Name`], `contracts.fields.${second}Name`),
  party("party2Address", CONTRACT_FIELD_LABELS[`${second}Address`], `contracts.fields.${second}Address`),
]

/**
 * Each party is asked for ONCE, by role. Asking for "Party 1" and again for the employer sent the
 * model a name together with "Employer Name: not given — write {{blank}}".
 */
export const PARTY_FIELDS: Record<DocumentType, FieldConfig[]> = {
  employment: roles("employer", "employee"),
  service: roles("serviceProvider", "client"),
  sales: roles("seller", "buyer"),
  lease: roles("landlord", "tenant"),
  // An NDA can bind both sides, so it has no roles to ask by.
  nda: [
    party("party1FullName", "Party 1 full name", "generate.form.fields.party1FullName"),
    party("party1Address", "Party 1 address", "generate.form.fields.party1Address"),
    party("party2FullName", "Party 2 full name", "generate.form.fields.party2FullName"),
    party("party2Address", "Party 2 address", "generate.form.fields.party2Address"),
  ],
  power_of_attorney: [
    party("party1FullName", "Principal full name", "generate.fields.principalName"),
    party("party1Address", "Principal address", "generate.fields.principalAddress"),
    party("party2FullName", "Agent full name", "generate.fields.agentName"),
    party("party2Address", "Agent address", "generate.fields.agentAddress"),
  ],
}

export const DATE_FIELD: FieldConfig = {
  name: "date",
  label: "Date",
  type: "date",
  translationKey: "generate.form.fields.date",
}

export const ADDITIONAL_FIELDS: Record<DocumentType, FieldConfig[]> = {
  employment: [
    {
      name: "position",
      label: CONTRACT_FIELD_LABELS.jobTitle,
      translationKey: "generate.fields.position",
    },
    {
      name: "startDate",
      label: CONTRACT_FIELD_LABELS.startDate,
      type: "date",
      translationKey: "generate.fields.startDate",
    },
    {
      name: "grossSalary",
      label: CONTRACT_FIELD_LABELS.grossSalary,
      translationKey: "contractForm.grossSalary",
      amount: true,
    },
    {
      name: "workLocation",
      label: CONTRACT_FIELD_LABELS.workLocation,
      translationKey: "contractForm.workLocationAddress",
    },
    {
      name: "contractDuration",
      label: CONTRACT_FIELD_LABELS.contractDuration,
      translationKey: "contracts.fields.contractDuration",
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
      name: "courtVenue",
      label: "Competent court",
      translationKey: "contractForm.courtVenue",
    },
  ],
  sales: [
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
      name: "scopeOfAuthority",
      label: "Scope of Authority",
      translationKey: "generate.fields.scopeOfAuthority",
    },
  ],
}

/** Fields that are not passed to the model as details. */
const NON_DETAIL_FIELDS = new Set(["date", "courtVenue"])

export function generateFormInput(
  documentType: DocumentType,
  formValues: Record<string, string>,
): { details: Array<{ label: string; value: string }>; amounts: ContractAmountInput[]; dates: ContractDateInput[] } {
  const fields = ADDITIONAL_FIELDS[documentType]
  return {
    details: [
      ...PARTY_FIELDS[documentType],
      ...fields.filter((f) => !f.amount && f.type !== "date" && !NON_DETAIL_FIELDS.has(f.name)),
    ].map((f) => ({ label: f.label, value: formValues[f.name] ?? "" })),
    amounts: fields.filter((f) => f.amount).map((f) => ({ key: f.name, label: f.label, raw: formValues[f.name] ?? "" })),
    // Date fields become {{date:key}} placeholders, formatted by the renderer.
    dates: fields
      .filter((f) => f.type === "date" && !NON_DETAIL_FIELDS.has(f.name))
      .map((f) => ({ key: f.name, label: f.label, iso: formValues[f.name] ?? "" })),
  }
}
