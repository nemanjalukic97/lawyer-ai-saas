/**
 * Where each redline change goes in the contract.
 *
 * Every position is an index into the ORIGINAL text, and all edits are applied
 * in one pass over it, so no edit moves another. The preview is built from the
 * segments below and the downloaded text is read off the same segments, so the
 * two cannot disagree.
 */

export type ChangeType = "addition" | "deletion" | "replacement"

export type RedlineChange = {
  id: string
  type: ChangeType
  original: string
  suggested: string
  reason: string
  accepted: boolean | null
  position: number
}

export type SegmentState = "pending" | "accepted"

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "addition"; text: string; state: SegmentState; fromReplacement: boolean }
  /** Only undecided changes: once accepted, the removed text is no longer shown. */
  | { kind: "deletion"; text: string; state: "pending"; fromReplacement: boolean }

export type UnplacedReason =
  /** The text to change does not stand in the contract, letter for letter. */
  | "notFound"
  /** Another accepted change already covers that text. */
  | "overlap"
  /** The change has nothing to insert or remove, or its position is not in the text. */
  | "invalid"

export type UnplacedChange = { change: RedlineChange; reason: UnplacedReason }

export type RedlineResult = {
  segments: Segment[]
  finalText: string
  /** Accepted changes that are NOT in `finalText`. The lawyer has to be told. */
  unplaced: UnplacedChange[]
}

type Span = { start: number; end: number; change: RedlineChange }
type Insertion = { at: number; text: string; change: RedlineChange }

/** Start of the occurrence of `needle` closest to `position`; the earlier one on a tie. */
export function nearestOccurrence(text: string, needle: string, position: number): number {
  if (!needle) return -1
  let best = -1
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + 1)) {
    if (best !== -1 && Math.abs(i - position) >= Math.abs(best - position)) break
    best = i
  }
  return best
}

/** The first place at or after `position` where a new clause can stand. */
export function findInsertionPoint(text: string, position: number): number {
  const from = Math.min(position, text.length)
  // Already between two paragraphs: searching on would skip the next one.
  if (from === 0 || text.slice(0, from).endsWith("\n\n")) return from

  // From the second newline of a paragraph break, the break ends one character on.
  if (text[from - 1] === "\n" && text[from] === "\n") return from + 1

  const rest = text.slice(from)
  const paragraphEnd = rest.indexOf("\n\n")
  if (paragraphEnd !== -1 && paragraphEnd < 200) return from + paragraphEnd + 2

  const lineEnd = rest.indexOf("\n")
  if (lineEnd !== -1 && lineEnd < 150) return from + lineEnd + 1

  const sentenceEnd = rest.search(/\.\s/)
  if (sentenceEnd !== -1 && sentenceEnd < 200) return from + sentenceEnd + 2

  if (rest.length < 200) return text.length

  // Never inside a word.
  return from + rest.search(/\s|$/)
}

/** The new text with the breaks it needs, so it is not joined to its neighbours. */
function withSeparators(text: string, at: number, suggested: string): string {
  const before = text.slice(0, at)
  if (at === text.length) return before ? `\n\n${suggested}` : suggested
  if (at === 0 || before.endsWith("\n\n")) return `${suggested}\n\n`
  if (before.endsWith("\n")) return `${suggested}\n`
  const lead = /\s$/.test(before) ? "" : " "
  const trail = /\s/.test(text[at]) ? "" : " "
  return `${lead}${suggested}${trail}`
}

export function applyRedline(originalText: string, changes: RedlineChange[]): RedlineResult {
  const unplaced: UnplacedChange[] = []
  const spans: Span[] = []
  const insertions: Insertion[] = []

  // Accepted changes take their place first, so an undecided one never affects the download.
  const accepted = changes.filter((c) => c.accepted === true)
  const pending = changes.filter((c) => c.accepted == null)
  const ordered = [...accepted, ...pending]

  const reject = (change: RedlineChange, reason: UnplacedReason) => {
    if (change.accepted === true) unplaced.push({ change, reason })
  }

  for (const change of ordered) {
    if (change.type === "addition") continue
    if (!change.original) {
      reject(change, "invalid")
      continue
    }
    const start = nearestOccurrence(originalText, change.original, change.position)
    if (start === -1) {
      reject(change, "notFound")
      continue
    }
    const end = start + change.original.length
    // Not moved to another occurrence: that would change a clause nobody pointed at.
    if (spans.some((s) => start < s.end && end > s.start)) {
      reject(change, "overlap")
      continue
    }
    spans.push({ start, end, change })
  }
  spans.sort((a, b) => a.start - b.start)

  for (const change of ordered) {
    if (change.type !== "addition") continue
    const suggested = change.suggested.trim()
    if (!suggested || change.position < 0) {
      reject(change, "invalid")
      continue
    }
    let at = findInsertionPoint(originalText, change.position)
    // Text cannot go inside a passage that was replaced or removed: it goes after it.
    for (const s of spans) {
      if (s.change.accepted === true && at > s.start && at < s.end) {
        at = findInsertionPoint(originalText, s.end)
      }
    }
    insertions.push({ at, text: withSeparators(originalText, at, suggested), change })
  }
  // The sort is stable: at the same place, the order of the model's positions, then of its list.
  const listOrder = new Map(changes.map((c, i) => [c, i]))
  insertions.sort(
    (a, b) =>
      a.at - b.at ||
      a.change.position - b.change.position ||
      listOrder.get(a.change)! - listOrder.get(b.change)!
  )

  const segments: Segment[] = []
  const stateOf = (c: RedlineChange): SegmentState => (c.accepted === true ? "accepted" : "pending")
  let nextInsertion = 0

  /** Original text from `start` to `end`, with the additions that fall before `end`. */
  const emitOriginal = (start: number, end: number, span: Span | null) => {
    let cursor = start
    const emit = (to: number) => {
      if (to <= cursor) return
      const text = originalText.slice(cursor, to)
      if (!span) segments.push({ kind: "text", text })
      else if (span.change.accepted !== true) {
        const fromReplacement = span.change.type === "replacement"
        segments.push({ kind: "deletion", text, state: "pending", fromReplacement })
      }
      cursor = to
    }
    while (nextInsertion < insertions.length) {
      const { at, text, change } = insertions[nextInsertion]
      // What stands exactly at the start of a passage goes before it, at its end after it.
      if (span ? at >= end : at > end) break
      emit(at)
      segments.push({ kind: "addition", text, state: stateOf(change), fromReplacement: false })
      nextInsertion++
    }
    emit(end)
  }

  let cursor = 0
  for (const span of spans) {
    emitOriginal(cursor, span.start, null)
    emitOriginal(span.start, span.end, span)
    if (span.change.type === "replacement" && span.change.suggested) {
      segments.push({
        kind: "addition",
        text: span.change.suggested,
        state: stateOf(span.change),
        fromReplacement: true,
      })
    }
    cursor = span.end
  }
  emitOriginal(cursor, originalText.length, null)

  return { segments, finalText: textOf(segments), unplaced }
}

/** The contract with the accepted changes only; undecided ones leave the original as it is. */
function textOf(segments: Segment[]): string {
  return segments
    .filter((s) => s.kind !== "addition" || s.state === "accepted")
    .map((s) => s.text)
    .join("")
}
