import type { ArticleRange } from "./legalRag"

/**
 * Contract anchor: which act and article range governs each contract type in each jurisdiction.
 *
 * The wizard's retrieval is restricted to these ranges (match_legal_articles_in_ranges) and the
 * query is the type as the act names it. Measured 2026-12-08 on the retrieval path: governing
 * article first in 15 of 30 pairs and returned in 29 (today: 1 and 4).
 *
 * RESTRICT, DO NOT FETCH: the ranges limit which rows the existing search can return (same
 * ranking, same k). The chapter is never put into the prompt whole.
 *
 * Names are exact law_name_local. Ranges compare the article's leading integer, so lettered
 * articles (FBiH ZR 20a) are inside. `to: null` = to the end of the act.
 * `name` is the nominative of the stored definition article or chapter heading, in the act's script.
 *
 * Read against the stored text (scripts/corpus/_tmp-contract-*.ts):
 *   - obligations-act ranges start at the "Ugovorom o …" / "S … pogodbo" definition article and
 *     end before the next chapter heading;
 *   - labour-act ranges are the contract-formation section;
 *   - NDA is the trade-secret act plus the obligations act's general part where the act is stored
 *     (SR, HR, SI); FBiH, RS and ME have no trade-secret act, so only the general part;
 *   - SI residential lease: OZ zakup plus SZ-1 VI (83–114; VII rent 115–120 is left out).
 *
 * Known, not fixed here:
 *   - FBiH, RS and SI store the obligations act twice; both copies are listed (as measured), and
 *     a second copy of the same article can take a place in the 14 returned.
 *   - The Croatian trade-secret act is stored as 21 excerpt windows: its rows arrive labelled
 *     EXCERPT and their article_num is a window ordinal.
 *
 * No entry (today's unrestricted search on the full prompt): Brčko service, sales, lease, nda
 * and partnership (no obligations act stored); partnership in SR, FBiH and RS (the 1978-based
 * obligations acts have no ortakluk chapter).
 */

export type ContractAnchorType = "employment" | "service" | "sales" | "lease" | "nda" | "partnership"

export type ContractAnchorEntry = {
  /** The retrieval query: the contract type as the act names it. */
  name: string
  ranges: ArticleRange[]
}

const SR = {
  ZR: "ЗАКОН о раду",
  ZOO: "ЗАКОН о облигационим односима",
  ZZPT: "ЗАКОН о заштити пословне тајне",
}
const HR = {
  ZR: "Zakon o radu",
  ZOO: "Zakon o obveznim odnosima",
  ZZNI: "Zakon o zaštiti neobjavljenih informacija s tržišnom vrijednosti",
}
const FB = {
  ZR: 'ZAKON O RADU("Sl. novine FBiH", br. 26/2016, 89/2018, 23/2020 - odluka US, 49/2021 - dr. zakon, 103/2021 - dr. zakon, 44/2022 i 39/2024)',
  ZOO_LEGALIST:
    "Zakon o obligacionim odnosima FBiH – neslužbeni prečišćeni tekst (“Službeni list SFRJ”, br. 29/78, 39/85, 46/85, 45/89 i 57/89; “Službeni list RBiH”, br. 2/92, 13/93 i 13/94)",
  ZOO_PARAGRAF:
    'ZAKON O OBLIGACIONIM ODNOSIMA("Sl. list SFRJ", br. 29/1978, 39/1985, 45/1989 - odluka USJ i 57/1989, "Sl. list RBiH", br. 2/1992, 13/1993 i 13/1994 i "Sl. novine FBiH", br. 29/2003 i 42/2011)',
}
const RS = {
  ZR: "Закон о раду",
  ZOO_LEGALIST:
    'Zakon o obligacionim odnosima RS – neslužbeni prečišćeni tekst ("Službeni list SFRJ", br. 29/78, 39/85, 46/85, 45/89 i 57/89; "Službeni glasnik RS", br. 17/93, 3/96 i 74/04)',
  ZOO_PARAGRAF: "ZAKON O OBLIGACIONIM ODNOSIMA",
}
const BD = { ZR: "ZAKON O RADU BRČKO DISTRIKTA BOSNE I HERCEGOVINE" }
const ME = { ZR: "ZAKON O RADU", ZOO: "ZAKON O OBLIGACIONIM ODNOSIMA" }
const SI = {
  ZDR: "Zakon o delovnih razmerjih (ZDR-1)",
  OZ: "Obligacijski zakonik (OZ)",
  OZ_UPB1: "Obligacijski zakonik (uradno prečiščeno besedilo) (OZ-UPB1)",
  SZ: "Stanovanjski zakon (SZ-1)",
  ZPOSS: "Zakon o poslovni skrivnosti (ZPosS)",
}

const r = (law: string, from: number, to: number | null): ArticleRange => ({ law, from, to })
const both = (a: string, b: string, from: number, to: number) => [r(a, from, to), r(b, from, to)]

