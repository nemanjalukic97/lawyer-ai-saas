/**
 * Name matching for the conflict-of-interest check.
 *
 * A missed name is a false "no matches"; a name matched too loosely buries the real one. So:
 * - Spelling is folded: script, case and diacritics do not count (Marković = Markovic = Марковић,
 *   Đorđević = Djordjevic = Dordevic).
 * - Two or more words must all be there as whole words, in any order.
 * - One word also finds names that start with it (Marko finds Marković).
 * - Free text is declined (protiv Marka Markovića), so there the words may carry a case ending,
 *   the same case on every word, and must stand together.
 */
import { cyrillicToLatin } from "./serbianTransliteration"

type Token = { folded: string; start: number; end: number; capital: boolean }

export type ProseMatch = { start: number; end: number }

export type NameQuery = {
  /** Significant words, folded. Empty when the input has no letters or digits. */
  words: string[]
  /** Set when the input is an e-mail address. */
  email: string | null
}

const EXTRA_CYRILLIC: Record<string, string> = { ќ: "ć", ѓ: "đ", ѕ: "dz", й: "j" }
const EXTRA_LATIN: Record<string, string> = { đ: "d", ł: "l", ø: "o", ß: "ss", æ: "ae" }

/** Company forms are written in too many ways to count for or against a match. */
const LEGAL_FORMS = new Set([
  "doo", "jdoo", "dooel", "dd", "ad", "od", "kd", "dno", "sp", "szr", "sztr", "str", "zr", "jp",
  "ltd", "llc", "inc", "gmbh", "ag", "kg", "plc", "srl", "spa",
])

const MAIL_PROVIDERS = new Set([
  "gmail", "yahoo", "ymail", "outlook", "hotmail", "live", "msn", "icloud", "me", "proton", "protonmail", "mail",
])

const MIN_PREFIX = 3
const MIN_PREFIX_IN_PROSE = 4

export function foldName(input: string): string {
  if (/^[\x00-\x7f]*$/.test(input)) return input.toLowerCase().replace(/dj/g, "d")
  const lower = input.normalize("NFC").toLowerCase().replace(/[ќѓѕй]/g, (ch) => EXTRA_CYRILLIC[ch])
  return (/[\u0400-\u04ff]/.test(lower) ? cyrillicToLatin(lower) : lower)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[đłøßæ]/g, (ch) => EXTRA_LATIN[ch])
    .replace(/dj/g, "d")
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  for (const m of text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
    const start = m.index
    const end = start + m[0].length
    const folded = foldName(m[0])
    if (!folded) continue
    // d.o.o. / d. o. o. / A.D. are one word.
    const prev = tokens[tokens.length - 1]
    if (prev && [...m[0]].length === 1 && isSpacedAbbreviation(text, prev, start)) {
      prev.folded += folded
      prev.end = end
      continue
    }
    tokens.push({ folded, start, end, capital: /^\p{Lu}/u.test(m[0]) })
  }
  return tokens
}

function isSpacedAbbreviation(text: string, prev: Token, nextStart: number): boolean {
  return (
    /^\.\s?$/.test(text.slice(prev.end, nextStart)) &&
    /^\p{L}(\.\s?\p{L})*$/u.test(text.slice(prev.start, prev.end))
  )
}

function significant(tokens: string[]): string[] {
  const kept = tokens.filter((t) => t.length > 1 && !LEGAL_FORMS.has(t))
  return [...new Set(kept.length ? kept : tokens)]
}

export function parseNameQuery(input: string): NameQuery {
  const trimmed = input.trim()
  return {
    words: significant(tokenize(trimmed).map((t) => t.folded)),
    email: /^\S+@\S+$/.test(trimmed) ? trimmed.toLowerCase() : null,
  }
}

/** For a field that holds a name: a client, a company, a contract party. */
export function matchesName(value: string | null | undefined, query: NameQuery): boolean {
  if (!value || query.words.length === 0) return false
  const words = significant(tokenize(value).map((t) => t.folded))
  if (query.words.length === 1) {
    const [q] = query.words
    return words.some((w) => w === q || (q.length >= MIN_PREFIX && w.startsWith(q)))
  }
  const inField = new Set(words)
  if (query.words.every((q) => inField.has(q))) return true
  // The record may be the shorter form: "Marko Petar Marković" typed, "Marko Marković" stored.
  const inQuery = new Set(query.words)
  return words.length >= 2 && words.every((w) => inQuery.has(w))
}

