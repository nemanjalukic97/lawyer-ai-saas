/** ONE model call: the report step on the stored FBiH draft (2026-12-09), raw quotes printed. */
import path from "path"
import dotenv from "dotenv"
const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { callAI } = require("../../lib/openai")
  const ck = require("../../lib/employmentChecklist")
  const { foldForQuote } = require("../../lib/claimKindDerivation")
  const doc = {
    documentNumber: null, place: "Sarajevo", date: "09.12.2026. godine", legalBasis: null, title: "UGOVOR O RADU",
    parties: [{ role: "Poslodavac", name: "Alfa d.o.o.", address: "Glavna ulica 1, Sarajevo" }, { role: "Radnik", name: "Marko Marković", address: "Glavna ulica 2, Sarajevo" }],
    recital: "Ovaj ugovor o radu zaključen je između poslodavca i radnika.",
    articles: [
      [1, "Naziv i sjedište poslodavca", "Poslodavac je Alfa d.o.o., sa sjedištem na adresi Glavna ulica 1, Sarajevo."],
      [2, "Ime i prezime, prebivalište radnika", "Radnik je Marko Marković, sa prebivalištem na adresi Glavna ulica 2, Sarajevo."],
      [3, "Trajanje ugovora o radu", "Ugovor o radu se zaključuje na neodređeno vrijeme."],
      [4, "Dan otpočinjanja rada", "Radnik će otpočeti s radom dana {{date:startDate}}."],
      [5, "Mjesto rada", "Mjesto rada je Glavna ulica 1, Sarajevo."],
      [8, "Plaća, dodaci na plaću i periodi isplate", "Bruto plata radnika iznosi {{amount:grossSalary}}, a dodaci na plaću i periodi isplate uređeni su članom {{blank}} Pravilnika o radu poslodavca."],
    ].map(([n, r, b], i) => ({ number: i + 1, rubrika: r, body: b })),
    signatories: [], closing: null,
  }
  const c = ck.EMPLOYMENT_CHECKLISTS.bih_fbih
  const text = ck.draftText(doc)
  const reply = await callAI({ systemPrompt: ck.CHECKLIST_REPORT_SYSTEM_PROMPT, userPrompt: ck.buildChecklistReportUserPrompt(c, text), maxTokens: 4000, jsonMode: true })
  const rep = JSON.parse(reply.content)
  const folded = foldForQuote(text)
  for (const e of rep.items.filter((x: { id: string }) => ["fb24.d", "fb24.h", "fb24.a"].includes(x.id))) {
    console.log(e.id, e.status, JSON.stringify(e.quote), "→ in draft:", ck.quoteInText(e.quote, folded), "| folded:", JSON.stringify(foldForQuote(e.quote)))
  }
  console.log("folded draft line:", JSON.stringify(folded.slice(folded.indexOf("radnik će"), folded.indexOf("radnik će") + 70)))
}
main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1) })
