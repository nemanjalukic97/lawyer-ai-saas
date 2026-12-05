/**
 * READ-ONLY. What the RS limitation anchor hands the model, against Serbia (stable), and
 * whether the other RS obligations-act copy (legalist.ba) reaches the prompt through retrieval.
 * Retrieval is the real prediction retrieval (retrievePredictionLegalContext, category civil/commercial,
 * k 8), run REPEATS times per case because its distillation step varies. No database writes.
 * Output: scripts/out/rs-anchor-inspect-2026-12-02.json (refuses to overwrite).
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"
const REPEATS = Number(process.env.REPEATS ?? 3)

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { fetchLimitationAnchor } = require("../../lib/limitationAnchor")
  const { buildLimitationFacts, formatLimitationFactsBlock, limitationPeriods } = require("../../lib/predictionLimitation")
  const { retrievePredictionLegalContext } = require("../../lib/predictionRag")
  const rag = require("../../lib/legalRag")
  /* eslint-enable @typescript-eslint/no-require-imports */
  const out: any = { anchors: {}, retrieval: [] }

  for (const j of ["bih_rs", "serbia"]) {
    const anchor = await fetchLimitationAnchor(j)
    const periods = limitationPeriods(anchor.chunks)
    out.anchors[j] = {
      law: anchor.law,
      articles: anchor.chunks.map((c: any) => ({
        article: c.article_num,
        paragraph: c.paragraph_num,
        chars: (c.text_local ?? "").length,
        head: (c.text_local ?? "").replace(/\s+/g, " ").slice(0, 200),
        periods: periods.filter((p: any) => p.article === c.article_num).map((p: any) => `${p.value}${p.unit[0]}`),
      })),
    }
    console.log(`\n## ${j} anchor: ${anchor.law.slice(0, 60)} — ${anchor.chunks.length} rows`)
    for (const a of out.anchors[j].articles) console.log(`  čl.${a.article}${a.paragraph ? "§" + a.paragraph : ""} [${a.periods.join("/") || "-"}] ${a.head.slice(0, 150)}`)
  }

  const cases = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts", "out", "prediction-audit-cases-2026-12-02.json"), "utf8"))
  const rsFacts = (id: string) => cases.find((c: any) => c.id === id)
  const anchorRs = await fetchLimitationAnchor("bih_rs")
  const block = formatLimitationFactsBlock(buildLimitationFacts(`Key Facts: ${rsFacts("RS-G").facts}`, anchorRs, new Date()))
  out.rsFactsBlock = block
  console.log("\n## RS-G facts block as the model receives it (periods part):")
  console.log(block.split("\n").filter((l: string) => /^- čl\.|^    "/.test(l)).join("\n"))

  for (const id of ["RS-G", "RS-C", "RS-D"]) {
    const c = rsFacts(id)
    const prompt = `Predict the outcome for this ${c.caseType} case in Bosnia and Herzegovina - Republika Srpska:\n\nKey Facts: ${c.facts}\nEvidence Quality: medium\nAmount in Dispute: Not specified\nAdditional Context: ${c.context}`
    for (let i = 0; i < REPEATS; i++) {
      const res = await retrievePredictionLegalContext(prompt, "bih_rs", { category: c.caseType, categoryMode: "hint", k: 8 })
      const zoo = res.chunks.filter((ch: any) => /obligacion/i.test(ch.law_name_local))
      const legalist = zoo.filter((ch: any) => /neslužbeni/.test(ch.law_name_local))
      const body: string = rag.formatLegalChunksBody(res.chunks)
      const row = {
        id, rep: i + 1,
        zooParagraf: zoo.filter((ch: any) => !/neslužbeni/.test(ch.law_name_local)).map((ch: any) => ch.article_num),
        zooLegalist: legalist.map((ch: any) => ch.article_num),
        legalist371: legalist.some((ch: any) => ch.article_num === "371"),
        promptHasPetGodina: /zastar\S*\s+za\s+pet\s+godina/i.test(body),
        promptHasNapomenaRS: /Napomena \(RS\)/.test(body),
        promptHasNapomenaFBiH: /Napomena \(FBiH/.test(body),
      }
      out.retrieval.push(row)
      console.log(`${id} #${row.rep}: paragraf ZOO ${row.zooParagraf.join(",") || "-"} | legalist ZOO ${row.zooLegalist.join(",") || "-"} | legalist 371: ${row.legalist371} | "zastar… za pet godina" in prompt: ${row.promptHasPetGodina} | Napomena (RS): ${row.promptHasNapomenaRS} | Napomena (FBiH): ${row.promptHasNapomenaFBiH}`)
    }
  }
  const file = path.join(process.cwd(), "scripts", "out", "rs-anchor-inspect-2026-12-02.json")
  if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
  fs.writeFileSync(file, JSON.stringify(out, null, 1))
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
