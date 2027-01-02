/**
 * What each obligations act says about invoking limitation, its exceptions and per-delivery
 * running, read from the stored article text on 2026-12-06 (verified by
 * scripts/corpus/_tmp-defence-terms-check.ts against the live headings).
 *
 *  - The court does not take limitation into account unless the debtor invokes it:
 *    SRB/RS/FBiH 360(3), HR 214(3), MNE 369(3), SLO 335(3).
 *  - Suspension ("Zastoj zastarevanja / zastarijevanja", "Zastoj zastare", "Zadržanje zastaranja"):
 *    SRB/RS/FBiH 381–386, MNE 391–395, HR 235–239, SLO 358–363.
 *  - Interruption ("Prekid …", "Pretrganje zastaranja"): SRB/RS/FBiH 387–393, MNE 396–402,
 *    HR 240–246, SLO 364–370.
 *  - Waiver after expiry ("Pismeno/Pisano priznanje i obezbeđenje/obezbjeđenje/osiguranje
 *    zastarele/zastarjele obaveze/obveze", "Pisna pripoznava in zavarovanje zastarane obveznosti"):
 *    SRB/RS/FBiH 366, MNE 375, HR 220, SLO 341.
 *  - Commercial claims run separately for each delivery: SRB/RS/FBiH 374(2), MNE 383(2),
 *    HR 228(2), SLO 349(2).
 *
 * Pure module.
 */

export type TermsLang = "sr" | "bs" | "hr" | "me" | "sl" | "en"

export type LimitationArticles = {
  /** The article whose paragraph 3 says the court does not apply limitation of its own motion. */
  invoke: string
  suspension: [string, string]
  interruption: [string, string]
  waiver: string
  /** The commercial article; its paragraph 2 runs limitation per delivery. */
  commercial: string
  /** The language variant of the act's own text. */
  variant: Exclude<TermsLang, "en">
}

/** The SFRJ act as kept in Serbia, RS and FBiH: same numbering. */
const BCS_ZOO: Omit<LimitationArticles, "variant"> = { invoke: "360", suspension: ["381", "386"], interruption: ["387", "393"], waiver: "366", commercial: "374" }

export const LIMITATION_ARTICLES: Record<string, LimitationArticles> = {
  serbia: { ...BCS_ZOO, variant: "sr" },
  bih_rs: { ...BCS_ZOO, variant: "sr" },
  bih_fbih: { ...BCS_ZOO, variant: "bs" },
  montenegro: { invoke: "369", suspension: ["391", "395"], interruption: ["396", "402"], waiver: "375", commercial: "383", variant: "me" },
  croatia: { invoke: "214", suspension: ["235", "239"], interruption: ["240", "246"], waiver: "220", commercial: "228", variant: "hr" },
  slovenia: { invoke: "335", suspension: ["358", "363"], interruption: ["364", "370"], waiver: "341", commercial: "349", variant: "sl" },
}

const family = (l: TermsLang) => (l === "sl" ? "sl" : l === "en" ? "en" : "bcs")

/**
 * The language variant the program's limitation sentence is written in: the act's own when the
 * output language is of the same family (so the terms are the act's headings), else the output
 * language's own. English stays English.
 */
export function termsVariant(lang: TermsLang, jurisdiction: string | null | undefined): TermsLang {
  const a = jurisdiction ? LIMITATION_ARTICLES[jurisdiction] : undefined
  if (!a || lang === "en") return lang
  return family(a.variant) === family(lang) ? a.variant : lang
}

const range = ([a, b]: [string, string]) => `${a}–${b}`
/** " (čl. N)" / " (art. N)", or nothing when the act is unknown. */
const ref = (n: string | undefined, en = false) => (n ? ` (${en ? "art." : "čl."} ${n})` : "")

type Frame = {
  head: (article: string, from: string) => string
  exceptions: (x: LimitationArticles | undefined) => string
  raised: string
  notRaised: (x: LimitationArticles | undefined) => string
}

