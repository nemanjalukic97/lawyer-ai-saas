/**
 * Global legal-terminology synonyms for the keyword channel only.
 * Bidirectional phrase map — not jurisdiction-keyed.
 *
 * Stemming for inflected single-word keys is injected by the caller
 * (avoids a circular import with keywordVariants).
 */

/** Latin phrases from the cartesian product, excluding the original query. */
export const MAX_SYNONYM_PHRASE_EXPANSIONS = 16

/** Single-word keys shorter than this are never expanded (too ambiguous). */
export const MIN_SINGLE_WORD_SYNONYM_KEY_LEN = 6

/** Undirected edges; both directions are registered at load time. */
const SYNONYM_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["tražbina", "potraživanje"],
  ["razvrgnuće suvlasništva", "razvrgnuće suvlasničke zajednice"],
  ["razvrgnuće suvlasništva", "dioba suvlasništva"],
  ["obveza", "obaveza"],
  ["obvezno pravo", "obligaciono pravo"],
  ["kazneni", "krivični"],
  ["stjecanje", "sticanje"],
  ["poduzeće", "preduzeće"],
  ["trgovačko društvo", "privredno društvo"],
  ["ugovor o djelu", "ugovor o delu"],
  ["uknjižba", "upis u zemljišne knjige"],
  ["uknjižba", "zemljišnoknjižni upis"],
  ["uknjižiti", "upisati u zemljišne knjige"],
  ["gruntovnica", "zemljišna knjiga"],
  ["gruntovni", "zemljišnoknjižni"],
  ["brisovna dozvola", "dozvola za brisanje"],
  ["zabilježba", "zabilježba u zemljišnoj knjizi"],
  ["dosjelost", "održaj"],
  ["vlasništvo", "svojina"],
  ["nekretnina", "nepokretnost"],
  ["suvlasništvo", "susvojina"],
  ["služnost", "službenost"],
]

function normalizePhrase(phrase: string): string {
  return phrase.trim().replace(/\s+/g, " ").toLowerCase()
}

/** key (lowercase) → synonym phrases (original casing preserved for display/patterns) */
const SYNONYM_MAP: Map<string, string[]> = (() => {
  const map = new Map<string, Set<string>>()
  for (const [a, b] of SYNONYM_PAIRS) {
    const na = normalizePhrase(a)
    const nb = normalizePhrase(b)
    if (!map.has(na)) map.set(na, new Set())
    if (!map.has(nb)) map.set(nb, new Set())
    map.get(na)!.add(b)
    map.get(nb)!.add(a)
  }
  const out = new Map<string, string[]>()
  for (const [k, set] of map) {
    out.set(k, [...set])
  }
  return out
})()

/** Dictionary keys longest-first so multi-word phrases win over fragments. */
const DICTIONARY_KEYS_LONGEST_FIRST = [...SYNONYM_MAP.keys()].sort(
  (a, b) => b.length - a.length || a.localeCompare(b),
)

const SINGLE_WORD_KEYS = DICTIONARY_KEYS_LONGEST_FIRST.filter(
  (k) => !k.includes(" ") && k.length >= MIN_SINGLE_WORD_SYNONYM_KEY_LEN,
)

const SINGLE_WORD_KEY_SET = new Set(SINGLE_WORD_KEYS)

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

type Span = { start: number; end: number }

function overlaps(spans: Span[], start: number, end: number): boolean {
  return spans.some((s) => start < s.end && end > s.start)
}

function isWholeToken(lower: string, start: number, end: number): boolean {
  const leftOk = start === 0 || /\s/.test(lower[start - 1] ?? "")
  const rightOk = end === lower.length || /\s/.test(lower[end] ?? "")
  return leftOk && rightOk
}

type SynonymSlot = {
  start: number
  end: number
  singleWordSynonyms: string[]
  multiWordSynonyms: string[]
}

function splitSynonyms(synonyms: string[]): {
  singleWord: string[]
  multiWord: string[]
} {
  const singleWord: string[] = []
  const multiWord: string[] = []
  for (const synonym of synonyms) {
    if (normalizePhrase(synonym).includes(" ")) multiWord.push(synonym)
    else singleWord.push(synonym)
  }
  return { singleWord, multiWord }
}

function tryAddSlot(
  slots: SynonymSlot[],
  usedSpans: Span[],
  start: number,
  end: number,
  synonyms: string[],
): void {
  if (synonyms.length === 0) return
  if (overlaps(usedSpans, start, end)) return
  const { singleWord, multiWord } = splitSynonyms(synonyms)
  if (singleWord.length === 0 && multiWord.length === 0) return
  slots.push({ start, end, singleWordSynonyms: singleWord, multiWordSynonyms: multiWord })
  usedSpans.push({ start, end })
}

