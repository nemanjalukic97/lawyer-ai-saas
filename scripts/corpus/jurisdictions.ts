import type { HeadingStyle } from "./_tmp-a26-run.ts"

export type JurisdictionId =
  | "serbia"
  | "bih_fbih"
  | "bih_rs"
  | "bih_brcko"
  | "croatia"
  | "slovenia"
  | "montenegro"

export type RowSelection =
  | { kind: "snapshot-ids"; path: string }
  | { kind: "window-rows" }
  | { kind: "chunk-index"; exclude: readonly string[] }

/**
 * Acts whose stored text is missing, measured before the chunk-index
 * selection was widened. They stay as stored rows. The unique-integer
 * test would have admitted them; it is not what keeps them out.
 * That test admits 3,763 of 3,764 laws and is a formality. The protection
 * is the heading finder and keeps().
 */
export const SLOVENIA_LEFT_OUT: readonly { law: string; reason: string }[] = [
  {
    law: "Zakon o delovnih razmerjih (ZDR-1)",
    reason: "Headings jump 5 to 7, 11 to 15, 67 to 72 and 182 to 185. Articles 12, 13, 14, 68, 69, 70, 71 and 183 are not in the text. The stored text opens in the directive list, and the seam after the 2013 signature continues as a pay paragraph.",
  },
  {
    law: "Obligacijski zakonik (OZ)",
    reason: "No article 1 or 2. The text opens at paragraph (2). Heading jumps such as 13 to 21 and 439 to 447 are larger than the one-chunk holes beside them.",
  },
  {
    law: "Zakon o tujcih (uradno prečiščeno besedilo) (ZTuj-2-UPB15)",
    reason: "The chunk before number 259 ends mid-word and the next chunk starts at paragraph (15).",
  },
  {
    law: "Zakon o informacijski varnosti (ZInfV-1)",
    reason: "Articles 1 and 2 do not occur. The text opens at paragraph (2), and the only hole is the missing first chunk.",
  },
  {
    law: "Zakon o spremembah in dopolnitvah Zakona o maturi (ZMat-C)",
    reason: "Headings run 1 to 9, then 12 and 13. Articles 10 and 11 are not in the text.",
  },
]

export type JurisdictionConfig = {
  id: JurisdictionId
  commencementPhrases: readonly string[]
  headings: HeadingStyle
  rowSelection: RowSelection
  /** Chemicals cut, collision and gap sets, and citation genitives. Serbia only. */
  serbiaExtensions: boolean
  /** The named-article exception list stays on the Serbia entry only. */
  useSerbiaNamed: boolean
  expectedLaws: number | null
  articleFile: string
  insertFile: string
  planFile: string
  reportFile: string
  droppedFile: string
}

function files(id: JurisdictionId): Pick<JurisdictionConfig, "articleFile" | "insertFile" | "planFile" | "reportFile" | "droppedFile"> {
  return {
    articleFile: `${id}-article-file-rebuild.jsonl`,
    insertFile: `${id}-insert-rebuild.jsonl`,
    planFile: `${id}-a42-plan-rebuild.jsonl`,
    reportFile: `${id}-a42-report-rebuild.json`,
    droppedFile: `${id}-a42-dropped-rebuild.jsonl`,
  }
}

const windowRows: RowSelection = { kind: "window-rows" }

