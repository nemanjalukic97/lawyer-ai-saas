/**
 * Employment contracts: the labour act's content article as a checklist the program checks.
 *
 * The model drafts, then reports for each required item whether the draft carries it and quotes the
 * clause. The PROGRAM decides (decideChecklist): a quote counts only if it is in the draft (folded as
 * the claim-kind classifier folds, and matched on letter boundaries, so "nije" inside
 * "najvjerovatnije" never counts); a reference to another act counts only where the article allows
 * one, for that item, naming what the article says must be named. The model's own verdict is never read.
 *
 * Items are quoted from the stored text of each content article (read 2026-12-09):
 *   SR ZR 33, HR ZR 15, FBiH ZR 24, RS ZR 35, Brčko ZR 24, ME ZR 31, SI ZDR-1 31.
 * Cure by reference, as each article states it:
 *   SR 33 st. 2       items 11–13, set by law, CA, pravilnik o radu or other employer act; the ACT must be named
 *   HR 15 st. 2       items 6–9, by referring to the law, another regulation, CA or pravilnik o radu
 *   FBiH 24 st. 2     items g–l, by naming the corresponding ARTICLE of the law, CA or pravilnik o radu
 *   RS 35 st. 4       items 5, 6, 8, 9, by stating the PROVISIONS of the laws and general act
 *   SI 31 odst. 2     alineje 7, 9, 10, 11, by referring to laws, CAs or the employer's general acts
 *   Brčko 24, ME 31   no cure clause: every item must be in the contract
 *
 * Compound items are split into parts (sr33.4a naziv / sr33.4b opis …): a quote proves a clause
 * exists, not that it carries every part, so each part needs its own clause. Seen live 2026-12-09:
 * SR 4 (title, no description) and ME 14 (one sentence naming coefficient, pay date … with only the
 * salary amount) passed as wholes.
 *
 * Known gap: ME čl. 31 item 11 is not in the stored text (the numbering goes 10 → 12, source
 * paragraf.me). It is not invented here.
 */

import { foldForQuote } from "./claimKindDerivation"
import { cyrillicToLatin } from "./serbianTransliteration"
import type { ContractDocument } from "./contractDocument"

export type ReferenceKind = "law" | "collective_agreement" | "employer_act" | "other"
/** What a reference names: the act only, or a specific article/provision of it ("član {{blank}}" counts). */
export type ReferenceNames = "act" | "article" | "none"

export type ChecklistItem = {
  id: string
  /** The article's own pointer, e.g. "st. 1 tačka 3". */
  point: string
  /** The item as the article words it, in the act's language and script. */
  words: string
  /** The article allows this item to be replaced by a reference to another act. */
  curable: boolean
  /** Applies only to a fixed-term or only to an indefinite contract. */
  appliesWhen?: "fixed_term" | "indefinite"
  /**
   * The item's own words name the act that sets its value (Brčko l: "druge podatke u vezi s uslovima
   * rada utvrđenim općim aktom poslodavca"), so a faithful clause names that act too. Such a clause
   * with {{blank}} for the conditions is a blank, not a reference — unless it points to an article.
   */
  namesAct?: true
}

export type CureRule = {
  /** Paragraph of the content article that allows the cure, e.g. "st. 2". */
  where: string
  kinds: ReferenceKind[]
  /**
   * "kind": SI 31(2) — "stranki lahko sklicujeta na veljavne zakone, kolektivne pogodbe oziroma splošne
   *   akte delodajalca": the law accepts a reference to that kind of act. The draft writes one only where the
   *   lawyer's details name the act; otherwise {{blank}}. A reference asserts that an agreement covers this
   *   employer, which the details do not show, and it reads as finished where a blank is seen.
   * "act": SR (naznačiti akt) and HR (uputiti na odgovarajući … koji uređuje ta pitanja) — the act itself.
   * "article": FBiH (odgovarajući član) and RS (одредбе) — the article itself, not only the act.
   */
  mustName: "kind" | "act" | "article"
  /** For the drafting prompt: what the contract writes in place of the item. */
  instruction: string
}

export type Checklist = {
  jurisdiction: string
  /** Exact law_name_local, as lib/contractAnchor.ts names the act. */
  act: string
  /** Short display name. */
  actLabel: string
  article: string
  /** "član 33", "članak 15", "31. člen" */
  articleLabel: string
  items: ChecklistItem[]
  cure: CureRule | null
}

const it = (id: string, point: string, words: string, curable = false, appliesWhen?: ChecklistItem["appliesWhen"]): ChecklistItem =>
  appliesWhen ? { id, point, words, curable, appliesWhen } : { id, point, words, curable }