/** One slot's texts. `original` is null when a synonym spells the same as the text it replaces. */
type SlotOptions = { start: number; end: number; original: string | null; synonyms: string[] }

/**
 * Options that read the same after normalising give the same phrase, and only the first such phrase
 * is kept: the one with more substitutions, then the earlier synonym. Dropping the others here
 * keeps the walk from stepping through runs of duplicates.
 */
function distinctSlotOptions(trimmed: string, slot: SynonymSlot): SlotOptions {
  const original = trimmed.slice(slot.start, slot.end)
  const seen = new Set<string>()
  const synonyms = slot.singleWordSynonyms.filter((synonym) => {
    const norm = normalizePhrase(synonym)
    if (seen.has(norm)) return false
    seen.add(norm)
    return true
  })
  return {
    start: slot.start,
    end: slot.end,
    original: seen.has(normalizePhrase(original)) ? null : original,
    synonyms,
  }
}

/**
 * Every combination of slot options, one at a time: most substitutions first, then slot by slot with
 * the original before its synonyms. A choice is 0 for the original, i for the i-th synonym.
 *
 * The number of combinations doubles or more with each slot (an ordinary property dispute has more
 * than twenty), so they must never be collected. Each step costs one pass over the slots.
 */
function* slotChoices(slots: SlotOptions[]): Generator<readonly number[]> {
  const n = slots.length
  // Slots from i on that have no original to fall back to.
  const forcedFrom = new Array<number>(n + 1).fill(0)
  for (let i = n - 1; i >= 0; i--) {
    forcedFrom[i] = forcedFrom[i + 1]! + (slots[i]!.original === null ? 1 : 0)
  }

  const choice = new Array<number>(n).fill(0)
  /** The first arrangement of `substitutions` over the slots from `from` on. */
  const fill = (from: number, substitutions: number) => {
    let left = substitutions
    for (let i = from; i < n; i++) {
      const keepOriginal = slots[i]!.original !== null && n - i - 1 >= left
      choice[i] = keepOriginal ? 0 : 1
      if (!keepOriginal) left--
    }
  }

  for (let total = n; total >= Math.max(1, forcedFrom[0]!); total--) {
    fill(0, total)
    for (;;) {
      yield choice
      // Advance the last slot that can move while the slots after it still make up the total.
      let after = 0
      let i = n - 1
      for (; i >= 0; i--) {
        const current = choice[i]!
        if (current === 0 ? after > forcedFrom[i + 1]! : current < slots[i]!.synonyms.length) break
        if (current > 0) after++
      }
      if (i < 0) break
      if (choice[i] === 0) after--
      choice[i]!++
      fill(i + 1, after)
    }
  }
}

/** Full substitution first; drop fewest-swap (longest-tail) combinations at the cap. */
function cartesianSingleWordExpansions(
  trimmed: string,
  slots: SynonymSlot[],
  maxExpansions: number,
  seen: Set<string>,
): string[] {
  const options = slots
    .filter((s) => s.singleWordSynonyms.length > 0)
    .map((s) => distinctSlotOptions(trimmed, s))
  if (options.length === 0 || maxExpansions <= 0) return []

  const inTextOrder = options.map((_, i) => i).sort((a, b) => options[a]!.start - options[b]!.start)
  const expansions: string[] = []
  const originalNorm = normalizePhrase(trimmed)
  for (const choice of slotChoices(options)) {
    const parts: string[] = []
    let cursor = 0
    for (const i of inTextOrder) {
      const slot = options[i]!
      const picked = choice[i]!
      parts.push(trimmed.slice(cursor, slot.start), picked === 0 ? slot.original! : slot.synonyms[picked - 1]!)
      cursor = slot.end
    }
    parts.push(trimmed.slice(cursor))
    const phrase = parts.join("").trim().replace(/\s+/g, " ")
    const norm = normalizePhrase(phrase)
    if (!norm || norm === originalNorm || seen.has(norm)) continue
    seen.add(norm)
    expansions.push(phrase)
    if (expansions.length >= maxExpansions) break
  }
  return expansions
}

