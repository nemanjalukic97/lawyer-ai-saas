/**
 * Acceptance (a), lettered articles. Two Croatian case-prediction requests whose facts turn on a
 * lettered article of the civil procedure act (ZPP 331.b default judgment; ZPP 186.a prior request
 * to the State Attorney before suing the Republic).
 *
 *   probe   READ-ONLY, no model call: runs the retrieval the route runs for case_prediction
 *           (retrievePredictionLegalContext, category hint, k 8) and prints the sources and headers.
 *   bodies  writes public/_audit/lettered-bodies.json (temporary, served by the dev server; deleted
 *           after the run). Same lib builders and body keys as the predictions page.
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"

const CASES = [
  {
    id: "zpp-331b",
    facts:
      "Tužitelj je 3.2.2026. podnio Općinskom sudu u Zagrebu tužbu protiv tuženika radi isplate 8.000 eura po ugovoru o zajmu. Sud je tuženiku uredno dostavio tužbu s pozivom da u roku od 30 dana podnese odgovor na tužbu i upozorenjem na posljedice propuštanja. Tuženik u tom roku nije podnio odgovor na tužbu niti se na drugi način očitovao. Tužitelj predlaže da sud donese presudu zbog ogluhe.",
    context: "Pitanje je jesu li ispunjene pretpostavke za donošenje presude zbog ogluhe.",
  },
  {
    id: "zpp-186a",
    facts:
      "Tužitelj je 10.9.2026. podnio tužbu protiv Republike Hrvatske radi naknade štete od 20.000 eura zbog oštećenja vozila na državnoj cesti. Prije podnošenja tužbe tužitelj se nije obratio nadležnom državnom odvjetništvu sa zahtjevom za mirno rješenje spora. Državno odvjetništvo u odgovoru na tužbu predlaže da se tužba odbaci.",
    context: "Pitanje je hoće li sud tužbu odbaciti zbog propuštanja zahtjeva za mirno rješenje spora.",
  },
]

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { buildPredictionSystemPrompt, buildPredictionUserPrompt, sectionConfigForLanguage } = require("../../lib/predictionPrompts")
  const bodies = CASES.map((c) => ({
    id: c.id,
    body: {
      systemPrompt: buildPredictionSystemPrompt("croatia", "Croatian", sectionConfigForLanguage("hr")),
      userPrompt: buildPredictionUserPrompt("civil", "croatia", c.facts, "medium", "", c.context),
      featureType: "case_prediction",
      jurisdiction: "croatia",
      category: "civil",
      outputLanguage: "Croatian",
    },
  }))
  const mode = process.argv[2]
  if (mode === "probe") {
    const { retrievePredictionLegalContext } = require("../../lib/predictionRag")
    const rag = require("../../lib/legalRag")
    for (const b of bodies) {
      const res = await retrievePredictionLegalContext(b.body.userPrompt, "croatia", { category: "civil", categoryMode: "hint", k: 8 })
      const headers = (rag.formatLegalChunksBody(res.chunks) as string).split("\n").filter((l) => l.startsWith("RANK "))
      console.log(b.id, "sources:", res.chunks.length)
      for (const h of headers) console.log("   ", h.slice(0, 120))
    }
    return
  }
  if (mode === "bodies") {
    const file = path.join(process.cwd(), "public", "_audit", "lettered-bodies.json")
    if (fs.existsSync(file)) throw new Error("exists: " + file)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(bodies))
    console.log("wrote", path.relative(process.cwd(), file))
    return
  }
  throw new Error("usage: probe | bodies")
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
