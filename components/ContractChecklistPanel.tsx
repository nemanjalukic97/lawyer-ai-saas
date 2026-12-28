"use client"

import { useLanguage } from "@/components/LanguageProvider"
import type { ChecklistItemResult, ContractChecklistResult } from "@/lib/employmentChecklist"

/**
 * The employment contract's required-content check (lib/employmentChecklist.ts), shown above the
 * document. The program decided each item; the items are quoted in the act's own words.
 */
export function ContractChecklistPanel({ result }: { result: ContractChecklistResult }) {
  const { t } = useLanguage()
  const vars = { act: result.actLabel, article: result.articleLabel }

  if (!result.checked) {
    return (
      <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-700 dark:bg-amber-950/40" role="status">
        <p className="font-medium">{t("contractForm.checklist.title", vars)}</p>
        <p className="mt-1">{t("contractForm.checklist.unchecked", vars)}</p>
      </div>
    )
  }

  const by = (o: ChecklistItemResult["outcome"]) => result.items.filter((i) => i.outcome === o)
  const missing = by("missing")
  const blank = by("blank")
  const ref = by("by_reference")
  const stated = by("stated")
  const unverified = by("unverified")
  const flagged = missing.length > 0 || unverified.length > 0

  const line = (i: ChecklistItemResult, extra?: string) => (
    <li key={i.id} className="leading-snug">
      <span className="font-medium">{i.point}</span> — «{i.words}»
      {extra ? <span className="text-muted-foreground"> ({extra})</span> : null}
    </li>
  )

  if (!flagged && !blank.length && !ref.length) {
    return (
      <div className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm dark:border-emerald-800 dark:bg-emerald-950/40" role="status">
        {t("contractForm.checklist.allStated", { ...vars, stated: stated.length })}
      </div>
    )
  }

  return (
    <div
      className={`space-y-3 rounded-md border p-4 text-sm ${
        flagged ? "border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40" : "bg-muted/30"
      }`}
      role="status"
    >
      <div>
        <p className="font-medium">{t("contractForm.checklist.title", vars)}</p>
        <p className="text-muted-foreground">
          {flagged
            ? t("contractForm.checklist.lead", vars)
            : t("contractForm.checklist.allPresent", { ...vars, stated: stated.length, blank: blank.length, ref: ref.length })}
        </p>
        {result.redrafted ? <p className="text-muted-foreground">{t("contractForm.checklist.redrafted")}</p> : null}
      </div>

      {flagged && result.redraftDropped ? (
        <p className="font-medium">
          {t(result.redraftDropped === "not_better" ? "contractForm.checklist.redraftNotBetter" : "contractForm.checklist.redraftUnfinished")}
        </p>
      ) : null}

      {missing.length ? (
        <div>
          <p className="font-medium">{t("contractForm.checklist.missingHeading")}</p>
          <ul className="ml-4 list-disc space-y-1">
            {missing.map((i) =>
              line(i, i.curable && result.cure ? t("contractForm.checklist.missingCurable", { where: result.cure.where }) : t("contractForm.checklist.missingNotCurable")),
            )}
          </ul>
        </div>
      ) : null}

      {unverified.length ? (
        <div>
          <p className="font-medium">{t("contractForm.checklist.unverifiedHeading")}</p>
          <p className="text-muted-foreground">{t("contractForm.checklist.unverifiedNote")}</p>
          <ul className="ml-4 list-disc space-y-1">
            {unverified.map((i) => (
              <li key={i.id} className="leading-snug">
                <span className="font-medium">{i.point}</span> — «{i.words}»
                {i.quote ? (
                  <span className="block text-muted-foreground">
                    {t("contractForm.checklist.inContract")}: “{i.quote}”
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {blank.length ? (
        <div>
          <p className="font-medium">{t("contractForm.checklist.blankHeading")}</p>
          <ul className="ml-4 list-disc space-y-1">{blank.map((i) => line(i))}</ul>
        </div>
      ) : null}

      {ref.length && result.cure ? (
        <div>
          <p className="font-medium">{t("contractForm.checklist.refHeading")}</p>
          <p className="text-muted-foreground">
            {t("contractForm.checklist.refNote", { ...vars, where: result.cure.where })}
          </p>
          <ul className="ml-4 list-disc space-y-1">
            {ref.map((i) => line(i, i.articleToFill ? t("contractForm.checklist.articleToFill") : undefined))}
          </ul>
        </div>
      ) : null}

      {!result.cure ? <p className="text-muted-foreground">{t("contractForm.checklist.noCure", vars)}</p> : null}

      <p className="text-xs text-muted-foreground">{t("contractForm.checklist.footer")}</p>
    </div>
  )
}