export const EMPLOYMENT_CHECKLISTS: Record<string, Checklist> = {
  serbia: {
    jurisdiction: "serbia",
    act: "ЗАКОН о раду",
    actLabel: "Zakon o radu",
    article: "33",
    articleLabel: "član 33",
    cure: {
      where: "st. 2",
      kinds: ["law", "collective_agreement", "employer_act"],
      mustName: "act",
      instruction:
        "For items 11, 12 and 13 ONLY, instead of stating them the contract may name the act that sets them at signing — the employer's work rulebook (Pravilnik o radu) or the collective agreement, named by its kind. A generic \"in accordance with the law\" does not count: the act must be named. Items 1–10 must be stated in the contract.",
    },
    items: [
      it("sr33.1", "st. 1 tačka 1", "назив и седиште послодавца"),
      it("sr33.2a", "st. 1 tačka 2 (ime)", "лично име запосленог"),
      it("sr33.2b", "st. 1 tačka 2 (prebivalište)", "место пребивалишта, односно боравишта запосленог"),
      it("sr33.3", "st. 1 tačka 3", "врсту и степен стручне спреме, односно образовања запосленог, који су услов за обављање послова за које се закључује уговор о раду"),
      it("sr33.4a", "st. 1 tačka 4 (naziv)", "назив … послова које запослени треба да обавља"),
      it("sr33.4b", "st. 1 tačka 4 (opis)", "… опис послова које запослени треба да обавља"),
      it("sr33.5", "st. 1 tačka 5", "место рада"),
      it("sr33.6", "st. 1 tačka 6", "врсту радног односа (на неодређено или одређено време)"),
      it("sr33.7a", "st. 1 tačka 7 (trajanje)", "трајање уговора о раду на одређено време", false, "fixed_term"),
      it("sr33.7b", "st. 1 tačka 7 (osnov)", "основ за заснивање радног односа на одређено време", false, "fixed_term"),
      it("sr33.8", "st. 1 tačka 8", "дан почетка рада"),
      it("sr33.9", "st. 1 tačka 9", "радно време (пуно, непуно или скраћено)"),
      it("sr33.10", "st. 1 tačka 10", "новчани износ основне зараде на дан закључења уговора о раду"),
      it("sr33.11", "st. 1 tačka 11", "елементе за утврђивање основне зараде, радног учинка, накнаде зараде, увећане зараде и друга примања запосленог", true),
      it("sr33.12", "st. 1 tačka 12", "рокове за исплату зараде и других примања на која запослени има право", true),
      it("sr33.13", "st. 1 tačka 13", "трајање дневног и недељног радног времена", true),
    ],
  },
  croatia: {
    jurisdiction: "croatia",
    act: "Zakon o radu",
    actLabel: "Zakon o radu",
    article: "15",
    articleLabel: "članak 15",
    cure: {
      where: "st. 2",
      kinds: ["law", "collective_agreement", "employer_act"],
      mustName: "act",
      instruction:
        "For items 6, 7, 8 and 9 ONLY, instead of stating them the contract may refer to the act that governs them — the collective agreement or the employer's work rulebook (pravilnik o radu), named by its kind. A generic \"in accordance with the law\" does not count. Items 1–5 must be stated in the contract.",
    },
    items: [
      it("hr15.1a", "st. 1 točka 1 (stranke)", "strankama"),
      it("hr15.1b", "st. 1 točka 1 (prebivalište, sjedište)", "… njihovu prebivalištu, odnosno sjedištu"),
      it("hr15.2", "st. 1 točka 2", "mjestu rada, a ako ne postoji stalno ili glavno mjesto rada, napomenu da se rad obavlja na različitim mjestima"),
      it("hr15.3", "st. 1 točka 3", "nazivu posla, odnosno naravi ili vrsti rada, na koje se radnik zapošljava ili kratak popis ili opis poslova"),
      it("hr15.4", "st. 1 točka 4", "danu početka rada"),
      it("hr15.5", "st. 1 točka 5", "očekivanom trajanju ugovora, u slučaju ugovora o radu na određeno vrijeme", false, "fixed_term"),
      it("hr15.6", "st. 1 točka 6", "trajanju plaćenoga godišnjeg odmora na koji radnik ima pravo, a u slučaju kada se takav podatak ne može dati u vrijeme sklapanja ugovora, odnosno izdavanja potvrde, načinu određivanja trajanja toga odmora", true),
      it("hr15.7", "st. 1 točka 7", "otkaznim rokovima kojih se mora pridržavati radnik, odnosno poslodavac, a u slučaju kada se takav podatak ne može dati u vrijeme sklapanja ugovora, odnosno izdavanja potvrde, načinu određivanja otkaznih rokova", true),
      it("hr15.8a", "st. 1 točka 8 (osnovna plaća)", "osnovnoj plaći", true),
      it("hr15.8b", "st. 1 točka 8 (dodaci)", "dodacima na plaću", true),
      it("hr15.8c", "st. 1 točka 8 (razdoblja isplate)", "razdobljima isplate primanja na koja radnik ima pravo", true),
      it("hr15.9", "st. 1 točka 9", "trajanju redovitog radnog dana ili tjedna", true),
    ],
  },
  bih_fbih: {
    jurisdiction: "bih_fbih",
    act: 'ZAKON O RADU("Sl. novine FBiH", br. 26/2016, 89/2018, 23/2020 - odluka US, 49/2021 - dr. zakon, 103/2021 - dr. zakon, 44/2022 i 39/2024)',
    actLabel: "Zakon o radu FBiH",
    article: "24",
    articleLabel: "član 24",
    cure: {
      where: "st. 2",
      kinds: ["law", "collective_agreement", "employer_act"],
      mustName: "article",
      instruction:
        "For items g, h, i, j, k and l ONLY, instead of stating them the contract may name the corresponding ARTICLE of the collective agreement or of the employer's work rulebook (pravilnik o radu) that governs them. Write the article number as {{blank}} (e.g. \"član {{blank}} Pravilnika o radu poslodavca\"); the lawyer fills it in. Naming the act without an article does not count. Items a–f must be stated in the contract.",
    },
    items: [
      it("fb24.a", "st. 1 tačka a", "nazivu i sjedištu poslodavca"),
      it("fb24.b1", "st. 1 tačka b (ime i prezime)", "imenu i prezimenu … radnika"),
      it("fb24.b2", "st. 1 tačka b (prebivalište)", "prebivalištu odnosno boravištu radnika"),
      it("fb24.c", "st. 1 tačka c", "trajanju ugovora o radu"),
      it("fb24.d", "st. 1 tačka d", "danu otpočinjanja rada"),
      it("fb24.e", "st. 1 tačka e", "mjestu rada"),
      it("fb24.f1", "st. 1 tačka f (radno mjesto)", "radnom mjestu na koje se radnik zapošljava"),
      it("fb24.f2", "st. 1 tačka f (opis poslova)", "kratak opis poslova"),
      it("fb24.g1", "st. 1 tačka g (dužina)", "dužini … radnog vremena", true),
      it("fb24.g2", "st. 1 tačka g (raspored)", "rasporedu radnog vremena", true),
      it("fb24.h1", "st. 1 tačka h (plaća)", "plaći", true),
      it("fb24.h2", "st. 1 tačka h (dodaci)", "dodacima na plaću", true),
      it("fb24.h3", "st. 1 tačka h (periodi isplate)", "periodima isplate", true),
      it("fb24.i", "st. 1 tačka i", "naknadi plaće", true),
      it("fb24.j", "st. 1 tačka j", "trajanju godišnjeg odmora", true),
      it("fb24.k", "st. 1 tačka k", "otkaznom roku", true),
      it("fb24.l", "st. 1 tačka l", "druge podatke u vezi sa uvjetima rada utvrđenim kolektivnim ugovorom", true),
    ],
  },
  bih_rs: {
    jurisdiction: "bih_rs",
    act: "Закон о раду",
    actLabel: "Zakon o radu RS",
    article: "35",
    articleLabel: "član 35",
    cure: {
      where: "st. 4",
      kinds: ["law", "collective_agreement", "employer_act"],
      mustName: "article",
      instruction:
        "For items 5, 6, 8 and 9 ONLY, instead of stating them the contract may state the PROVISIONS of the employer's general act (work rulebook, pravilnik o radu) or collective agreement in force at signing that govern them. Write the article number as {{blank}} (e.g. \"član {{blank}} Pravilnika o radu poslodavca\"); the lawyer fills it in. Naming the act without a provision does not count. Items 1–4 and 7 must be stated in the contract.",
    },
    items: [
      it("rs35.1", "st. 2 tačka 1", "називу и сједишту послодавца"),
      it("rs35.2a", "st. 2 tačka 2 (ime i prezime)", "имену, презимену … радника"),
      it("rs35.2b", "st. 2 tačka 2 (stručna sprema)", "стручној спреми … радника"),
      it("rs35.2c", "st. 2 tačka 2 (prebivalište)", "пребивалишту, односно боравишту радника"),
      it("rs35.3", "st. 2 tačka 3", "датуму ступања радника на рад"),
      it("rs35.4a", "st. 2 tačka 4 (radno mjesto)", "радном мјесту на коме се радник запошљава"),
      it("rs35.4b", "st. 2 tačka 4 (mjesto rada)", "мјесту рада"),
      it("rs35.4c", "st. 2 tačka 4 (dužina radnog vremena)", "подацима о дужини … радног времена"),
      it("rs35.4d", "st. 2 tačka 4 (raspored radnog vremena)", "подацима о … распореду радног времена"),
      it("rs35.5a", "st. 2 tačka 5 (plata)", "плати", true),
      it("rs35.5b", "st. 2 tačka 5 (novčane naknade)", "новчаним накнадама", true),
      it("rs35.5c", "st. 2 tačka 5 (druga primanja)", "другим примањима радника по основу рада", true),
      it("rs35.6", "st. 2 tačka 6", "дужини годишњег одмора", true),
      it("rs35.7a", "st. 2 tačka 7 (trajanje)", "трајању уговора … ако се закључује уговор о раду на одређено вријеме", false, "fixed_term"),
      it("rs35.7b", "st. 2 tačka 7 (razlog)", "разлогу за закључивање из члана 39. став 1", false, "fixed_term"),
      it("rs35.8", "st. 2 tačka 8", "роковима за отказивање уговора о раду закљученог на неодређено вријеме", true, "indefinite"),
      it("rs35.9", "st. 2 tačka 9", "пословима са посебним условима рада на радном мјесту, ако постоје", true),
    ],
  },
  bih_brcko: {
    jurisdiction: "bih_brcko",
    act: "ZAKON O RADU BRČKO DISTRIKTA BOSNE I HERCEGOVINE",
    actLabel: "Zakon o radu Brčko distrikta BiH",
    article: "24",
    articleLabel: "član 24",
    cure: null,
    items: [
      it("bd24.a", "st. 1 tačka a", "nazivu i sjedištu poslodavca"),
      it("bd24.b1", "st. 1 tačka b (ime i prezime)", "imenu i prezimenu … radnika"),
      it("bd24.b2", "st. 1 tačka b (prebivalište)", "prebivalištu, odnosno boravištu radnika"),
      it("bd24.c", "st. 1 tačka c", "trajanju ugovora o radu"),
      it("bd24.d", "st. 1 tačka d", "danu otpočinjanja rada"),
      it("bd24.e", "st. 1 tačka e", "mjestu rada"),
      it("bd24.f1", "st. 1 tačka f (radno mjesto)", "radnom mjestu na koje se radnik zapošljava"),
      it("bd24.f2", "st. 1 tačka f (opis poslova)", "kratak opis poslova"),
      it("bd24.g1", "st. 1 tačka g (dužina)", "dužini … radnog vremena"),
      it("bd24.g2", "st. 1 tačka g (raspored)", "rasporedu radnog vremena"),
      it("bd24.h1", "st. 1 tačka h (plata)", "plati"),
      it("bd24.h2", "st. 1 tačka h (dodaci)", "dodacima na platu"),
      it("bd24.h3", "st. 1 tačka h (periodi isplate)", "periodima isplate"),
      it("bd24.i", "st. 1 tačka i", "naknadi plate"),
      it("bd24.j", "st. 1 tačka j", "trajanju godišnjeg odmora"),
      it("bd24.k", "st. 1 tačka k", "otkaznom roku"),
      { ...it("bd24.l", "st. 1 tačka l", "druge podatke u vezi s uslovima rada utvrđenim općim aktom poslodavca"), namesAct: true },
    ],
  },
  montenegro: {
    jurisdiction: "montenegro",
    act: "ZAKON O RADU",
    actLabel: "Zakon o radu",
    article: "31",
    articleLabel: "član 31",
    cure: null,
    // Item 11 is not in the stored text (10 → 12); not invented.
    items: [
      it("me31.1", "st. 1 tačka 1", "naziv i sjedište poslodavca"),
      it("me31.2a", "st. 1 tačka 2 (ime i prezime)", "ime i prezime zaposlenog"),
      it("me31.2b", "st. 1 tačka 2 (prebivalište)", "mjesto prebivališta, odnosno boravišta zaposlenog"),
      it("me31.3", "st. 1 tačka 3", "jedinstveni matični broj zaposlenog, odnosno lični identifikacioni broj u slučaju da je zaposleni stranac"),
      it("me31.4", "st. 1 tačka 4", "kvalifikaciju nivoa obrazovanja, odnosno stručnu kvalifikaciju potrebnu za to radno mjesto"),
      it("me31.5a", "st. 1 tačka 5 (naziv radnog mjesta)", "naziv radnog mjesta"),
      it("me31.5b", "st. 1 tačka 5 (opis poslova)", "opis poslova koji zaposleni treba da obavlja"),
      it("me31.6", "st. 1 tačka 6", "mjesto rada"),
      it("me31.7", "st. 1 tačka 7", "vrijeme na koje se zaključuje ugovor o radu (na neodređeno ili određeno vrijeme)"),
      it("me31.8a", "st. 1 tačka 8 (trajanje)", "trajanje ugovora o radu na određeno vrijeme", false, "fixed_term"),
      it("me31.8b", "st. 1 tačka 8 (osnov)", "osnov za zaključivanje ugovora o radu na određeno vrijeme", false, "fixed_term"),
      it("me31.9", "st. 1 tačka 9", "dan stupanja na rad"),
      it("me31.10", "st. 1 tačka 10", "radno vrijeme (puno, nepuno ili skraćeno)"),
      it("me31.12", "st. 1 tačka 12", "dužina otkaznog roka u slučaju otkaza ugovora o radu"),
      it("me31.13", "st. 1 tačka 13", "nazive kolektivnih ugovora koji se primjenjuju kod poslodavca"),
      it("me31.14a", "st. 1 tačka 14 (koeficijent)", "visinu koeficijenta"),
      it("me31.14b", "st. 1 tačka 14 (osnovna zarada)", "iznos osnovne zarade"),
      it("me31.14c", "st. 1 tačka 14 (osnove za uvećanje)", "osnove za uvećanje zarade"),
      it("me31.14d", "st. 1 tačka 14 (vrijeme isplate)", "vrijeme isplate zarade"),
      it("me31.14e", "st. 1 tačka 14 (druga primanja)", "druga primanja zaposlenog"),
      it("me31.15", "st. 1 tačka 15", "prava, obaveze i odgovornosti zaposlenog i poslodavca koje se odnose na zaštitu i zdravlje na radu"),
    ],
  },
  slovenia: {
    jurisdiction: "slovenia",
    act: "Zakon o delovnih razmerjih (ZDR-1)",
    actLabel: "ZDR-1",
    article: "31",
    articleLabel: "31. člen",
    cure: {
      where: "odst. 2",
      kinds: ["law", "collective_agreement", "employer_act"],
      mustName: "kind",
      instruction:
        "For alineje 7, 9, 10 and 11 ONLY, the contract may refer to a collective agreement, a general act of the employer or a law instead of stating the item (odst. 2), and ONLY when the Details or the lawyer's additional instructions name that agreement or act as governing the employment. Where they name none, write {{blank}} for the value: do not write that the item is set by law, by a collective agreement or by the employer's acts, because the details do not show that any of them covers this employer. Every other alineja must be stated in the contract.",
    },
    items: [
      it("si31.1", "1. odst., 1. alineja", "podatke o pogodbenih strankah z navedbo njunega prebivališča oziroma sedeža"),
      it("si31.2", "1. odst., 2. alineja", "datum nastopa dela"),
      it("si31.3a", "1. odst., 3. alineja (naziv)", "naziv delovnega mesta oziroma vrsto dela"),
      it("si31.3b", "1. odst., 3. alineja (opis)", "s kratkim opisom dela, ki ga mora delavec opravljati po pogodbi o zaposlitvi"),
      it("si31.4", "1. odst., 4. alineja", "kraj opravljanja dela; če ni naveden točni kraj, velja, da delavec opravlja delo na sedežu delodajalca"),
      it("si31.5a", "1. odst., 5. alineja (čas)", "čas, za katerega je sklenjena pogodba o zaposlitvi"),
      it("si31.5b", "1. odst., 5. alineja (razlog)", "razlog za sklenitev pogodbe o zaposlitvi za določen čas", false, "fixed_term"),
      it("si31.5c", "1. odst., 5. alineja (izraba dopusta)", "določilo o načinu izrabe letnega dopusta, če je sklenjena pogodba o zaposlitvi za določen čas", false, "fixed_term"),
      it("si31.6", "1. odst., 6. alineja", "določilo ali gre za pogodbo o zaposlitvi s polnim ali krajšim delovnim časom"),
      it("si31.7a", "1. odst., 7. alineja (delovni čas)", "določilo o dnevnem ali tedenskem delovnem času", true),
      it("si31.7b", "1. odst., 7. alineja (razporeditev)", "razporeditvi delovnega časa", true),
      it("si31.8", "1. odst., 8. alineja", "določilo o znesku osnovne plače delavca v eurih, ki mu pripada za opravljanje dela po pogodbi o zaposlitvi ter o morebitnih drugih plačilih"),
      it("si31.9a", "1. odst., 9. alineja (druge sestavine)", "določilo o drugih sestavinah plače delavca", true),
      it("si31.9b", "1. odst., 9. alineja (plačilno obdobje)", "plačilnem obdobju", true),
      it("si31.9c", "1. odst., 9. alineja (plačilni dan)", "plačilnem dnevu", true),
      it("si31.9d", "1. odst., 9. alineja (način izplačevanja)", "načinu izplačevanja plače", true),
      it("si31.10", "1. odst., 10. alineja", "določilo o letnem dopustu oziroma načinu določanja letnega dopusta", true),
      it("si31.11", "1. odst., 11. alineja", "dolžino odpovednih rokov", true),
      it("si31.12", "1. odst., 12. alineja", "navedbo kolektivnih pogodb, ki zavezujejo delodajalca oziroma splošnih aktov delodajalca, ki določajo pogoje dela delavca"),
      it("si31.13", "1. odst., 13. alineja", "druge pravice in obveznosti v primerih, določenih s tem zakonom"),
    ],
  },
}