export function matchesEmail(email: string | null | undefined, query: NameQuery): boolean {
  if (!email) return false
  if (query.email) return email.trim().toLowerCase() === query.email
  const at = email.lastIndexOf("@")
  const local = at === -1 ? email : email.slice(0, at)
  if (matchesName(local, query)) return true
  const joined = [query.words.join(""), [...query.words].reverse().join("")]
  if (joined[0].length < MIN_PREFIX) return false
  const labels = at === -1 ? [] : email.slice(at + 1).split(".").slice(0, -1).map(foldName)
  return (
    joined.includes(foldName(local)) ||
    labels.some((label) => !MAIL_PROVIDERS.has(label) && joined.includes(label.replace(/-/g, "")))
  )
}

/** Case forms of one folded word: nominative first, then genitive, dative, accusative, instrumental. */
function caseForms(word: string): string[][] {
  const stem = word.slice(0, -1)
  const last = word.slice(-1)
  const masculine = (stems: string[]) => [
    [word],
    stems.map((s) => s + "a"),
    stems.map((s) => s + "u"),
    stems.map((s) => s + "a"),
    stems.flatMap((s) => [s + "om", s + "em"]),
  ]
  if (word.length < 3 || /\d/.test(word) || last === "u") return [[word], [word], [word], [word], [word]]
  if (last === "a") return [[word], [stem + "e"], [stem + "i"], [stem + "u", stem + "o"], [stem + "om", stem + "o"]]
  if (last === "i") {
    const genitive = [stem + "og", stem + "oga", stem + "eg", stem + "ega"]
    return [[word], genitive, [stem + "om", stem + "ome", stem + "em", stem + "emu"], genitive, [stem + "im"]]
  }
  if (word.endsWith("ao")) return masculine([word.slice(0, -2) + "l"])
  if (last === "o" || last === "e") return masculine([stem])
  const stems = [word]
  // Petar → Petra, Zupanec → Zupanca
  if (word.length >= 4 && /[^aeiou][ae][^aeiou]$/.test(word)) stems.push(word.slice(0, -2) + last)
  // Slovenian: Igor → Igorja
  if (last === "r") stems.push(word + "j")
  return masculine(stems)
}

/** For free text: case facts, a contract title. Returns the first match. */
export function findInProse(text: string | null | undefined, query: NameQuery): ProseMatch | null {
  if (!text || query.words.length === 0) return null
  const tokens = tokenize(text)
  const forms = query.words.map(caseForms)

  if (query.words.length === 1) {
    const [q] = query.words
    const own = new Set(forms[0].flat())
    // Declined and longer forms only with a capital: "Rada" is a name, "radu" is mostly not.
    const hit = tokens.find(
      (t) =>
        t.folded === q ||
        (t.capital && (own.has(t.folded) || (q.length >= MIN_PREFIX_IN_PROSE && t.folded.startsWith(q))))
    )
    return hit ? { start: hit.start, end: hit.end } : null
  }

  // A woman's surname keeps its form (Ane Marković), a man's does not (Nikole Markovića).
  const surnameMayStand = query.words.some((w) => w.endsWith("a"))
  for (let grammaticalCase = 0; grammaticalCase < 5; grammaticalCase++) {
    const accepted = forms.map((f, i) => {
      const set = new Set(f[grammaticalCase])
      if (surnameMayStand && !query.words[i].endsWith("a")) set.add(query.words[i])
      return set
    })
    for (let first = 0; first < tokens.length; first++) {
      if (!accepted.some((set) => set.has(tokens[first].folded))) continue
      // One word may stand between: a middle name, an initial, a father's name in brackets.
      const window = tokens.slice(first, first + query.words.length + 1)
      const at = accepted.map((set) => window.findIndex((t) => set.has(t.folded)))
      if (at.includes(-1) || new Set(at).size !== at.length) continue
      return { start: tokens[first].start, end: window[Math.max(...at)].end }
    }
  }
  return null
}
