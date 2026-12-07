/**
 * READ-ONLY. Phrasing scan (2026-12-07): every stored prediction answer (scripts/out of this worktree
 * and of the main checkout) split into sentences; prints the sentences that carry a barred participle
 * or an expiry verb but that neither isUnhedgedBarred nor isUnhedgedNotBarred reads, without an
 * obvious condition or risk. Usage: tsx _tmp-phrasing-scan.ts <dir>...
 */
import fs from "fs"
import path from "path"
import { isUnhedgedBarred, isUnhedgedNotBarred } from "../../lib/predictionLimitation"
const CUE = /(zastar(?:e|je|i)o|zastar(?:el|jel|al)[oaie]|застар(?:е|је|и)о|застар(?:ел|јел)[оа]|zastaral\p{L}*|zastarjel\p{L}*|(?<!\p{L})jeste\s+istek|istekao|istekla|isteklo|potekel|potekl\p{L}*|iztekel|time-barred)/iu
const SKIP = /(?<!\p{L})(ako|ukoliko|če|if|rizik|tveganj|ризик|ако|mogu[ćc]|može|možnost|mogl|moglo|mogao)(?!\p{L})|ali|vendar|međutim/iu
const seen = new Map<string, number>()
for (const dir of process.argv.slice(2)) {
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    let j: any
    try { j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) } catch { continue }
    const rs = Array.isArray(j?.results) ? j.results : []
    for (const r of rs) {
      if (typeof r?.content !== "string") continue
      const vis = r.content.split("---META---")[0]
      for (const s of vis.split(/(?<=[.!?])\s+|\n+/)) {
        if (!CUE.test(s) || SKIP.test(s) || s.length > 400) continue
        if (isUnhedgedBarred(s) || isUnhedgedNotBarred(s)) continue
        const k = s.trim()
        seen.set(k, (seen.get(k) ?? 0) + 1)
      }
    }
  }
}
for (const [s, n] of [...seen.entries()].sort((a, b) => b[1] - a[1])) console.log(`${n}\t${s.slice(0, 260)}`)
console.log(`\n${seen.size} distinct unread sentences`)