/**
 * Items about the parties' names, seats and residences. Only these may be carried by the parties block
 * at the head of the contract (an article that says "navedena u uvodu" points there). Any other item
 * quoted only from the parties block is missing: a party line holds the user's values and would
 * otherwise pass the provenance check for, say, working hours.
 */
export const PARTY_ITEM_IDS: ReadonlySet<string> = new Set([
  "sr33.1", "sr33.2a", "sr33.2b",
  "hr15.1a", "hr15.1b",
  "fb24.a", "fb24.b1", "fb24.b2",
  "rs35.1", "rs35.2a", "rs35.2c",
  "bd24.a", "bd24.b1", "bd24.b2",
  "me31.1", "me31.2a", "me31.2b",
  "si31.1",
])

export function employmentChecklist(jurisdiction: string | null | undefined): Checklist | null {
  if (!jurisdiction || !Object.prototype.hasOwnProperty.call(EMPLOYMENT_CHECKLISTS, jurisdiction)) return null
  return EMPLOYMENT_CHECKLISTS[jurisdiction]
}

function itemLine(i: ChecklistItem): string {
  const when = i.appliesWhen === "fixed_term" ? " [only if the contract is for a fixed term]" : i.appliesWhen === "indefinite" ? " [only if the contract is for an indefinite term]" : ""
  return `- [${i.id}] ${i.point}: ${i.words}${when}`
}

