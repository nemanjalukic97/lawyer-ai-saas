// READ-ONLY. Builds the lawyer review list from the measurement files:
//   dup-law-substance-2026-12-02-v4.json  (pairs, texts, names, URLs)
//   dup-law-winner-2026-12-02.json        (which copy page 1 shows, per query)
//   dup-law-excerpts-2026-12-02.json      (the excerpt the result card shows)
//   dup-law-wording-2026-12-02.json       (wording screen, cross-entity notes)
// Verdicts below come from reading every machine-flagged pair (14 of 5,830).
// Writes scripts/out/dup-law-lawyer-list-2026-12-02.html and .csv (refuses to overwrite).
const fs = require("fs")
const path = require("path")
const OUT = path.join(__dirname, "..", "out")
const sub = require(path.join(OUT, "dup-law-substance-2026-12-02-v4.json"))
const win = require(path.join(OUT, "dup-law-winner-2026-12-02.json"))
const exc = require(path.join(OUT, "dup-law-excerpts-2026-12-02.json"))
const wording = require(path.join(OUT, "dup-law-wording-2026-12-02.json"))

/** The disagreements, most harmful first. `a`/`b` pick the relevant sentence from each copy. */
const ITEMS = [
  {
    key: ["bih_rs", "zakon o obligacionim odnosima", "371"], severity: "Critical",
    what: "General limitation period for claims. The legalist.ba copy's body says five years; its own RS note says the period was extended to ten. The paragraf.ba copy says ten.",
    why: "Decides whether a claim is time-barred. For an ijekavian query the five-year copy ranks first, and its result card cuts off before the note.",
    a: /Potraživanja zastarijevaju[^.]*\.[\s\S]*?produžen je sa pet na deset godina\./, b: /Potraživanja zastarevaju[^.]*\./,
  },
  {
    key: ["bih_fbih", "zakon o obligacionim odnosima", "371"], severity: "High",
    what: "Both bodies say five years, which matches FBiH law. The legalist.ba FBiH copy also carries the RS note saying the period was extended to ten.",
    why: "An FBiH reader of the legalist.ba copy sees a ten-year figure that applies only in RS. The note is labelled (RS), but the card cuts off at \"Napomena (RS): Na osnov…\".",
    a: /Potraživanja zastarijevaju[^.]*\.[\s\S]*?produžen je sa pet na deset godina\./, b: /Potraživanja\s+zastarijevaju[^.]*\./,
  },
  {
    key: ["bih_fbih", "zakon o obligacionim odnosima", "233"], severity: "High",
    what: "Public promise of a reward. Only the legalist.ba copy has the default deadline: \"a ako rok nije određen, istekom jedne godine od oglasa\". The paragraf.ba copy ends the sentence without it.",
    why: "Without the clause, a promise with no stated deadline has no end date on our page. Which copy matches the gazette text needs a lawyer.",
    a: /Obaveza obećavaoca[\s\S]*?od oglasa\./, b: /Obaveza obećavaoca[\s\S]*?uslove\./,
  },
  {
    key: ["bih_rs", "zakon o obligacionim odnosima", "724"], severity: "Medium",
    what: "Innkeeper's liability for guests' belongings. legalist.ba: \"najviše do deset hiljada dinara\" (SFRJ text, with FBiH and RS notes). paragraf.ba RS: \"najviše do iznosa utvrđenog posebnim propisom\".",
    why: "The ceiling a lawyer would quote differs: an obsolete dinar amount against a reference to a special regulation.",
    a: /\(1\) Ugostiteljska preduzeća[^.]*\./, b: /\(1\) Ugostitelj se smatra[^(]*/,
  },
  {
    key: ["bih_fbih", "zakon o pravobranilaštvu bosne i hercegovine", "13"], severity: "Medium",
    what: "Stav 15, the Pravobranilaštvo's mandatory opinion before property contracts. paragraf.ba: required unless the value is under 10,000.00 KM. legalist.ba: required unless the value is under an amount the pravobranilac sets in writing.",
    why: "The threshold at which an institution must ask for an opinion. The paragraf.ba name cites no gazette, so which text is current cannot be told from our data.",
    a: /15\. Institucije[\s\S]*?pravobranilac\./, b: /15\. Institucije[\s\S]*?KM\./,
  },
  {
    key: ["bih_rs", "zakon o obligacionim odnosima", "438"], severity: "Medium",
    what: "Notifying the debtor of an assignment. legalist.ba has the standard ZOO text (no deadline). paragraf.ba RS has a different provision about guarantees, with a 30-day notice period after a valuation.",
    why: "The paragraf.ba RS text may be an amendment or a misfiled provision. A lawyer should confirm which text is in force in RS before either copy is trusted.",
    a: /\(1\) Za prenos[\s\S]*?prijemniku\./, b: /Za prenos potraživanja[\s\S]*?prijemniku\./,
  },
]

/** Machine flags that reading showed are not disagreements in the law. */
const NOT_CONFLICTS = [
  ["bih_fbih", "krivični zakon", "359a", "Cutter weld: the legalist.ba row also holds čl. 359b (\"Prisila prema zdravstvenom radniku\", up to three years). 359a itself is the same in both. paragraf.ba has no 359b, which is a separate question about how current that copy is."],
  ["bih_fbih", "zakon o doprinosima", "10", "Cutter weld: the legalist.ba row also holds čl. 10.a and 10.b (special rates 4%, 6%, 19.5%, 14.5%, 2%). The čl. 10 rates match."],
  ["bih_fbih", "zakon o faktoringu", "6", "Cutter weld (čl. 7 and 8 inside the legalist.ba row), plus the Croatian-language copy."],
  ["bih_fbih", "zakon o faktoringu", "17", "Cutter weld (čl. 18–20 inside the legalist.ba row), plus the Croatian-language copy."],
  ["bih_fbih", "zakon o faktoringu", "26", "Cutter weld: the 750,000 KM minimum capital is from čl. 27, welded into the legalist.ba row."],
  ["bih_fbih", "zakon o porezu na dohodak", "12", "Weld: the paragraf.ba row ends with čl. 12 of the 65/2013 amending act (\"najkasnije šest mjeseci\")."],
  ["bih_fbih", "zakon o obligacionim odnosima", "277", "The legalist.ba note quotes the pre-1989 wording (\"preko godinu dana\"). The current text is the same in both."],
  ["bih_rs", "zakon o obligacionim odnosima", "277", "Same as FBiH čl. 277: a historical note, with the current text the same in both."],
]

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const find = ([j, l, a]) => {
  const p = sub.pairs.find((x) => x.jurisdiction === j && x.law === l && x.article === a)
  if (!p) throw new Error("missing " + [j, l, a].join("|"))
  return p
}
const pick = (t, re) => (t.match(re)?.[0] ?? t.slice(0, 400)).replace(/\s+/g, " ").trim()
const gazette = (name) => (name.match(/\(.*\)\s*$/)?.[0] ?? "").trim() || "none in the stored name"
const jurLabel = { bih_fbih: "FBiH", bih_rs: "RS" }

for (const it of ITEMS) {
  const p = find(it.key)
  it.p = p
  it.sentA = pick(p.textA, it.a)
  it.sentB = pick(p.textB, it.b)
  it.runs = win.filter((w) => w.pair === it.key.join("|"))
  for (const r of it.runs) r.excerpt = exc.find((e) => e.pair === r.pair && e.query === r.query)
}

const totals = { bih_fbih: 0, bih_rs: 0 }
const flagged = { bih_fbih: 0, bih_rs: 0 }
for (const p of sub.pairs) {
  totals[p.jurisdiction]++
  if (p.status === "conflict" || p.status === "one_sided") flagged[p.jurisdiction]++
}
const withNumbers = sub.pairs.filter((p) => p.status !== "no_numbers").length
const langVariant = { faktoring: sub.pairs.filter((p) => p.law.includes("faktoring")).length }
const lowWording = Object.values(wording.lowByLaw).reduce((a, b) => a + b, 0)

const rankCell = (x) => (x ? `#${x.rank} <span class="muted">${x.sim.toFixed(3)}</span>` : `<span class="muted">not in top 22</span>`)
const shownLabel = (s) => ({ "both, A first": "Both · legalist.ba first", "both, B first": "Both · paragraf.ba first", "A only": "legalist.ba only", "B only": "paragraf.ba only", neither: "Neither on page 1" })[s] ?? s

const itemHtml = (it, i) => {
  const p = it.p
  return `
<article class="item" id="item-${i + 1}">
  <header class="item-head">
    <span class="sev sev-${it.severity.toLowerCase()}">${it.severity}</span>
    <h3>${jurLabel[p.jurisdiction]} · ${esc(p.law.replace(/^./, (c) => c.toUpperCase()))} · čl. ${esc(p.article)}</h3>
  </header>
  <p class="what">${esc(it.what)}</p>
  <p class="why"><strong>Why it matters.</strong> ${esc(it.why)}</p>
  <div class="pair">
    <section class="copy">
      <div class="copy-label">legalist.ba copy</div>
      <blockquote>${esc(it.sentA)}</blockquote>
      <dl>
        <dt>Stored name</dt><dd>${esc(p.nameA.replace(/\s*\(.*\)\s*$/, ""))}</dd>
        <dt>Gazette list in name</dt><dd>${esc(gazette(p.nameA))}</dd>
        <dt>Source</dt><dd><a href="${esc(p.urlA)}" target="_blank" rel="noopener">${esc(p.urlA)}</a></dd>
      </dl>
    </section>
    <section class="copy">
      <div class="copy-label">paragraf.ba copy</div>
      <blockquote>${esc(it.sentB)}</blockquote>
      <dl>
        <dt>Stored name</dt><dd>${esc(p.nameB.replace(/\s*\(.*\)\s*$/, ""))}</dd>
        <dt>Gazette list in name</dt><dd>${esc(gazette(p.nameB))}</dd>
        <dt>Source</dt><dd><a href="${esc(p.urlB)}" target="_blank" rel="noopener">${esc(p.urlB)}</a></dd>
      </dl>
    </section>
  </div>
  <div class="runs-wrap">
    <table class="runs">
      <caption>What research page 1 shows today (${jurLabel[p.jurisdiction]}, top 10 of the primary tier)</caption>
      <thead><tr><th>Query</th><th>Shown</th><th>legalist.ba</th><th>paragraf.ba</th></tr></thead>
      <tbody>${it.runs.map((r) => `<tr><td lang="sh">${esc(r.query)}</td><td>${shownLabel(r.shown)}</td><td class="num">${rankCell(r.A)}</td><td class="num">${rankCell(r.B)}</td></tr>`).join("")}</tbody>
    </table>
  </div>
</article>`
}

const html = `<title>Which Copy Lies</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Serif:ital,wght@0,400;0,600;1,400&family=IBM+Plex+Mono:wght@400&display=swap">
<style>
/* Layout: one reading column; each disagreement is a case file, the two copies side by side, then the page-1 evidence. */
:root {
  --bg: #f6f7f5; --paper: #ffffff; --ink: #1c2321; --muted: #5d6965; --rule: #d6dcd9;
  --accent: #23574a; --crit: #a3271d; --high: #9a5a00; --med: #47607a; --quote: #eef2f0;
  --serif: "IBM Plex Serif", Georgia, "Times New Roman", serif;
  --sans: "IBM Plex Sans", "Segoe UI", system-ui, sans-serif;
  --mono: "IBM Plex Mono", ui-monospace, Consolas, monospace;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --bg: #121716; --paper: #1a201f; --ink: #e3e9e6; --muted: #9aa8a3; --rule: #2e3835;
  --accent: #7cc4ae; --crit: #ff8a7d; --high: #f0b45c; --med: #9fb8d4; --quote: #222a28; color-scheme: dark } }
:root[data-theme="dark"] {
  --bg: #121716; --paper: #1a201f; --ink: #e3e9e6; --muted: #9aa8a3; --rule: #2e3835;
  --accent: #7cc4ae; --crit: #ff8a7d; --high: #f0b45c; --med: #9fb8d4; --quote: #222a28; color-scheme: dark }
body { background: var(--bg); color: var(--ink); font: 15px/1.55 var(--sans); }
.wrap { max-width: 1040px; margin: 0 auto; padding-block: 40px 64px;
  padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px));
  display: grid; gap: 32px; }
h1, h2, h3 { font-family: var(--serif); font-weight: 600; text-wrap: balance; margin: 0; }
h1 { font-size: 2rem; line-height: 1.2; }
h2 { font-size: 1.35rem; padding-bottom: 6px; border-bottom: 1px solid var(--rule); }
h3 { font-size: 1.1rem; }
p { margin: 0; max-width: 72ch; }
.lede { display: grid; gap: 12px; }
.muted { color: var(--muted); }
.kicker { font: 500 .75rem/1 var(--sans); letter-spacing: .08em; text-transform: uppercase; color: var(--accent); }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
.fact { background: var(--paper); border: 1px solid var(--rule); border-radius: 6px; padding: 14px 16px; display: grid; gap: 4px; min-width: 0; }
.fact b { font: 600 1.5rem/1.1 var(--serif); font-variant-numeric: tabular-nums; }
.fact span { color: var(--muted); font-size: .88rem; }
section.block { display: grid; gap: 16px; }
.item { background: var(--paper); border: 1px solid var(--rule); border-radius: 6px; padding: 20px; display: grid; gap: 14px; min-width: 0; }
.item-head { display: flex; flex-wrap: wrap; gap: 10px; align-items: baseline; }
.sev { font: 600 .72rem/1 var(--sans); letter-spacing: .08em; text-transform: uppercase; padding: 5px 8px; border-radius: 3px; border: 1px solid currentColor; }
.sev-critical { color: var(--crit); } .sev-high { color: var(--high); } .sev-medium { color: var(--med); }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
@media (max-width: 720px) { .pair { grid-template-columns: 1fr; } }
.copy { display: grid; gap: 10px; align-content: start; min-width: 0; }
.copy-label { font: 600 .78rem/1 var(--sans); letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
blockquote { margin: 0; padding: 12px 14px; background: var(--quote); border-radius: 4px; font: 400 .98rem/1.55 var(--serif); }
dl { margin: 0; display: grid; grid-template-columns: max-content 1fr; gap: 4px 12px; font-size: .84rem; }
dt { color: var(--muted); } dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
a { color: var(--accent); }
a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.runs-wrap { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: .88rem; }
caption { text-align: left; font-weight: 600; padding-bottom: 6px; }
th, td { text-align: left; padding: 6px 10px 6px 0; border-bottom: 1px solid var(--rule); vertical-align: top; }
th { font-weight: 500; color: var(--muted); font-size: .8rem; }
td.num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.card-quote { font-family: var(--mono); font-size: .82rem; background: var(--quote); padding: 10px 12px; border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; }
ul.plain { margin: 0; padding-left: 1.1rem; display: grid; gap: 8px; max-width: 80ch; }
footer { color: var(--muted); font-size: .84rem; display: grid; gap: 6px; }
code { font-family: var(--mono); font-size: .85em; }
</style>
<div class="wrap">
  <header class="lede">
    <div class="kicker">Duplicate BiH statutes · read-only measurement · 2 December 2026</div>
    <h1>Which copy lies</h1>
    <p>The corpus holds 28 Bosnian laws twice: once from legalist.ba (a "neslužbeni prečišćeni tekst") and once from paragraf.ba. Neither publisher is the official gazette. This page lists every article where the two copies give a different number with a unit (a period, deadline, amount, percentage, age or majority), ordered by the harm of reading the wrong one. For each, it shows which copy a lawyer sees on research page 1 today.</p>
  </header>

  <div class="facts">
    <div class="fact"><b>${(totals.bih_fbih + totals.bih_rs).toLocaleString("en")}</b><span>article pairs compared (FBiH ${totals.bih_fbih.toLocaleString("en")}, RS ${totals.bih_rs.toLocaleString("en")})</span></div>
    <div class="fact"><b>${withNumbers.toLocaleString("en")}</b><span>pairs where either copy has a number with a unit</span></div>
    <div class="fact"><b>${flagged.bih_fbih + flagged.bih_rs}</b><span>pairs the machine flagged; all read by hand</span></div>
    <div class="fact"><b>${ITEMS.length}</b><span>real disagreements a lawyer needs to settle (below)</span></div>
  </div>

  <section class="block">
    <h2>Disagreements, most harmful first</h2>
    ${ITEMS.map(itemHtml).join("")}
  </section>

  <section class="block">
    <h2>What the result card says for RS čl. 371</h2>
    <p>Query <code>opšti rok zastarjelosti</code>, jurisdiction RS. Result #1 is the legalist.ba copy, and the card shows this excerpt. The note that extends the period to ten years is cut off.</p>
    <div class="card-quote">${esc(ITEMS[0].runs.find((r) => r.query === "opšti rok zastarjelosti").excerpt.excerptA)}</div>
    <p>Result #2 is the paragraf.ba copy:</p>
    <div class="card-quote">${esc(ITEMS[0].runs.find((r) => r.query === "opšti rok zastarjelosti").excerpt.excerptB)}</div>
    <p>Which copy comes first depends on the query's dialect. Ijekavian (<code>zastarjelosti</code>) puts five years first. Ekavian (<code>zastarelosti</code>) puts ten years first. For <code>koliko traje opšti rok zastarjelosti potraživanja</code> the margin is 0.734 against 0.732, so a small change in scoring decides it. For <code>zastarjelost potraživanja</code>, čl. 371 is not on page 1 at all.</p>
  </section>

  <section class="block">
    <h2>Flagged, then cleared by reading</h2>
    <p>These carried a number in one copy only, but the law itself does not differ. They are listed so nobody re-flags them.</p>
    <div class="runs-wrap"><table>
      <thead><tr><th>Entity</th><th>Law</th><th>Article</th><th>Why it is not a disagreement</th></tr></thead>
      <tbody>${NOT_CONFLICTS.map(([j, l, a, w]) => `<tr><td>${jurLabel[j]}</td><td>${esc(l)}</td><td class="num">${esc(a)}</td><td>${esc(w)}</td></tr>`).join("")}</tbody>
    </table></div>
  </section>

  <section class="block">
    <h2>Separate problems, kept out of the list above</h2>
    <ul class="plain">
      <li><strong>Language variants (${langVariant.faktoring} pairs, one law).</strong> The legalist.ba Zakon o faktoringu is the Croatian-language text: 90 of 91 articles use <em>Članak</em>, with <em>predujam</em>, <em>jamstveni</em> and <em>prodavatelj</em>. The paragraf.ba copy is the Bosnian text. Its numbers agree once fine ranges are read in full. The 175 pairs of the FBiH Zakon o vanparničnom postupku have Croatian-style headings on mostly Bosnian text; this is left uncertain and not counted.</li>
      <li><strong>One legalist.ba document serves both entities.</strong> The legalist.ba "ZOO FBiH" and "ZOO RS" copies are character-identical in ${wording.legalistZooFbihVsRs.identical.toLocaleString("en")} of ${wording.legalistZooFbihVsRs.shared.toLocaleString("en")} shared articles. The document carries notes for both entities, so ${wording.rsNoteInFbih} FBiH articles hold an RS note and ${wording.fbihNoteInRs} RS articles hold an FBiH note. FBiH čl. 371 above is the case with a number in it.</li>
      <li><strong>Wording that differs without numbers (${lowWording} pairs).</strong> After removing publisher noise and folding ijekavian to ekavian, ${lowWording} pairs share less than half their words. This screen cannot say what changed in meaning; the rows are in <code>scripts/out/dup-law-wording-2026-12-02.json</code>.</li>
      <li><strong>Publisher noise, not meaning.</strong> legalist.ba rows carry page footers ("73 Priprema: www.legalist.ba"), ñ in place of đ, and in 19 FBiH rows Cyrillic letters inside Latin words. All three appear on the result cards.</li>
    </ul>
  </section>

  <footer>
    <p>Method: both copies are cleaned of publisher noise. Numbers bound to a unit are then extracted, as digits or words in any grammatical case, and the value sets are compared per unit. Calendar years, "stav 2. člana" references and fine ranges ("od 2.000 do 5.000 KM") are handled so they do not register as conflicts. Slovenia is excluded because its article numbers are not stable across UPB versions. Page-1 ranks come from the same pipeline and arguments as <code>scripts/corpus/measure-research-pages.ts</code>. No corpus row was changed.</p>
    <p>Data: <code>scripts/out/dup-law-substance-2026-12-02-v4.json</code>, <code>dup-law-winner-2026-12-02.json</code>, <code>dup-law-excerpts-2026-12-02.json</code>.</p>
  </footer>
</div>
`

const file = path.join(OUT, "dup-law-lawyer-list-2026-12-02.html")
if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
fs.writeFileSync(file, html)

const csvEsc = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`
const rows = [["severity", "entity", "law", "article", "legalist_sentence", "paragraf_sentence", "legalist_url", "paragraf_url", "legalist_gazette", "paragraf_gazette", "page1_by_query"]]
for (const it of ITEMS) {
  const p = it.p
  rows.push([it.severity, jurLabel[p.jurisdiction], p.law, p.article, it.sentA, it.sentB, p.urlA, p.urlB, gazette(p.nameA), gazette(p.nameB), it.runs.map((r) => `${r.query}: ${r.shown} (A ${r.A ? "#" + r.A.rank : "-"}, B ${r.B ? "#" + r.B.rank : "-"})`).join(" | ")])
}
const csv = path.join(OUT, "dup-law-lawyer-list-2026-12-02.csv")
if (fs.existsSync(csv)) throw new Error("refusing to overwrite " + csv)
fs.writeFileSync(csv, "﻿" + rows.map((r) => r.map(csvEsc).join(",")).join("\n"))
console.log("wrote", file, "and", csv)
for (const it of ITEMS) console.log(`\n${it.severity} ${it.key.join("|")}\n  A: ${it.sentA.slice(0, 220)}\n  B: ${it.sentB.slice(0, 220)}`)