const FRAMES: Record<TermsLang, Frame> = {
  sr: {
    head: (a, from) => `Rok zastarelosti iz čl. ${a} istekao je, računato ${from}`,
    exceptions: (x) =>
      `osim ako je nastupio prekid zastarevanja${ref(x && range(x.interruption))} ili zastoj zastarevanja${ref(x && range(x.suspension))}, ili ako je dužnik posle isteka roka pismeno priznao zastarelu obavezu ili dao obezbeđenje za nju${ref(x?.waiver)}`,
    raised: "i tuženi se pozvao na zastarelost, pa je potraživanje zastarelo",
    notRaised: (x) =>
      `Iz činjenica predmeta ne proizlazi da se tuženi pozvao na zastarelost, a sud se na zastarelost ne obazire ako se dužnik nije na nju pozvao${x ? ` (čl. ${x.invoke} st. 3)` : ""}: potraživanje je zastarelo ako se tuženi pozove na zastarelost`,
  },
  bs: {
    head: (a, from) => `Rok zastarjelosti iz čl. ${a} istekao je, računato ${from}`,
    exceptions: (x) =>
      `osim ako je nastupio prekid zastarijevanja${ref(x && range(x.interruption))} ili zastoj zastarijevanja${ref(x && range(x.suspension))}, ili ako je dužnik poslije isteka roka pismeno priznao zastarjelu obavezu ili dao obezbjeđenje za nju${ref(x?.waiver)}`,
    raised: "i tuženi se pozvao na zastarjelost, pa je potraživanje zastarjelo",
    notRaised: (x) =>
      `Iz činjenica predmeta ne proizlazi da se tuženi pozvao na zastarjelost, a sud se ne može obazirati na zastarjelost ako se dužnik nije na nju pozvao${x ? ` (čl. ${x.invoke} st. 3)` : ""}: potraživanje je zastarjelo ako se tuženi pozove na zastarjelost`,
  },
  me: {
    head: (a, from) => `Rok zastarjelosti iz čl. ${a} istekao je, računato ${from}`,
    exceptions: (x) =>
      `osim ako je nastupio prekid zastarijevanja${ref(x && range(x.interruption))} ili zastoj zastarijevanja${ref(x && range(x.suspension))}, ili ako je dužnik poslije isteka roka pisano priznao zastarjelu obavezu ili dao obezbjeđenje za nju${ref(x?.waiver)}`,
    raised: "i tuženi se pozvao na zastarjelost, pa je potraživanje zastarjelo",
    notRaised: (x) =>
      `Iz činjenica predmeta ne proizlazi da se tuženi pozvao na zastarjelost, a sud se ne može obazirati na zastarjelost ako se dužnik nije na nju pozvao${x ? ` (čl. ${x.invoke} st. 3)` : ""}: potraživanje je zastarjelo ako se tuženi pozove na zastarjelost`,
  },
  hr: {
    head: (a, from) => `Rok zastare iz čl. ${a} istekao je, računajući ${from}`,
    exceptions: (x) =>
      `osim ako je nastupio prekid zastare${ref(x && range(x.interruption))} ili zastoj zastare${ref(x && range(x.suspension))}, ili ako je dužnik nakon isteka roka pisano priznao zastarjelu obvezu ili dao osiguranje za nju${ref(x?.waiver)}`,
    raised: "i tuženik se pozvao na zastaru, pa je tražbina zastarjela",
    notRaised: (x) =>
      `Iz činjenica predmeta ne proizlazi da se tuženik pozvao na zastaru, a sud se neće obazirati na zastaru ako se dužnik nije na nju pozvao${x ? ` (čl. ${x.invoke} st. 3)` : ""}: tražbina je zastarjela ako se tuženik pozove na zastaru`,
  },
  sl: {
    head: (a, from) => `Zastaralni rok iz čl. ${a} je potekel, računano ${from}`,
    exceptions: (x) =>
      `razen če je nastopilo pretrganje zastaranja${ref(x && range(x.interruption))} ali zadržanje zastaranja${ref(x && range(x.suspension))} ali če je dolžnik po izteku roka pisno pripoznal zastarano obveznost ali zanjo dal zavarovanje${ref(x?.waiver)}`,
    raised: "in toženec se je skliceval na zastaranje, zato je terjatev zastarala",
    notRaised: (x) =>
      `Iz dejstev zadeve ne izhaja, da se je toženec skliceval na zastaranje, sodišče pa se ne sme ozirati na zastaranje, če se dolžnik nanj ne sklicuje${x ? ` (čl. ${x.invoke} odst. 3)` : ""}: terjatev je zastarala, če se toženec sklicuje na zastaranje`,
  },
  en: {
    head: (a, from) => `The limitation period of art. ${a} has run, counted ${from}`,
    exceptions: (x) =>
      `unless the limitation was interrupted${ref(x && range(x.interruption), true)} or suspended${ref(x && range(x.suspension), true)}, or the debtor, after the period ran out, acknowledged the time-barred obligation in writing or gave security for it${ref(x?.waiver, true)}`,
    raised: "and the defendant has invoked limitation, so the claim is time-barred",
    notRaised: (x) =>
      `The case facts do not show that the defendant has invoked limitation, and the court does not take limitation into account unless the debtor invokes it${x ? ` (art. ${x.invoke}(3))` : ""}: the claim is time-barred if the defendant invokes limitation`,
  },
}