/* ------------------------------------------------------------------ */
/* Drafting                                                            */
/* ------------------------------------------------------------------ */

/**
 * The rule the program enforces, said on the item itself: whether a reference may stand in for it
 * here, and what that reference must name. Brčko l ("…utvrđenim općim aktom poslodavca") was drafted
 * as a reference while the rule sat in one line at the end of the block, and the redraft kept it.
 */
export function referenceRule(i: ChecklistItem, c: Checklist): string {
  if (i.namesAct && (!i.curable || !c.cure)) {
    return "the item names the act that sets these conditions, but a reference to that act does NOT satisfy it: write the conditions themselves, or {{blank}} where they go"
  }
  if (!i.curable || !c.cure) {
    return "a reference to another act does NOT satisfy this item in this jurisdiction: write the value, or {{blank}} where it goes"
  }
  switch (c.cure.mustName) {
    case "article":
      return c.jurisdiction === "bih_rs"
        ? "may be replaced by a reference only if it names the PROVISIONS of the employer's general act or collective agreement that govern it, with the article number written as {{blank}}; naming the act alone does not satisfy it"
        : "may be replaced by a reference only if it names the corresponding ARTICLE of the collective agreement or the employer's work rulebook, with the article number written as {{blank}}; naming the act alone does not satisfy it"
    case "act":
      return "may be replaced by a reference only if it names the act that governs it (the employer's work rulebook or the collective agreement, by its kind); \"in accordance with the law\" does not satisfy it"
    case "kind":
      return "write the value, or {{blank}} where it goes; a reference to a collective agreement, a general act of the employer or a law may replace it ONLY if the Details or the lawyer's additional instructions name that agreement or act"
  }
}

