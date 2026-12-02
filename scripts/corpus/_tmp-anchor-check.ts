/**
 * READ-ONLY. Verifies lib/limitationAnchor.ts against the live database: every anchor
 * resolves, and its general article states the expected period. Exits 1 on a mismatch.
 */
import path from "path"
import dotenv from "dotenv"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })

const EXPECT: Record<string, [string, number]> = {
  serbia: ["371", 10],
  croatia: ["225", 5],
  montenegro: ["380", 10],
  slovenia: ["346", 5],
  bih_rs: ["371", 10],
  bih_fbih: ["371", 5],
}

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { fetchLimitationAnchor, LIMITATION_ANCHORS } = require("../../lib/limitationAnchor")
  const { limitationPeriods } = require("../../lib/predictionLimitation")
  /* eslint-enable @typescript-eslint/no-require-imports */
  let bad = 0
  for (const j of Object.keys(LIMITATION_ANCHORS)) {
    const anchor = await fetchLimitationAnchor(j)
    if (!anchor) {
      console.log(`${j.padEnd(10)} no anchor${LIMITATION_ANCHORS[j] ? "  <-- EXPECTED ROWS" : " (by design)"}`)
      if (LIMITATION_ANCHORS[j]) bad++
      continue
    }
    const periods = limitationPeriods(anchor.chunks)
    const byArt = new Map<string, string[]>()
    for (const p of periods) byArt.set(p.article, [...(byArt.get(p.article) ?? []), `${p.value}${p.unit[0]}`])
    const [art, years] = EXPECT[j]!
    const ok = periods.some((p: any) => p.article === art && p.unit === "year" && p.value === years)
    if (!ok) bad++
    console.log(`${j.padEnd(10)} rows ${String(anchor.chunks.length).padStart(2)} | general čl.${art} ${years}y ${ok ? "OK" : "MISMATCH"} | ${[...byArt].map(([a, v]) => `${a}:${v.join("/")}`).join("  ")}`)
    for (const p of periods.filter((p: any) => p.article === art)) console.log(`           heading "${p.heading}"`)
  }
  process.exit(bad ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
