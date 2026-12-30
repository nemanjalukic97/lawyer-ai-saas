/**
 * One contract layout, three outputs: screen preview (components/
 * ContractDocumentView.tsx), print HTML for window.print(), and DOCX.
 *
 * All three are built from buildContractLayout(), so they cannot drift:
 *   - document number line, then place and date, top LEFT (as in the CEC's
 *     ugovor o djelu, under the letterhead)
 *   - legal-basis formula (if any) as running text above the title
 *   - title centred, upper case, larger than the body
 *   - parties numbered
 *   - each article: heading centred on its own line, rubrika centred in
 *     parentheses below it, body justified underneath; blank line between
 *   - signature block, two columns, line + role (+ name) under each
 *
 * Case law, if any, is shown under the document on screen and kept in the saved copy. The print
 * page and the DOCX leave it out: they go to the other side. It has its own file (buildCaseLawDocx).
 */

import {
  AlignmentType,
  Document as DocxDocument,
  LineRuleType,
  Paragraph,
  Table,
  TableBorders,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx"

import {
  documentNumberLabel,
  FILL_IN_LINE,
  formatArticleHeading,
  resolvePlaceholders,
  type CaseLawAppendix,
  type StoredContractDocument,
} from "./contractDocument"

export type ContractLayout = {
  numberLine: string
  placeDateLine: string
  legalBasis: string | null
  title: string
  parties: string[]
  recital: string[]
  articles: Array<{ heading: string; rubrika: string; paragraphs: string[] }>
  closing: string[]
  /** rows of up to two signatories */
  signatureRows: Array<Array<{ role: string; name: string }>>
  /** printed as stored: it quotes rulings, so placeholders are not resolved in it */
  caseLaw: CaseLawAppendix | null
}

function paragraphs(text: string | null): string[] {
  if (!text) return []
  return text
    .split(/\r?\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
}

export function buildContractLayout(stored: StoredContractDocument): ContractLayout {
  const { document: doc, language, amounts, courtVenue } = stored
  const fill = (s: string) => resolvePlaceholders(s, amounts, courtVenue, stored.dates ?? {})

  const numberValue = doc.documentNumber?.trim() ? doc.documentNumber.trim() : FILL_IN_LINE
  const placeDate = [doc.place.trim(), doc.date.trim()].filter(Boolean).join(", ")

  const parties = doc.parties.map((p, i) => {
    const bits = [p.name, p.address, ...(p.identifiers ?? [])].map((s) => s.trim()).filter(Boolean)
    return `${i + 1}. ${bits.join(", ")} (${p.role})`
  })

  const signatureRows: ContractLayout["signatureRows"] = []
  for (let i = 0; i < doc.signatories.length; i += 2) {
    signatureRows.push(doc.signatories.slice(i, i + 2))
  }

  return {
    numberLine: `${documentNumberLabel(language)} ${numberValue}`,
    placeDateLine: placeDate,
    legalBasis: doc.legalBasis ? fill(doc.legalBasis) : null,
    title: doc.title.toLocaleUpperCase(),
    parties: parties.map(fill),
    recital: paragraphs(doc.recital).map(fill),
    articles: doc.articles.map((a) => ({
      heading: formatArticleHeading(a.number, language),
      rubrika: `(${a.rubrika})`,
      paragraphs: paragraphs(a.body).map(fill),
    })),
    closing: paragraphs(doc.closing).map(fill),
    signatureRows,
    caseLaw: stored.caseLaw ?? null,
  }
}

/* ------------------------------------------------------------------ */
/* HTML (print, and the CSS the screen preview shares)                 */
/* ------------------------------------------------------------------ */

/** Scoped under .contract-doc so the preview can inject it without leaking. */
export const CONTRACT_CSS = `
.contract-doc { font-family: "Times New Roman", Times, serif; font-size: 12pt; line-height: 1.6; color: #000; }
.contract-doc p { margin: 0; }
.contract-doc .cd-meta { text-align: left; margin-bottom: 1.6em; }
.contract-doc .cd-legal-basis { text-align: justify; margin-bottom: 1.2em; }
.contract-doc .cd-title { text-align: center; font-size: 16pt; font-weight: bold; text-transform: uppercase; margin: 0.8em 0 1.2em; letter-spacing: 0.02em; }
.contract-doc .cd-parties p { text-align: justify; margin-bottom: 0.4em; }
.contract-doc .cd-recital { text-align: justify; margin: 1em 0 0.4em; }
.contract-doc .cd-article { margin-top: 1.6em; break-inside: avoid-page; }
.contract-doc .cd-article-heading { text-align: center; font-weight: bold; break-after: avoid; }
.contract-doc .cd-article-rubrika { text-align: center; break-after: avoid; margin-bottom: 0.5em; }
.contract-doc .cd-article-body p { text-align: justify; margin-bottom: 0.5em; }
.contract-doc .cd-closing { text-align: justify; margin-top: 1.6em; }
.contract-doc .cd-signatures { width: 100%; margin-top: 3em; border-collapse: collapse; break-inside: avoid; }
.contract-doc .cd-signatures td { width: 50%; text-align: center; vertical-align: top; padding: 2.5em 1.5em 0; }
.contract-doc .cd-sign-line { border-top: 1px solid #000; margin: 0 auto 0.3em; width: 80%; }
.contract-doc .cd-sign-role { font-weight: bold; }
.contract-doc .cd-caselaw { margin-top: 3em; padding-top: 1em; border-top: 1px solid #999; font-size: 10pt; }
.contract-doc .cd-caselaw-title { font-weight: bold; text-transform: uppercase; }
.contract-doc .cd-caselaw-note { font-style: italic; margin-bottom: 1em; }
.contract-doc .cd-caselaw-case { margin-bottom: 1em; break-inside: avoid; }
.contract-doc .cd-caselaw-heading { font-weight: bold; }
`

const PRINT_PAGE_CSS = `
@page { size: A4; margin: 2.5cm 2.5cm 2.5cm 2.5cm; }
html, body { margin: 0; padding: 0; background: #fff; }
@media screen { body { padding: 2.5cm; max-width: 21cm; margin: 0 auto; box-sizing: border-box; } }
`

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/** The document body as an HTML fragment (also stored in content_html). */
export function renderContractHtmlFragment(stored: StoredContractDocument): string {
  const l = buildContractLayout(stored)
  const out: string[] = []
  out.push(`<div class="contract-doc">`)
  out.push(`<div class="cd-meta"><p>${esc(l.numberLine)}</p><p>${esc(l.placeDateLine)}</p></div>`)
  if (l.legalBasis) out.push(`<p class="cd-legal-basis">${esc(l.legalBasis)}</p>`)
  out.push(`<h1 class="cd-title">${esc(l.title)}</h1>`)
  out.push(`<div class="cd-parties">${l.parties.map((p) => `<p>${esc(p)}</p>`).join("")}</div>`)
  for (const r of l.recital) out.push(`<p class="cd-recital">${esc(r)}</p>`)
  for (const a of l.articles) {
    out.push(
      `<section class="cd-article"><p class="cd-article-heading">${esc(a.heading)}</p>` +
        `<p class="cd-article-rubrika">${esc(a.rubrika)}</p>` +
        `<div class="cd-article-body">${a.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("")}</div></section>`,
    )
  }
  for (const c of l.closing) out.push(`<p class="cd-closing">${esc(c)}</p>`)
  out.push(`<table class="cd-signatures"><tbody>`)
  for (const row of l.signatureRows) {
    out.push(
      `<tr>${row
        .map(
          (s) =>
            `<td><div class="cd-sign-line"></div><p class="cd-sign-role">${esc(s.role)}</p>${
              s.name ? `<p class="cd-sign-name">${esc(s.name)}</p>` : ""
            }</td>`,
        )
        .join("")}${row.length === 1 ? "<td></td>" : ""}</tr>`,
    )
  }
  out.push(`</tbody></table>`)
  if (l.caseLaw) {
    out.push(
      `<section class="cd-caselaw"><p class="cd-caselaw-title">${esc(l.caseLaw.title)}</p>` +
        `<p class="cd-caselaw-note">${esc(l.caseLaw.note)}</p>` +
        l.caseLaw.cases
          .map(
            (c) =>
              `<div class="cd-caselaw-case"><p class="cd-caselaw-heading">${esc(c.heading)}</p><p>${esc(c.text)}</p></div>`,
          )
          .join("") +
        `<p>${esc(l.caseLaw.basedOn)}</p></section>`,
    )
  }
  out.push(`</div>`)
  return out.join("\n")
}

/** A complete page for window.print() (and headless --print-to-pdf). Without the case law. */
export function renderContractPrintHtml(stored: StoredContractDocument, pageTitle: string): string {
  return `<!DOCTYPE html>
<html lang="${stored.language}">
<head>
<meta charset="UTF-8">
<title>${esc(pageTitle)}</title>
<style>${PRINT_PAGE_CSS}${CONTRACT_CSS}</style>
</head>
<body>
${renderContractHtmlFragment({ ...stored, caseLaw: null })}
</body>
</html>`
}

/* ------------------------------------------------------------------ */
/* Plain text (stored in content for signing, lists, older readers)    */
/* ------------------------------------------------------------------ */

export function renderContractPlainText(stored: StoredContractDocument): string {
  const l = buildContractLayout(stored)
  const lines: string[] = []
  lines.push(l.numberLine, l.placeDateLine, "")
  if (l.legalBasis) lines.push(l.legalBasis, "")
  lines.push(l.title, "")
  lines.push(...l.parties, "")
  if (l.recital.length) lines.push(...l.recital, "")
  for (const a of l.articles) {
    lines.push(a.heading, a.rubrika, ...a.paragraphs, "")
  }
  if (l.closing.length) lines.push(...l.closing, "")
  for (const row of l.signatureRows) {
    lines.push(row.map(() => "____________________").join("        "))
    lines.push(row.map((s) => s.role).join("        "))
    if (row.some((s) => s.name)) lines.push(row.map((s) => s.name).join("        "))
    lines.push("")
  }
  if (l.caseLaw) {
    lines.push("---", "", l.caseLaw.title.toLocaleUpperCase(), l.caseLaw.note, "")
    for (const c of l.caseLaw.cases) lines.push(`- ${c.heading}`, `  ${c.text}`, "")
    lines.push(l.caseLaw.basedOn)
  }
  return lines.join("\n").trimEnd() + "\n"
}

/* ------------------------------------------------------------------ */
/* DOCX                                                                */
/* ------------------------------------------------------------------ */

const FONT = "Times New Roman"
const BODY_SIZE = 24 // half-points: 12pt
const TITLE_SIZE = 32 // 16pt
const LINE = { line: 384, lineRule: LineRuleType.AUTO } // 1.6 lines

function run(text: string, opts: { bold?: boolean; size?: number } = {}): TextRun {
  return new TextRun({ text, font: FONT, size: opts.size ?? BODY_SIZE, bold: opts.bold })
}

function para(
  text: string,
  alignment: (typeof AlignmentType)[keyof typeof AlignmentType],
  opts: { bold?: boolean; size?: number; before?: number; after?: number; keepNext?: boolean } = {},
): Paragraph {
  return new Paragraph({
    alignment,
    keepNext: opts.keepNext,
    spacing: { ...LINE, before: opts.before ?? 0, after: opts.after ?? 0 },
    children: [run(text, opts)],
  })
}

/** Without the case law: see buildCaseLawDocx. */
export function buildContractDocx(stored: StoredContractDocument): DocxDocument {
  const l = buildContractLayout(stored)
  const children: Array<Paragraph | Table> = []

  children.push(para(l.numberLine, AlignmentType.LEFT))
  children.push(para(l.placeDateLine, AlignmentType.LEFT, { after: 360 }))
  if (l.legalBasis) children.push(para(l.legalBasis, AlignmentType.JUSTIFIED, { after: 240 }))
  children.push(para(l.title, AlignmentType.CENTER, { bold: true, size: TITLE_SIZE, before: 120, after: 360 }))
  for (const p of l.parties) children.push(para(p, AlignmentType.JUSTIFIED, { after: 80 }))
  l.recital.forEach((r, i) => children.push(para(r, AlignmentType.JUSTIFIED, { before: i === 0 ? 240 : 0, after: 80 })))

  for (const a of l.articles) {
    children.push(para(a.heading, AlignmentType.CENTER, { bold: true, before: 360, keepNext: true }))
    children.push(para(a.rubrika, AlignmentType.CENTER, { after: 120, keepNext: true }))
    for (const p of a.paragraphs) children.push(para(p, AlignmentType.JUSTIFIED, { after: 120 }))
  }

  l.closing.forEach((c, i) => children.push(para(c, AlignmentType.JUSTIFIED, { before: i === 0 ? 360 : 0 })))

  const cell = (s?: { role: string; name: string }) =>
    new TableCell({
      width: { size: 50, type: WidthType.PERCENTAGE },
      borders: TableBorders.NONE,
      children: s
        ? [
            para("______________________________", AlignmentType.CENTER, { before: 720 }),
            para(s.role, AlignmentType.CENTER, { bold: true }),
            ...(s.name ? [para(s.name, AlignmentType.CENTER)] : []),
          ]
        : [new Paragraph({})],
    })

  if (l.signatureRows.length) {
    children.push(new Paragraph({ spacing: { before: 480 }, children: [] }))
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: TableBorders.NONE,
        rows: l.signatureRows.map(
          (row) => new TableRow({ cantSplit: true, children: [cell(row[0]), cell(row[1])] }),
        ),
      }),
    )
  }

  return docxFile(l.title, children)
}

/** The rulings as a file of their own, so they cannot go out inside the document. */
export function buildCaseLawDocx(caseLaw: CaseLawAppendix): DocxDocument {
  return docxFile(caseLaw.title, [
    para(caseLaw.title.toLocaleUpperCase(), AlignmentType.LEFT, { bold: true }),
    para(caseLaw.note, AlignmentType.LEFT, { after: 240 }),
    ...caseLaw.cases.flatMap((c) => [
      para(c.heading, AlignmentType.LEFT, { bold: true, keepNext: true }),
      para(c.text, AlignmentType.JUSTIFIED, { after: 200 }),
    ]),
    para(caseLaw.basedOn, AlignmentType.LEFT),
  ])
}

function docxFile(title: string, children: Array<Paragraph | Table>): DocxDocument {
  return new DocxDocument({
    creator: "Legantis",
    title,
    styles: { default: { document: { run: { font: FONT, size: BODY_SIZE } } } },
    sections: [
      {
        properties: {
          page: { margin: { top: 1417, bottom: 1417, left: 1417, right: 1417 } }, // 2.5 cm
        },
        children,
      },
    ],
  })
}