function draftItemLine(i: ChecklistItem, c: Checklist): string {
  return `${itemLine(i)} — ${referenceRule(i, c)}`
}

/** Appended to the drafting system prompt: the items as the article enumerates them. */
export function buildChecklistPromptBlock(c: Checklist): string {
  return [
    `REQUIRED CONTENT — STRICT (${c.actLabel}, ${c.articleLabel}): the law requires the employment contract to contain each item below. The items are quoted from the act; write them in the contract's own language.`,
    ...c.items.map((i) => draftItemLine(i, c)),
    "- Cover every item in the contract. Where the details give no value for an item, still include the item and write {{blank}} where its value goes. Never invent a value and never leave an item out.",
    "- Never write that a requirement is met, fulfilled, applies or will be set (e.g. \"the employee meets the required qualifications\") in place of the item's value: give the value, or write {{blank}} where it goes.",
    "VALUES — STRICT: state as a value ONLY what the Details, the lawyer's additional instructions, the placeholders or the parties give. Everything else is written as {{blank}}:",
    "- do not write a job description from the job title; do not assume full-time or part-time, a number of hours or a schedule; do not state a qualification, annual leave, notice period, pay component, pay date or collective agreement that the details do not give;",
    "- a {{blank}} the lawyer fills in is correct; a plausible or customary value is wrong, however reasonable it looks;",
    "- every value the Details do give is stated in full where it belongs, never replaced by {{blank}}.",
    c.cure
      ? `- ${c.cure.instruction}`
      : `- This article allows no item to be replaced by a reference to another act: state every item in the contract itself.`,
  ].join("\n")
}