/** "od 1.2.2021." / "from 1.2.2021." / "from every date in the case facts (…)" in the variant's words. */
const FROM: Record<TermsLang, (d: string[]) => string> = {
  sr: (d) => (d.length === 1 ? `od ${d[0]}` : `od svakog datuma iz činjenica predmeta (${d.join(", ")})`),
  bs: (d) => (d.length === 1 ? `od ${d[0]}` : `od svakog datuma iz činjenica predmeta (${d.join(", ")})`),
  me: (d) => (d.length === 1 ? `od ${d[0]}` : `od svakog datuma iz činjenica predmeta (${d.join(", ")})`),
  hr: (d) => (d.length === 1 ? `od ${d[0]}` : `od svakog datuma iz činjenica predmeta (${d.join(", ")})`),
  sl: (d) => (d.length === 1 ? `od ${d[0]}` : `od vsakega datuma iz dejstev zadeve (${d.join(", ")})`),
  en: (d) => (d.length === 1 ? `from ${d[0]}` : `from every date in the case facts (${d.join(", ")})`),
}

/**
 * The program's statement that the governing period has run. It asserts the bar only when the facts
 * state that the defendant has invoked limitation; otherwise it conditions the bar on that. It names
 * interruption, suspension and the waiver after expiry, with the act's own article numbers.
 * Without a known jurisdiction the article references are left out.
 */
export function establishedBarredText(lang: TermsLang, jurisdiction: string | null | undefined, article: string, dates: string[], defenceRaised: boolean): string {
  const x = jurisdiction ? LIMITATION_ARTICLES[jurisdiction] : undefined
  const v = termsVariant(lang, jurisdiction)
  const f = FRAMES[v]
  const head = f.head(article, FROM[v](dates))
  return defenceRaised ? `${head}, ${f.raised}, ${f.exceptions(x)}.` : `${head}. ${f.notRaised(x)}, ${f.exceptions(x)}.`
}

/* ------------------------------------------------------------------ */
/* What the case facts say                                             */
/* ------------------------------------------------------------------ */

/**
 * The facts state that the defendant has raised the limitation defence: "ističe prigovor
 * zastarelosti", "pozvao se na zastarjelost", "uveljavlja ugovor zastaranja", "raised limitation". Whole words:
 * "proističe iz propisa o zastarelosti" raises nothing (2027-01-02).
 */
const DEFENCE_RE = new RegExp(
  "(?<!\\p{L})(?:" + [
    "(?:prigovor|приговор)\\p{L}*\\s+(?:\\p{L}+\\s+){0,2}?(?:zastar|застар)",
    "(?:pozva|позва|poziva|позива|pozove|позове)\\p{L}*\\s+(?:se\\s+|се\\s+)?(?:na|на)\\s+(?:zastar|застар)",
    "(?:ističe|istakao|istakla|istaknuo|istaknula|istakne|истиче|истакао|истакла|истакне)\\s+(?:\\p{L}+\\s+){0,3}?(?:zastar|застар)",
    "ugovor\\p{L}*\\s+zastaranj",
    "zastaraln\\p{L}*\\s+ugovor",
    "(?:sklicuj|skliceval|sklical|uveljavlja|uveljavil)\\p{L}*\\s+(?:\\p{L}+\\s+){0,3}?(?:na\\s+)?zastaran",
    "(?:raised|raises|pleaded|pleads|invoked|invokes)\\s+(?:the\\s+)?(?:\\p{L}+\\s+){0,2}?limitation",
    "limitation\\s+defen[cs]e",
  ].join("|") + ")",
  "giu",
)
const NEGATION_WORD = /(?<!\p{L})(nije|niti|ni|ne|није|нити|не|not|never|nikad|nikoli)(?!\p{L})/iu

export function defenceRaised(caseText: string): boolean {
  for (const m of caseText.matchAll(DEFENCE_RE)) {
    const at = m.index ?? 0
    const before = caseText.slice(Math.max(0, at - 80), at).replace(at > 80 && /\p{L}/u.test(caseText[at - 81]!) ? /^\p{L}+/u : /^/u, "").split(/[,;:.!?]/).pop() ?? ""
    // The negation may also follow the phrase: "ugovora zastaranja ni uveljavljala", "prigovor zastarelosti
    // nije istakao". Look at the rest of the matched word and the next two words, within the clause.
    const after = (caseText.slice(at + m[0].length, at + m[0].length + 60).split(/[,;:.!?]/)[0] ?? "").match(/^\p{L}*(?:\s+\p{L}+){0,2}/u)?.[0] ?? ""
    if (!NEGATION_WORD.test(before) && !NEGATION_WORD.test(after)) return true
  }
  return false
}