export const CONTRACT_ANCHORS: Record<string, Partial<Record<ContractAnchorType, ContractAnchorEntry>>> = {
  serbia: {
    employment: { name: "уговор о раду", ranges: [r(SR.ZR, 24, 43)] },
    service: { name: "уговор о делу", ranges: [r(SR.ZOO, 600, 629)] },
    sales: { name: "уговор о продаји", ranges: [r(SR.ZOO, 454, 550)] },
    lease: { name: "уговор о закупу", ranges: [r(SR.ZOO, 567, 599)] },
    nda: { name: "пословна тајна", ranges: [r(SR.ZZPT, 1, null), r(SR.ZOO, 1, 452)] },
  },
  croatia: {
    employment: { name: "ugovor o radu", ranges: [r(HR.ZR, 10, 25)] },
    service: { name: "ugovor o djelu", ranges: [r(HR.ZOO, 590, 619)] },
    sales: { name: "ugovor o kupoprodaji", ranges: [r(HR.ZOO, 376, 473)] },
    lease: { name: "ugovor o najmu", ranges: [r(HR.ZOO, 550, 578)] },
    nda: { name: "poslovna tajna", ranges: [r(HR.ZZNI, 1, null), r(HR.ZOO, 1, 375)] },
    partnership: { name: "ugovor o ortaštvu", ranges: [r(HR.ZOO, 637, 660)] },
  },
  bih_fbih: {
    employment: { name: "ugovor o radu", ranges: [r(FB.ZR, 20, 34)] },
    service: { name: "ugovor o djelu", ranges: both(FB.ZOO_LEGALIST, FB.ZOO_PARAGRAF, 600, 629) },
    sales: { name: "ugovor o prodaji", ranges: both(FB.ZOO_LEGALIST, FB.ZOO_PARAGRAF, 454, 550) },
    lease: { name: "ugovor o zakupu", ranges: both(FB.ZOO_LEGALIST, FB.ZOO_PARAGRAF, 567, 599) },
    nda: { name: "poslovna tajna", ranges: both(FB.ZOO_LEGALIST, FB.ZOO_PARAGRAF, 1, 452) },
  },
  bih_rs: {
    employment: { name: "уговор о раду", ranges: [r(RS.ZR, 29, 42)] },
    service: { name: "ugovor o djelu", ranges: both(RS.ZOO_LEGALIST, RS.ZOO_PARAGRAF, 600, 629) },
    sales: { name: "ugovor o prodaji", ranges: both(RS.ZOO_LEGALIST, RS.ZOO_PARAGRAF, 454, 550) },
    lease: { name: "ugovor o zakupu", ranges: both(RS.ZOO_LEGALIST, RS.ZOO_PARAGRAF, 567, 599) },
    nda: { name: "poslovna tajna", ranges: both(RS.ZOO_LEGALIST, RS.ZOO_PARAGRAF, 1, 452) },
  },
  bih_brcko: {
    employment: { name: "ugovor o radu", ranges: [r(BD.ZR, 17, 33)] },
  },
  montenegro: {
    employment: { name: "ugovor o radu", ranges: [r(ME.ZR, 20, 39)] },
    service: { name: "ugovor o djelu", ranges: [r(ME.ZOO, 669, 697)] },
    sales: { name: "ugovor o prodaji", ranges: [r(ME.ZOO, 463, 560)] },
    // General zakup 595–627 and zakup stana 628–636.
    lease: { name: "ugovor o zakupu", ranges: [r(ME.ZOO, 595, 636)] },
    nda: { name: "poslovna tajna", ranges: [r(ME.ZOO, 1, 461)] },
    partnership: { name: "ugovor o ortakluku", ranges: [r(ME.ZOO, 716, 738)] },
  },
  slovenia: {
    employment: { name: "pogodba o zaposlitvi", ranges: [r(SI.ZDR, 11, 35)] },
    service: { name: "podjemna pogodba", ranges: both(SI.OZ, SI.OZ_UPB1, 619, 648) },
    sales: { name: "prodajna pogodba", ranges: both(SI.OZ, SI.OZ_UPB1, 435, 527) },
    lease: { name: "zakupna (najemna) pogodba", ranges: [...both(SI.OZ, SI.OZ_UPB1, 587, 618), r(SI.SZ, 83, 114)] },
    nda: { name: "poslovna skrivnost", ranges: [r(SI.ZPOSS, 1, null), ...both(SI.OZ, SI.OZ_UPB1, 1, 434)] },
    partnership: { name: "družbena pogodba", ranges: both(SI.OZ, SI.OZ_UPB1, 990, 1002) },
  },
}

export function contractAnchor(documentKey: string | null | undefined, jurisdiction: string | null | undefined): ContractAnchorEntry | null {
  if (!documentKey || !jurisdiction) return null
  const byType = CONTRACT_ANCHORS[jurisdiction]
  if (!byType || !Object.prototype.hasOwnProperty.call(byType, documentKey)) return null
  return byType[documentKey as ContractAnchorType] ?? null
}

export type ContractRetrievalPlan = {
  query: string
  restrictTo: ArticleRange[] | null
  anchored: boolean
}

/**
 * What the contract route retrieves with. Anchored: the local type name, inside the governing
 * ranges. Not anchored: today's call, unchanged (the full prompt, unrestricted).
 */
export function contractRetrievalPlan(
  documentKey: string | null | undefined,
  jurisdiction: string | null | undefined,
  userPrompt: string,
): ContractRetrievalPlan {
  const anchor = contractAnchor(documentKey, jurisdiction)
  if (!anchor) return { query: userPrompt, restrictTo: null, anchored: false }
  return { query: anchor.name, restrictTo: anchor.ranges, anchored: true }
}