/** The user prompt for the one redraft: the original request, the draft, and the items it omits. */
export function buildRedraftPrompt(
  userPrompt: string,
  previousDocument: ContractDocument,
  c: Checklist,
  missing: string[],
  unverified: string[] = [],
): string {
  const items = c.items.filter((i) => missing.includes(i.id))
  const invented = c.items.filter((i) => unverified.includes(i.id))
  return [
    userPrompt,
    "",
    "Your previous contract was:",
    JSON.stringify(previousDocument).slice(0, 20000),
    "",
    ...(items.length
      ? [
          `It omits these items that ${c.actLabel}, ${c.articleLabel} requires:`,
          "(A reference to another act in place of an item that does not allow one, or one that names less than the item requires, counts as omitting it: replace that sentence, do not keep it.)",
          ...items.map((i) => draftItemLine(i, c)),
          "",
        ]
      : []),
    ...(invented.length
      ? [
          "For these items it states a value that is not in the details given above. Replace each such value with {{blank}}, unless the value is in the details:",
          ...invented.map((i) => draftItemLine(i, c)),
          "",
        ]
      : []),
    "Return the complete contract as the same JSON object. Add each omitted item where it belongs (write {{blank}} where its value is not given) and keep everything else.",
  ].join("\n")
}

/* ------------------------------------------------------------------ */
/* The report and the program's decision                               */
/* ------------------------------------------------------------------ */

/** The draft's text, as the report call quotes from and the program checks against. */
export function draftText(d: ContractDocument): string {
  const lines: string[] = [d.title]
  for (const p of d.parties ?? []) {
    lines.push([p.role, p.name, p.address, ...(p.identifiers ?? [])].filter(Boolean).join(", "))
  }
  if (d.recital) lines.push(d.recital)
  for (const a of d.articles ?? []) {
    lines.push(`${a.number}. ${a.rubrika}`, a.body)
  }
  if (d.closing) lines.push(d.closing)
  return lines.join("\n")
}