/**
 * Window rows are every row of a law in which at least half the rows have
 * text_local length from 1900 to 2100 characters. The short last window of
 * such a law is included. A law stored as real articles, including the RS
 * labour act, stays out of this bucket. Serbia does not use it: the proof
 * reads scripts/out/serbia-phase2-snapshot-ids.txt, the same input set as
 * the original cutter.
 * Slovenia does not use the window. A unique positive integer on every
 * chunk admits 3,763 of 3,764 laws. That is a formality, not a safety
 * check. The protection is the heading finder and keeps(). Five acts
 * whose text is missing are listed in SLOVENIA_LEFT_OUT and stay uncut.
 * The one law the integer test itself drops is the one-row stub whose
 * number is not 1.
 *
 * headings "serbia" is line-start Članak, Члан and Član, and an inline hit
 * only for Cyrillic Члан after a numbered capital rubric. "clan" adds the
 * same inline guard for Član, Члан and Članak. "clen" is the shared
 * Slovenian expression: a line-start number or roman with "člen", a letter
 * on the number, a non-breaking space, and "Člen N". It does not match
 * "Article" or "Članak". Every jurisdiction also turns
 * on letterBefore, lowerSuffix and starAfter: a missing line break before
 * Члан, a missing break after the digits, and "Члан N.*" are headings in
 * every stored text, not a Serbia special case.
 * Commencement is the last row whose text contains any configured phrase.
 * A law with none of the phrases stays is_excerpt false throughout.
 * Serbia's phrase is exactly "ступа на снагу".
 */
export const JURISDICTIONS: Record<JurisdictionId, JurisdictionConfig> = {
  serbia: {
    id: "serbia",
    commencementPhrases: ["ступа на снагу"],
    headings: "serbia",
    rowSelection: { kind: "snapshot-ids", path: "scripts/out/serbia-phase2-snapshot-ids.txt" },
    serbiaExtensions: true,
    useSerbiaNamed: true,
    expectedLaws: 2966,
    ...files("serbia"),
  },
  bih_fbih: {
    id: "bih_fbih",
    commencementPhrases: ["stupa na snagu"],
    headings: "clan",
    rowSelection: windowRows,
    serbiaExtensions: false,
    useSerbiaNamed: false,
    expectedLaws: null,
    ...files("bih_fbih"),
  },
  bih_rs: {
    id: "bih_rs",
    commencementPhrases: ["ступа на снагу", "stupa na snagu"],
    headings: "clan",
    rowSelection: windowRows,
    serbiaExtensions: false,
    useSerbiaNamed: false,
    expectedLaws: null,
    ...files("bih_rs"),
  },
  bih_brcko: {
    id: "bih_brcko",
    commencementPhrases: ["stupa na snagu"],
    headings: "clan",
    rowSelection: windowRows,
    serbiaExtensions: false,
    useSerbiaNamed: false,
    expectedLaws: null,
    ...files("bih_brcko"),
  },
  croatia: {
    id: "croatia",
    commencementPhrases: ["stupa na snagu"],
    headings: "clan",
    rowSelection: windowRows,
    serbiaExtensions: false,
    useSerbiaNamed: false,
    expectedLaws: null,
    ...files("croatia"),
  },
  slovenia: {
    id: "slovenia",
    commencementPhrases: ["začne veljati"],
    headings: "clen",
    rowSelection: { kind: "chunk-index", exclude: SLOVENIA_LEFT_OUT.map((row) => row.law) },
    serbiaExtensions: false,
    useSerbiaNamed: false,
    expectedLaws: null,
    ...files("slovenia"),
  },
  montenegro: {
    id: "montenegro",
    commencementPhrases: ["stupa na snagu"],
    headings: "clan",
    rowSelection: windowRows,
    serbiaExtensions: false,
    useSerbiaNamed: false,
    expectedLaws: null,
    ...files("montenegro"),
  },
}

/*
PLAN NOTES, not acted on in this task.

a. The long Serbia k values on the joined windows are repeated text in the
source, so the same sentence can enter the article file twice. Закон о
хемикалијама windows 228–229 repeat 186 characters. The judge-evaluation
pravilnik and the forest-seed pravilnik repeat rules of underscores. The
public-service catalogue repeats a requirements block. These have not been
matched to the 255 duplicate groups in live Serbia. That match is a later
test of its own, after the splits.

b. The 24,714 snapshot ids still live in Serbia are a separate future batch,
and they are the ones with the long repeats: k = 244 on the publisher's note,
k = 227 on the English anode sentence. When that batch is split, the question
returns for that batch. It does not touch bih_fbih, bih_rs or bih_brcko,
whose largest letter-bearing match is three characters inside one word.
*/