/** A delivery or an invoice in its cases: a "dobavljač", a "računar" and a "računalnik" are neither. */
const DELIVERY =
  "(?:isporu(?:k(?:[aeiou]|om|ama)|ci)|faktur(?:[aeiou]|om|ama|ami|ah)?|račun(?:[aeiu]|om|ima|ov|ih|oma)?|dobav(?:[aeiou]|ah|am|ama|ami)?|испору(?:к(?:[аеиоу]|ом|ама)|ци)|фактур(?:[аеиоу]|ом|ама)?|рачун(?:[аеиу]|ом|има)?|deliver(?:y|ies)|invoices?)(?!\\p{L})"
/** One delivery or one invoice: "jedna isporuka", "faktura na 42.000 evra", "račun za 42.000 evrov". */
const SINGLE_DELIVERY_RE = new RegExp(
  [
    `(?<!\\p{L})(?:jedn|једн)\\p{L}*\\s+${DELIVERY}`,
    "(?<!\\p{L})(?:jednokratn|једнократн|enkratn)\\p{L}*",
    `(?<!\\p{L})(?:en|ena|eno|single|one)\\s+${DELIVERY}`,
    `(?<!\\p{L})${DELIVERY}\\s+(?:na|za|на|за|br\\.|broj|бр\\.|број|št\\.|for|no\\.)\\s`,
  ].join("|"),
  "iu",
)
/** More than one: "više isporuka", "po fakturama", "tri fakture", "sukcesivno isporučivao". */
const MULTI_DELIVERY_RE = new RegExp(
  [
    `(?<!\\p{L})(?:više|vise|nekoliko|svak\\p{L}*|pojedin\\p{L}*|sukcesivn\\p{L}*|uzastopn\\p{L}*|више|неколико|свак\\p{L}*|vsak\\p{L}*|več|nekaj|zaporedn\\p{L}*|several|multiple|each|successive)\\s+(?:\\p{L}+\\s+){0,2}?${DELIVERY}`,
    "(?<!\\p{L})(?:fakturama|računima|računi|računov|računih|isporukama|isporukam|dobavah|dobavami|фактурама|рачунима|рачуни|испорукама|invoices|deliveries)(?!\\p{L})",
    `(?<!\\p{L})(?:dv[ij]?e|tri|četiri|pet|šest|\\d+|две|двије|три|четири|dve|štiri|two|three|four|five)\\s+(?:\\p{L}+\\s+)?${DELIVERY}`,
    "(?<!\\p{L})(?:sukcesivn|сукцесивн|zaporedoma|successively)\\p{L}*",
  ].join("|"),
  "iu",
)

/** The facts show one delivery (or one invoice) and nothing that says there were more. */
export function singleDelivery(caseText: string): boolean {
  return SINGLE_DELIVERY_RE.test(caseText) && !MULTI_DELIVERY_RE.test(caseText)
}

/**
 * An invocation condition in an answer sentence: "ako se tuženi pozove na zastarelost", "if the defendant invokes
 * limitation". "Ugovor" is the defence only in Slovene, told by its word for limitation ("… zastarana, če bo ugovoru
 * ugodilo"); in BCS it is a contract ("Ako je ugovor raskinut …").
 */
const INVOKE_VERB =
  /(?<!\p{L})(pozov\p{L}*|pozva\p{L}*|poziva\p{L}*|позов\p{L}*|позва\p{L}*|истакн\p{L}*|istakn\p{L}*|istak\p{L}*|ističe|uloži\p{L}*|sklicuj\p{L}*|skliceval\p{L}*|sklical\p{L}*|uveljav\p{L}*|invok\p{L}*|rais\p{L}*|plead\p{L}*|prigovor\p{L}*|приговор\p{L}*)(?!\p{L})/iu
const INVOKE_LIMITATION = /(?<!\p{L})(?:zastar\p{L}*|застар\p{L}*|limitation)(?!\p{L})/iu
const INVOKE_CONDITION = /(?<!\p{L})(ako|ukoliko|ако|уколико|če|if|only if|samo ako|pod uslovom|pod uvjetom|pod pogojem|kad|kada|when)(?!\p{L})/iu

const SL_OBJECTION = /(?<!\p{L})ugovor\p{L}*/iu
const SL_LIMITATION = /(?<!\p{L})zastara[nl]\p{L}*/iu

export function conditionsOnInvocation(s: string): boolean {
  return (INVOKE_VERB.test(s) || (SL_OBJECTION.test(s) && SL_LIMITATION.test(s))) && INVOKE_LIMITATION.test(s) && INVOKE_CONDITION.test(s)
}