function pushMultiWordExpansions(args: {
  synonyms: string[]
  expansions: string[]
  seen: Set<string>
  maxExpansions: number
}): void {
  const { synonyms, expansions, seen, maxExpansions } = args
  for (const synonym of synonyms) {
    if (expansions.length >= maxExpansions) return
    const expanded = normalizePhrase(synonym)
    if (!expanded || seen.has(expanded)) continue
    if (!expanded.includes(" ") && SINGLE_WORD_KEY_SET.has(expanded)) continue
    seen.add(expanded)
    expansions.push(expanded)
  }
}

function buildStemToSingleKeys(
  stemWord: (word: string) => string,
): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (const key of SINGLE_WORD_KEYS) {
    const stem = stemWord(key)
    const list = map.get(stem) ?? []
    list.push(key)
    map.set(stem, list)
  }
  return map
}

/**
 * Find dictionary keys in the query (longest-match-first, non-overlapping)
 * and collect up to `maxExpansions` alternate phrases.
 * Does not include the original query.
 *
 * Multi-word keys require an exact phrase substring.
 * When `stemWord` is provided, single-word keys also match query tokens that
 * share the same stem (so "potraživanja" bridges via lemma "potraživanje").
 */
function isEligibleDictionaryKey(key: string): boolean {
  if (key.includes(" ")) return true
  return key.length >= MIN_SINGLE_WORD_SYNONYM_KEY_LEN
}

function isLoneSynonymWordQuery(
  trimmed: string,
  stemWord?: (word: string) => string,
): boolean {
  const tokens = trimmed.split(/\s+/).filter(Boolean)
  if (tokens.length !== 1) return false
  const token = tokens[0].toLowerCase()
  if (SINGLE_WORD_KEY_SET.has(token)) return true
  if (!stemWord) return false
  const stem = stemWord(token)
  return SINGLE_WORD_KEYS.some((key) => stemWord(key) === stem)
}

export function expandQueryWithLegalSynonyms(
  query: string,
  maxExpansions: number = MAX_SYNONYM_PHRASE_EXPANSIONS,
  stemWord?: (word: string) => string,
): string[] {
  const trimmed = query.trim().replace(/\s+/g, " ")
  if (!trimmed || maxExpansions <= 0) return []

  // Lone "obaveza" / "potraživanje" etc. — no other content word → no expansion.
  if (isLoneSynonymWordQuery(trimmed, stemWord)) return []

  const lower = trimmed.toLowerCase()
  const usedSpans: Span[] = []
  const slots: SynonymSlot[] = []

  // Pass 1: longest exact phrase / whole-token match.
  // Single-word keys must be a full token so "održaj" does not fire inside
  // "održajem" and splice to "dosjelostem". Inflected tokens are Pass 2.
  for (const key of DICTIONARY_KEYS_LONGEST_FIRST) {
    if (!isEligibleDictionaryKey(key)) continue

    const re = new RegExp(escapeRegExp(key), "gi")
    let match: RegExpExecArray | null
    while ((match = re.exec(lower)) !== null) {
      const start = match.index
      const end = start + match[0].length
      if (overlaps(usedSpans, start, end)) continue
      if (!key.includes(" ") && !isWholeToken(lower, start, end)) continue

      const synonyms = SYNONYM_MAP.get(key) ?? []
      tryAddSlot(slots, usedSpans, start, end, synonyms)
    }
  }

  // Pass 2: single-word stem matches for inflected forms not caught above.
  if (stemWord) {
    const stemToKeys = buildStemToSingleKeys(stemWord)
    const tokenRe = /\S+/g
    let tokenMatch: RegExpExecArray | null
    while ((tokenMatch = tokenRe.exec(lower)) !== null) {
      const start = tokenMatch.index
      const end = start + tokenMatch[0].length
      if (overlaps(usedSpans, start, end)) continue

      const stem = stemWord(tokenMatch[0])
      const keys = stemToKeys.get(stem)
      if (!keys || keys.length === 0) continue

      for (const key of keys) {
        const synonyms = SYNONYM_MAP.get(key) ?? []
        if (synonyms.length === 0) continue
        tryAddSlot(slots, usedSpans, start, end, synonyms)
        break
      }
    }
  }

  const seen = new Set<string>()
  const expansions: string[] = []

  // Cross-product of single-word slots, full swap first.
  expansions.push(
    ...cartesianSingleWordExpansions(trimmed, slots, maxExpansions, seen),
  )

  // Multi-word synonym values replace the whole query (not spliced).
  if (expansions.length < maxExpansions) {
    for (const slot of slots) {
      if (expansions.length >= maxExpansions) break
      pushMultiWordExpansions({
        synonyms: slot.multiWordSynonyms,
        expansions,
        seen,
        maxExpansions,
      })
    }
  }

  return expansions
}
