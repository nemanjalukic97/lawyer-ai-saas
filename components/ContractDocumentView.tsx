"use client"

import { useMemo } from "react"

import type { StoredContractDocument } from "@/lib/contractDocument"
import { buildContractLayout, CONTRACT_CSS } from "@/lib/contractRender"

/**
 * Screen preview of a typed contract. Same layout and the same CSS as the
 * print HTML and (structurally) the DOCX — see lib/contractRender.ts.
 * Rendered on a white sheet so it reads as the printed page in both themes.
 */
export function ContractDocumentView({
  stored,
  className,
}: {
  stored: StoredContractDocument
  className?: string
}) {
  const l = useMemo(() => buildContractLayout(stored), [stored])

  return (
    <div className={className}>
      <style>{CONTRACT_CSS}</style>
      <div className="rounded-sm bg-white px-8 py-10 shadow-sm">
        <div className="contract-doc">
          <div className="cd-meta">
            <p>{l.numberLine}</p>
            <p>{l.placeDateLine}</p>
          </div>
          {l.legalBasis ? <p className="cd-legal-basis">{l.legalBasis}</p> : null}
          <h1 className="cd-title">{l.title}</h1>
          <div className="cd-parties">
            {l.parties.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          {l.recital.map((r, i) => (
            <p key={i} className="cd-recital">
              {r}
            </p>
          ))}
          {l.articles.map((a, i) => (
            <section key={i} className="cd-article">
              <p className="cd-article-heading">{a.heading}</p>
              <p className="cd-article-rubrika">{a.rubrika}</p>
              <div className="cd-article-body">
                {a.paragraphs.map((p, j) => (
                  <p key={j}>{p}</p>
                ))}
              </div>
            </section>
          ))}
          {l.closing.map((c, i) => (
            <p key={i} className="cd-closing">
              {c}
            </p>
          ))}
          <table className="cd-signatures">
            <tbody>
              {l.signatureRows.map((row, i) => (
                <tr key={i}>
                  {row.map((s, j) => (
                    <td key={j}>
                      <div className="cd-sign-line" />
                      <p className="cd-sign-role">{s.role}</p>
                      {s.name ? <p className="cd-sign-name">{s.name}</p> : null}
                    </td>
                  ))}
                  {row.length === 1 ? <td /> : null}
                </tr>
              ))}
            </tbody>
          </table>
          {l.caseLaw ? (
            <section className="cd-caselaw">
              <p className="cd-caselaw-title">{l.caseLaw.title}</p>
              <p className="cd-caselaw-note">{l.caseLaw.note}</p>
              {l.caseLaw.cases.map((c, i) => (
                <div key={i} className="cd-caselaw-case">
                  <p className="cd-caselaw-heading">{c.heading}</p>
                  <p>{c.text}</p>
                </div>
              ))}
              <p>{l.caseLaw.basedOn}</p>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  )
}
