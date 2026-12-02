/**
 * READ-ONLY. Latency the limitation guard adds to case_prediction.
 * Client side: per-call wall time recorded by the browser harness (dev server, so relative).
 * Server side (v4 runs): the anchor fetch and each model call, from rag.limitationGuard.timing.
 */
import fs from "fs"
import path from "path"

const OUT = path.join(process.cwd(), "scripts", "out")
const RUNS: Array<[string, string]> = [
  ["before guard", "prediction-audit-results-2026-12-02.json"],
  ["v3 run 1", "prediction-audit-results-anchored-v3-2026-12-02.json"],
  ["v3 run 2", "prediction-audit-results-v3-run2-2026-12-02.json"],
  ["v3 run 3", "prediction-audit-results-v3-run3-2026-12-02.json"],
  ["v4 run 1", "prediction-audit-results-v4-run1-2026-12-02.json"],
  ["v4 run 2", "prediction-audit-results-v4-run2-2026-12-02.json"],
  ["v5 claim 1", "prediction-audit-results-v5-claim-run1-2026-12-02.json"],
  ["v5 claim 2", "prediction-audit-results-v5-claim-run2-2026-12-02.json"],
  ["v5 no claim", "prediction-audit-results-v5-noclaim-2026-12-02.json"],
  ["v6 no claim", "prediction-audit-results-v6-noclaim-2026-12-02.json"],
]
const q = (a: number[], p: number) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))]! : NaN)
const sorted = (a: number[]) => [...a].sort((x, y) => x - y)
const s = (n: number) => (Number.isFinite(n) ? (n / 1000).toFixed(1) + "s" : "-")

console.log("run          | n  | p50   | p90   | max   | retried | single-call p50 | retried p50")
const v4Server: { anchor: number[]; first: number[]; second: number[] } = { anchor: [], first: [], second: [] }
for (const [label, file] of RUNS) {
  const f = path.join(OUT, file)
  if (!fs.existsSync(f)) continue
  const results = JSON.parse(fs.readFileSync(f, "utf8")).results as any[]
  const ms = sorted(results.map((r) => r.ms).filter(Boolean))
  const att = (r: any) => r.rag?.limitationGuard?.attempts?.length ?? 1
  const single = sorted(results.filter((r) => att(r) === 1).map((r) => r.ms))
  const retried = sorted(results.filter((r) => att(r) === 2).map((r) => r.ms))
  console.log(`${label.padEnd(12)} | ${String(ms.length).padStart(2)} | ${s(q(ms, 0.5)).padStart(5)} | ${s(q(ms, 0.9)).padStart(5)} | ${s(ms.at(-1)!).padStart(5)} | ${String(retried.length).padStart(7)} | ${s(q(single, 0.5)).padStart(15)} | ${s(q(retried, 0.5)).padStart(11)}`)
  if (/^v[456]/.test(label)) {
    for (const r of results) {
      const t = r.rag?.limitationGuard?.timing
      if (!t) continue
      if (typeof t.anchorMs === "number") v4Server.anchor.push(t.anchorMs)
      if (t.attemptMs?.[0] != null) v4Server.first.push(t.attemptMs[0])
      if (t.attemptMs?.[1] != null) v4Server.second.push(t.attemptMs[1])
    }
  }
}
const a = sorted(v4Server.anchor), f1 = sorted(v4Server.first), f2 = sorted(v4Server.second)
console.log(`\nv4 + v5 server side (${a.length} answers): anchor fetch p50 ${a.length ? q(a, 0.5) + "ms" : "-"} p90 ${a.length ? q(a, 0.9) + "ms" : "-"} | first model call p50 ${s(q(f1, 0.5))} p90 ${s(q(f1, 0.9))} | retry call p50 ${s(q(f2, 0.5))} p90 ${s(q(f2, 0.9))} (n=${f2.length})`)