export const CHECKLIST_REPORT_SYSTEM_PROMPT = [
  "You check an employment contract against a list of items the law requires it to contain. You report what the contract's text says; you do not judge whether it is lawful.",
  "Return ONE JSON object and nothing else:",
  `{ "term": { "kind": "fixed" | "indefinite" | "unclear", "quote": string },`,
  `  "items": [ { "id": string, "status": "stated" | "blank" | "by_reference" | "absent", "quote": string,`,
  `               "reference": { "kind": "law" | "collective_agreement" | "employer_act" | "other", "names": "act" | "article" | "none" } | null } ] }`,
  "RULES:",
  "- One entry per item id in the list, in the list's order. Several ids can be parts of one article point: judge each part on its own.",
  "- A part is stated only if the clause gives that part's own value. A clause that merely names the part (e.g. \"the coefficient, base pay and pay date amount to X\") states only the parts X is the value of.",
  "- A clause that only says the item is met, fulfilled, applies or will be set, without giving its value (e.g. \"the employee meets the required qualifications\"), does not carry the item: report it \"absent\".",
  "- \"quote\": copy, character for character, the sentence or clause of the CONTRACT that carries the item. No ellipsis, no paraphrase, no translation, no text from the item list. Empty string when absent.",
  "- \"stated\": the clause gives the item's value; {{date:…}}, {{amount:…}} and {{courtVenue}} are values the user gave, so a clause with them is stated. \"blank\": the clause carries the item but its value is the placeholder {{blank}}. \"by_reference\": instead of the value, the clause refers to another act for it. \"absent\": no clause carries the item.",
  "- \"reference\" only with by_reference, otherwise null: the kind of act referred to (\"employer_act\" = the employer's work rulebook or other general act; where the clause refers to several kinds joined by \"or\", the first of them), and whether the clause names that act (\"act\"), names a specific article or provision of it (\"article\", also when the article number is {{blank}}), or neither (\"none\", e.g. \"in accordance with the law\").",
  "- \"term\": whether the contract is concluded for a fixed or an indefinite period, with the clause that says so.",
  "- Parties: for an item about a party's name, seat or residence, where the articles only refer to the parties given at the head of the contract (e.g. \"stated in the introduction\"), quote that party's entry from the head of the contract (the line with its role, name and address) and report it stated. For any other item, never quote the head of the contract.",
].join("\n")

export function buildChecklistReportUserPrompt(c: Checklist, text: string): string {
  return [`ITEMS (${c.actLabel}, ${c.articleLabel}):`, ...c.items.map(itemLine), "", "CONTRACT:", text].join("\n")
}

/**
 * "unverified": the clause is there and states a value, but the value is neither a placeholder nor
 * one of the details the user typed — the model supplied it (seen live 2026-12-12: "puno radno vreme",
 * a job description nobody gave). Named to the lawyer to check; asked to be blanked in the redraft.
 */
export type ItemOutcome = "stated" | "blank" | "by_reference" | "missing" | "not_applicable" | "unverified"

export type ChecklistItemResult = {
  id: string
  point: string
  words: string
  curable: boolean
  outcome: ItemOutcome
  /** by_reference with the article number left {{blank}} for the lawyer. */
  articleToFill?: boolean
  /** unverified only: the contract's clause, so the lawyer sees the value to check. */
  quote?: string
}

export type ChecklistDecision = {
  items: ChecklistItemResult[]
  missing: string[]
  unverified: string[]
  term: "fixed" | "indefinite" | "unclear"
}

const PLACEHOLDER = /\{\{[^}]*\}\}/
const BLANK = /\{\{\s*blank\s*\}\}/i
/** An article pointer: čl., član, članom, članak, člen, and the Cyrillic члан. */
const ARTICLE_WORD = /(^|[^\p{L}])(čl|cl|чл)(an|en|ан)?\p{L}*\.?(?=[^\p{L}]|$)/iu

/**
 * True when the quote is in the folded text with letters on neither side of the match: a quote that
 * is only part of a word never counts. Needs two words or a placeholder; an ellipsis splits it into
 * parts, each of which must be found.
 */
export function quoteInText(quote: unknown, foldedText: string): boolean {
  if (typeof quote !== "string") return false
  const parts = quote.split(/\s*(?:…|\.\.\.)\s*/).map(foldForQuote).filter((p) => p.length > 0)
  if (!parts.length) return false
  return parts.every((p) => {
    if (p.split(" ").length < 2 && !PLACEHOLDER.test(p)) return false
    let from = 0
    for (;;) {
      const at = foldedText.indexOf(p, from)
      if (at < 0) return false
      const before = at === 0 ? "" : foldedText[at - 1]
      const after = foldedText[at + p.length] ?? ""
      if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return true
      from = at + 1
    }
  })
}

/** Words for the provenance check: Latin, lower case, and ijekavian folded to ekavian ("vrijeme" = "vreme"). */
const valueWords = (s: string): string[] =>
  (cyrillicToLatin(s.normalize("NFC")).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => w.replace(/ije/g, "e").replace(/je/g, "e"))

/** A word of the user's value against a word of the contract: digits and short words exactly, longer words by stem (case endings). */
function wordFromValue(v: string, w: string): boolean {
  if (/^\p{N}+$/u.test(v) || v.length <= 4) return w === v
  const stem = v.slice(0, Math.max(4, v.length - 2))
  return w.startsWith(stem) && w.length <= v.length + 4
}

/**
 * True when a stated clause carries a placeholder or one of the user's own values: every word (3+
 * letters, or a number) of one given value appears in the clause, allowing case endings
 * ("Komercijalista" → "komercijaliste") and Cyrillic for Latin. This compares the user's own entries,
 * not legal prose, and only decides whether a stated value came from them.
 */
export function valueFromDetails(quote: string, given: string[]): boolean {
  if (PLACEHOLDER.test(quote)) return true
  const words = valueWords(quote)
  return given.some((g) => {
    const vw = valueWords(g).filter((w) => w.length >= 3 || /^\p{N}+$/u.test(w))
    return vw.length > 0 && vw.every((v) => words.some((w) => wordFromValue(v, w)))
  })
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)

/**
 * The program decides each item from the model's report and the draft; the model's verdict is not read.
 * With `given` (the details the user typed), a stated value that is neither a placeholder nor one of
 * them is "unverified".
 */
export function decideChecklist(report: unknown, c: Checklist, draft: ContractDocument, given?: string[]): ChecklistDecision {
  const folded = foldForQuote(draftText(draft))
  // The contract without its head (title and parties): where every non-party item must be found.
  const foldedBody = foldForQuote(draftText({ ...draft, title: "", parties: [] }))
  const r = isObj(report) ? report : {}
  const termRaw = isObj(r.term) ? r.term : {}
  const term: ChecklistDecision["term"] =
    (termRaw.kind === "fixed" || termRaw.kind === "indefinite") && quoteInText(termRaw.quote, folded) ? termRaw.kind : "unclear"
  const reported = new Map<string, Record<string, unknown>>()
  for (const e of Array.isArray(r.items) ? r.items : []) {
    if (isObj(e) && typeof e.id === "string" && !reported.has(e.id)) reported.set(e.id, e)
  }

  const items = c.items.map((i): ChecklistItemResult => {
    const base = { id: i.id, point: i.point, words: i.words, curable: i.curable }
    if ((i.appliesWhen === "fixed_term" && term === "indefinite") || (i.appliesWhen === "indefinite" && term === "fixed")) {
      return { ...base, outcome: "not_applicable" }
    }
    const e = reported.get(i.id)
    if (!e || !quoteInText(e.quote, folded)) return { ...base, outcome: "missing" }
    // Found only in the head of the contract: that carries the parties' names and addresses and
    // nothing else, so it counts for a party item only (and then still needs the user's value).
    if (!PARTY_ITEM_IDS.has(i.id) && !quoteInText(e.quote, foldedBody)) return { ...base, outcome: "missing" }
    const quote = e.quote as string
    // Stated or blank is the program's call, from the quote: the model labels any placeholder "blank",
    // but {{date:…}} and {{amount:…}} are the user's values. Only {{blank}} is a line to fill in.
    if (e.status === "stated" || e.status === "blank") {
      if (BLANK.test(quote)) return { ...base, outcome: "blank" }
      if (given && !valueFromDetails(quote, given)) return { ...base, outcome: "unverified", quote }
      return { ...base, outcome: "stated" }
    }
    if (e.status === "by_reference") {
      const ref = isObj(e.reference) ? e.reference : {}
      const kindOk = c.cure !== null && c.cure.kinds.includes(ref.kind as ReferenceKind)
      const names = ref.names === "article" ? 2 : ref.names === "act" ? 1 : 0
      const needed = c.cure?.mustName === "article" ? 2 : c.cure?.mustName === "act" ? 1 : 0
      if (i.curable && kindOk && names >= needed) {
        return BLANK.test(quote) ? { ...base, outcome: "by_reference", articleToFill: true } : { ...base, outcome: "by_reference" }
      }
      // An item whose own words name the act (Brčko l): "…utvrđene su općim aktom poslodavca: {{blank}}"
      // is the item with its value left to fill in. A blank article number ("članom {{blank}}") is
      // still a reference, which this item does not allow.
      if (i.namesAct && BLANK.test(quote) && !ARTICLE_WORD.test(quote)) return { ...base, outcome: "blank" }
      return { ...base, outcome: "missing" }
    }
    return { ...base, outcome: "missing" }
  })
  return {
    items,
    missing: items.filter((x) => x.outcome === "missing").map((x) => x.id),
    unverified: items.filter((x) => x.outcome === "unverified").map((x) => x.id),
    term,
  }
}

/** What the response carries for the wizard's panel. */
export type ContractChecklistResult = {
  jurisdiction: string
  actLabel: string
  articleLabel: string
  /** null: the article allows no cure. */
  cure: { where: string; points: string[]; mustName: "kind" | "act" | "article" } | null
  /** false: the report could not be read; nothing was decided. */
  checked: boolean
  redrafted: boolean
  /**
   * The first draft was flagged and its redraft was not used. "unfinished": never started, cut off,
   * unusable, or never checked, so generating again may help. "not_better": it was checked and had
   * more flagged items than the first draft.
   */
  redraftDropped: null | "unfinished" | "not_better"
  items: ChecklistItemResult[]
  missing: string[]
  /** Stated values that are not in the user's details: for the lawyer to check. */
  unverified: string[]
}

export function checklistResult(
  c: Checklist,
  decision: ChecklistDecision | null,
  redrafted: boolean,
  redraftDropped: ContractChecklistResult["redraftDropped"] = null,
): ContractChecklistResult {
  return {
    jurisdiction: c.jurisdiction,
    actLabel: c.actLabel,
    articleLabel: c.articleLabel,
    cure: c.cure ? { where: c.cure.where, points: c.items.filter((i) => i.curable).map((i) => i.point), mustName: c.cure.mustName } : null,
    checked: decision !== null,
    redrafted,
    redraftDropped,
    items: decision?.items ?? [],
    missing: decision?.missing ?? [],
    unverified: decision?.unverified ?? [],
  }
}
