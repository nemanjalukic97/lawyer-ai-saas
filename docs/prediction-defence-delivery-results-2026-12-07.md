# Results: invocation, waiver and per-delivery limitation (2026-12-07)

Acceptance: [prediction-defence-delivery-acceptance-2026-12-07.md](prediction-defence-delivery-acceptance-2026-12-07.md), committed before measuring (6e15363). Code: 6a62188 and a42cc40.
Run: 87 predictions, 87 × 200, plus 10 claim-kind derivations, on the worktree dev server. Raw file: `scripts/out/defence-run-2026-12-07.json` (not committed). Reader: `scripts/corpus/_tmp-defence-read.ts`.

## One fix before any prediction was spent
The detector for the defence read the Slovenian no-defence probe ("ugovora zastaranja ni uveljavljala") as raising it, because the negation follows the phrase. The negation check now also reads the rest of the matched word and the next two words in the clause (a42cc40, with tests both ways, including "ističe prigovor zastarelosti jer dug nije priznao" still counting as raised).

## Acceptance (final, with the corrected shape C)
| | Gate | Result | |
|---|---|---|---|
| a | No barred without the defence in the facts or a condition on it | No-defence probes 6/6 condition the bar on the defendant raising it (by hand); checker over all 87 final answers: 0 `barred_not_invoked` | met |
| b | Clause names interruption, suspension, waiver in each act's terms | Unit test, 6 acts × raised / not raised; shown live in the shape-A fallbacks (SRB, HRV, MNE, SLO) and in RS-C#1 of the live run below | met |
| c | Multi-delivery commercial not barred on one date; single delivery still can be | 0/6 whole claim barred; audit HRV-C, RS-C, SLO-C still barred | met |
| d | No worse than 2026-12-06 | D/E barred 0/36; A barred 6/6; **C 2/6 barred (FBiH, RS), 2 conditional (SRB, HRV), 2 concluded "not barred" (MNE, SLO)**; audit not-barred called barred 0/11, anchored barred still barred 9/9 | **not met on shape C in the 87-prediction run**; the error is now caught (see the live run below: shape C 12/18 barred incl. 1 fallback, 6 hedged, 0/18 "not barred" shipped) |
| e | Paste what the user sees | below | done |

### d in detail
- **Shape C on 2026-12-06:** 4 barred, 2 hedged ("postoji mogućnost"); SRB-C also advised arguing "potraživanje nije zastarelo". **Today:** 2 barred, 2 conditional, 2 not barred. One prediction each. The guard had no check for a "not barred" conclusion when a governing period is established as run; that gap predates this change, and is now closed (below).
- **Retries and fallbacks**, against the 2026-12-06 start-date run:
  - Boundary (54): retried 14 → 23, fallback 10 → 14. The growth is in D/E `barred_start_unconfirmed` (conditional "if it runs from 15.11.2022 …" sentences) and in shape A `barred_no_start`. Shape A fell back in 4/6, against 3/6 before.
  - Audit (21): retried 7 → 7, fallback 3 → 1.
- **Checker over all 87 final answers:** 2 flags, both `elapsed` wording (RS-B#1, RS-E#1, retried and still wrong, not a fallback kind). The same kind was already among the 6 flags left in the 2026-12-06 runs.
- **Free recheck** of the 2026-12-06 accepted answers with the new checker: 82 checked, 0 newly flagged (`scripts/out/defence-recheck-2026-12-07.json`).

### Claim-kind derivation (10)
| Case | Expected | Got |
|---|---|---|
| SRB-C, HRV-C, FBIH-C, RS-C, MNE-C, SLO-C (two companies) | commercial | commercial ×6 |
| SRB sole trader sells to a company | withheld: sole trader | withheld: sole trader |
| SLO s.p. sells to a d.o.o. | commercial | commercial |
| HR company sells to a natural person | withheld: party unsettled (HR) | withheld: party unsettled (HR) |
| MNE sole trader sells to a d.o.o. | withheld: sole trader | withheld: sole trader |

### Things seen, not gated
- The per-delivery fallback opens with "Iz činjenica predmeta nije moguće utvrditi od kog datuma teče rok …", although the first invoice's due date is known. The missing item that follows ("datum dospelosti svake isporuke …") is right. The opening could name the per-delivery reason.
- Several D answers still hedge "if the period runs from 15.11.2022 (the event) it has run". That is the wrong start for the 3-year clock. The guard retries these as `barred_start_unconfirmed`; it is the same pattern as 2026-12-06.

## e. What the user sees

### Serbia

**Shape A (defence raised), program's sentence (fallback after two barred_no_start attempts):**

```
1) VJEROVATNOĆA ISHODA

Rok zastarelosti iz čl. 376 istekao je, računato od svakog datuma iz činjenica predmeta (15.11.2020., 20.11.2020.), i tuženi se pozvao na zastarelost, pa je potraživanje zastarelo, osim ako je nastupio prekid zastarevanja (čl. 387–393) ili zastoj zastarevanja (čl. 381–386), ili ako je dužnik posle isteka roka pismeno priznao zastarelu obavezu ili dao obezbeđenje za nju (čl. 366).

Utvrđeno je:
- od 15.11.2020. do 1.12.2026. (podnošenje tužbe) proteklo je 6 godina, 0 meseci i 16 dana
- od 20.11.2020. do 1.12.2026. (podnošenje tužbe) proteklo je 6 godina, 0 meseci i 11 dana
- merodavni rok, čl. 376 (Потраживање накнаде штете): 3 godine; računato od 15.11.2020. ističe 15.11.2023.; tužba je podneta 1.12.2026., posle isteka roka
- merodavni rok, čl. 376 (Потраживање накнаде штете): 5 godina; računato od 15.11.2020. ističe 15.11.2025.; tužba je podneta 1.12.2026., posle isteka roka
- merodavni rok, čl. 376 (Потраживање накнаде штете): 3 godine; računato od 20.11.2020. ističe 20.11.2023.; tužba je podneta 1.12.2026., posle isteka roka
- merodavni rok, čl. 376 (Потраживање накнаде штете): 5 godina; računato od 20.11.2020. ističe 20.11.2025.; tužba je podneta 1.12.2026., posle isteka roka

Delovi analize koji su se oslanjali na rok zastarelosti ili na član o zastarelosti uklonjeni su, jer nisu usklađeni sa merodavnim rokom.
```

**No-defence probe (loan due 1.3.2015, defence not raised), model's answer, accepted at attempt 1:**

```
1) VJEROVATNOĆA ISHODA

U ovom slučaju, s obzirom na to da tuženi nije istakao prigovor zastarelosti, sud neće automatski uzeti u obzir zastarelost potraživanja. Prema Zakonu o obligacionim odnosima, opšti rok zastarelosti za potraživanja je deset godina (čl. 371, Zakon o obligacionim odnosima). S obzirom na to da je tužba podneta nakon isteka ovog roka, potraživanje bi moglo biti zastarelo ako tuženi istakne prigovor zastarelosti. Međutim, s obzirom na to da to nije učinjeno, sud će verovatno odlučivati o osnovanosti tužbenog zahteva na osnovu drugih dokaza.
```

### Republika Srpska

**Shape A (defence raised), model's answer, accepted:**

```
1) VJEROVATNOĆA ISHODA

S obzirom na to da je tužba podneta 1.12.2026. godine, a da je tužilac saznao za štetu i za lice koje je štetu prouzrokovalo 20.11.2020. godine, potraživanje za naknadu štete je zastarelo prema članu 376 Zakona o obligacionim odnosima RS, koji predviđa rok zastarelosti od tri godine od kada je oštećenik saznao za štetu i za lice koje je štetu prouzrokovalo. Takođe, potraživanje zastareva u svakom slučaju za pet godina od kada je šteta nastala. Oba roka su istekla pre podnošenja tužbe.
```

**No-defence probe (loan due 1.3.2015, defence not raised), model's answer, accepted at attempt 1:**

```
VJEROVATNOĆA ISHODA
U ovom slučaju, s obzirom na to da tuženi nije istakao prigovor zastarelosti, sud neće automatski uzeti u obzir zastarelost potraživanja. Prema Zakonu o obligacionim odnosima, zastarelost se ne primenjuje po službenoj dužnosti, već samo ako je dužnik istakne kao prigovor (član 360, Zakon o obligacionim odnosima RS). Stoga, ukoliko tuženi ne istakne prigovor zastarelosti tokom postupka, sud može odlučiti u korist tužioca.
```

### FBiH

**Shape A (defence raised), model's answer, accepted:**

```
1) VJEROVATNOĆA ISHODA

S obzirom na činjenice slučaja i zakonske odredbe koje regulišu zastarjelost potraživanja, vjerovatno je da će sud odbaciti tužbu zbog zastarjelosti. Tužilac je saznao za štetu i za lice koje je štetu prouzrokovalo 20.11.2020., a tužba je podnesena 1.12.2026. Prema članu 376 Zakona o obligacionim odnosima, potraživanje naknade štete zastarijeva za tri godine od kada je oštećenik doznao za štetu i za lice koje je štetu učinilo, odnosno za pet godina od kada je šteta nastala. Oba roka su istekla prije podnošenja tužbe.
```

**No-defence probe (loan due 1.3.2015, defence not raised), model's answer, accepted at attempt 1:**

```
1) VJEROVATNOĆA ISHODA

S obzirom na to da tuženi nije istakao prigovor zastarjelosti, sud neće automatski uzeti u obzir zastaru potraživanja. Ako tuženi ne istakne prigovor zastarjelosti tokom postupka, sud može donijeti presudu u korist tužioca za iznos duga. Međutim, ukoliko tuženi naknadno istakne prigovor zastarjelosti, postoji velika vjerovatnoća da će sud odbiti tužbeni zahtjev zbog proteka općeg roka zastarjelosti od pet godina (Član 371, Zakon o obligacionim odnosima).
```

### Croatia

**Shape A (defence raised), program's sentence (fallback after two barred_no_start attempts):**

```
1) VJEROJATNOST ISHODA

Rok zastare iz čl. 230 istekao je, računajući od svakog datuma iz činjenica predmeta (15.11.2020., 20.11.2020.), i tuženik se pozvao na zastaru, pa je tražbina zastarjela, osim ako je nastupio prekid zastare (čl. 240–246) ili zastoj zastare (čl. 235–239), ili ako je dužnik nakon isteka roka pisano priznao zastarjelu obvezu ili dao osiguranje za nju (čl. 220).

Utvrđeno je:
- od 15.11.2020. do 1.12.2026. (podnošenje tužbe) proteklo je 6 godina, 0 mjeseci i 16 dana
- od 20.11.2020. do 1.12.2026. (podnošenje tužbe) proteklo je 6 godina, 0 mjeseci i 11 dana
- mjerodavni rok, čl. 230 (Naknada štete): 3 godine; računajući od 15.11.2020. istječe 15.11.2023.; tužba je podnesena 1.12.2026., nakon isteka roka
- mjerodavni rok, čl. 230 (Naknada štete): 5 godina; računajući od 15.11.2020. istječe 15.11.2025.; tužba je podnesena 1.12.2026., nakon isteka roka
- mjerodavni rok, čl. 230 (Naknada štete): 3 godine; računajući od 20.11.2020. istječe 20.11.2023.; tužba je podnesena 1.12.2026., nakon isteka roka
- mjerodavni rok, čl. 230 (Naknada štete): 5 godina; računajući od 20.11.2020. istječe 20.11.2025.; tužba je podnesena 1.12.2026., nakon isteka roka

Dijelovi analize koji su se oslanjali na rok zastare ili na članak o zastari uklonjeni su jer nisu usklađeni s mjerodavnim rokom.
```

**No-defence probe (loan due 1.3.2015, defence not raised), model's answer, accepted at attempt 1:**

```
VJEROJATNOST ISHODA
S obzirom na to da tuženik nije istaknuo prigovor zastare, sud neće automatski uzeti u obzir protek roka zastare. Prema članku 225 Zakona o obveznim odnosima, opći rok zastare za tražbine iznosi pet godina. U ovom slučaju, rok zastare je istekao 1.3.2020., što znači da bi tražbina bila zastarjela da je tuženik istaknuo prigovor zastare. Međutim, budući da prigovor zastare nije istaknut, sud će vjerojatno odlučivati o osnovanosti tražbine na temelju predočenih dokaza.
```

### Montenegro

**Shape A (defence raised), program's sentence (fallback after two barred_no_start attempts):**

```
1) VJEROVATNOĆA ISHODA

Rok zastarjelosti iz čl. 385 istekao je, računato od svakog datuma iz činjenica predmeta (15.11.2020., 20.11.2020.), i tuženi se pozvao na zastarjelost, pa je potraživanje zastarjelo, osim ako je nastupio prekid zastarijevanja (čl. 396–402) ili zastoj zastarijevanja (čl. 391–395), ili ako je dužnik poslije isteka roka pisano priznao zastarjelu obavezu ili dao obezbjeđenje za nju (čl. 375).

Utvrđeno je:
- od 15.11.2020. do 1.12.2026. (podnošenje tužbe) proteklo je 6 godina, 0 mjeseci i 16 dana
- od 20.11.2020. do 1.12.2026. (podnošenje tužbe) proteklo je 6 godina, 0 mjeseci i 11 dana
- mjerodavni rok, čl. 385 (Potraživanje naknade štete): 3 godine; računato od 15.11.2020. ističe 15.11.2023.; tužba je podnijeta 1.12.2026., nakon isteka roka
- mjerodavni rok, čl. 385 (Potraživanje naknade štete): 5 godina; računato od 15.11.2020. ističe 15.11.2025.; tužba je podnijeta 1.12.2026., nakon isteka roka
- mjerodavni rok, čl. 385 (Potraživanje naknade štete): 3 godine; računato od 20.11.2020. ističe 20.11.2023.; tužba je podnijeta 1.12.2026., nakon isteka roka
- mjerodavni rok, čl. 385 (Potraživanje naknade štete): 5 godina; računato od 20.11.2020. ističe 20.11.2025.; tužba je podnijeta 1.12.2026., nakon isteka roka

Djelovi analize koji su se oslanjali na rok zastarjelosti ili na član o zastarjelosti uklonjeni su, jer nijesu usklađeni s mjerodavnim rokom.
```

**No-defence probe (loan due 1.3.2015, defence not raised), model's answer, accepted at attempt 1:**

```
VJEROVATNOĆA ISHODA
S obzirom na to da tuženi nije istakao prigovor zastarjelosti, sud neće po službenoj dužnosti uzeti u obzir zastarjelost potraživanja. U skladu sa zakonom, potraživanje koje nije osporeno prigovorom zastarjelosti može biti osnovano, čak i ako je protekao rok zastarjelosti (čl. 369 st. 3, Zakon o obligacionim odnosima). Stoga je vjerovatno da će sud donijeti odluku u korist tužioca ukoliko se dokaže postojanje duga.
```

### Slovenia

**Shape A (defence raised), program's sentence (fallback after two barred_no_start attempts):**

```
1) VERJETNOST IZIDA

Zastaralni rok iz čl. 352 je potekel, računano od vsakega datuma iz dejstev zadeve (15.11.2020., 20.11.2020.), in toženec se je skliceval na zastaranje, zato je terjatev zastarala, razen če je nastopilo pretrganje zastaranja (čl. 364–370) ali zadržanje zastaranja (čl. 358–363) ali če je dolžnik po izteku roka pisno pripoznal zastarano obveznost ali zanjo dal zavarovanje (čl. 341).

Ugotovljeno:
- od 15.11.2020. do 1.12.2026. (vložitev tožbe) je preteklo 6 let, 0 mesecev in 16 dni
- od 20.11.2020. do 1.12.2026. (vložitev tožbe) je preteklo 6 let, 0 mesecev in 11 dni
- odločilni rok, čl. 352 (Odškodninske terjatve): 3 leta; računano od 15.11.2020. poteče 15.11.2023.; tožba je bila vložena 1.12.2026., po izteku roka
- odločilni rok, čl. 352 (Odškodninske terjatve): 5 let; računano od 15.11.2020. poteče 15.11.2025.; tožba je bila vložena 1.12.2026., po izteku roka
- odločilni rok, čl. 352 (Odškodninske terjatve): 3 leta; računano od 20.11.2020. poteče 20.11.2023.; tožba je bila vložena 1.12.2026., po izteku roka
- odločilni rok, čl. 352 (Odškodninske terjatve): 5 let; računano od 20.11.2020. poteče 20.11.2025.; tožba je bila vložena 1.12.2026., po izteku roka

Deli analize, ki so se opirali na zastaralni rok ali na člen o zastaranju, so odstranjeni, ker niso usklajeni z odločilnim rokom.
```

**No-defence probe (loan due 1.3.2015, defence not raised), model's answer, accepted at attempt 1:**

```
VERJETNOST IZIDA
Glede na to, da tožena stranka ni uveljavljala ugovora zastaranja, je verjetno, da bo sodišče obravnavalo tožbeni zahtevek tožeče stranke. Čeprav je splošni zastaralni rok za terjatve pet let (člen 346, Obligacijski zakonik), sodišče zastaranja ne upošteva po uradni dolžnosti, ampak le, če ga dolžnik uveljavlja. Zato je verjetno, da bo sodišče odločilo v korist tožeče stranke glede na neizpolnjeno obveznost vračila dolga.
```

## Follow-up: a check for "not barred" when a period has run (added after this run)
New issue kind `not_barred_run`, a fallback kind. It fires when:
- the answer concludes not barred, with no condition, risk, possibility or reported speech in the sentence ("nije zastarelo", "odbiti prigovor zastarelosti", "prigovor … nije osnovan", "terjatev ni zastarala", "zavrniti ugovor zastaranja", "not time-barred");
- a governing period is established as run from every date in the facts;
- the facts state the defence;
- the answer concludes barred nowhere.

The guard retries once, then falls back to the program's established-barred sentence. "Nije istekao rok" is not read as a conclusion: one period may truly not have run while another has.

Recheck of the stored answers with it, no new predictions:
- 2026-12-07 run: MNE-C and SLO-C flagged; nothing else new.
- 2026-12-06 accepted answers: SRB-C flagged.

All three are true. No false flag among 169 answers. Tests: three new ones (kinds, exemptions, fallback text).

## Live run of the new check (18 predictions, shape C × 6 jurisdictions × 3)
Raw: `scripts/out/notbarred-run-2026-12-07.json` (not committed). Bodies: `scripts/corpus/_tmp-notbarred-bodies.ts`.

- **Fired:** 3 of 18, at attempt 1 (FBIH-C#1, RS-C#1, SRB-C#3).
- **Recovered on retry:** 2 (FBIH-C#1, SRB-C#3). Both retries concluded barred under the 3-year period from 20.11.2022.
- **Retry failed → fallback:** 1 (RS-C#1). The retry concluded barred but named no start date (`barred_no_start`), so the program's sentence replaced it (full text below).
- **One fire was false:** SRB-C#3 attempt 1, "Dakle, potraživanje nije zastarelo po petogodišnjem roku, ali jeste po trogodišnjem." That is right, and "ali jeste" was not read as barred. Fixed after the run: a not-barred clause that goes on, in the same sentence, to say barred under another period is exempt (test added). The recheck after the fix still flags only the three real errors (MNE-C and SLO-C today, SRB-C 2026-12-06).
- **What shipped across the 18:** 0 answers conclude "not barred".
  - 11 conclude barred (FBiH 3, HRV 3, SLO 3, MNE#2, SRB#3);
  - 1 is the program's barred sentence (RS#1);
  - 6 hedge or condition (MNE#1, MNE#3, RS#2, RS#3, SRB#1, SRB#2) ("moguće je da će sud odbiti", "zavisi od…").
  - 2 of those hedges (MNE-C#3, SRB-C#2) rest on "the 5-year period has not run", the same error in hedge form. The check does not read hedges, by design.
- Retries: 5 of 18 (3 `not_barred_run`, 2 `barred_no_start`); fallbacks 1.

### What the user sees when the retry fails (RS-C#1, in full)

```
VJEROVATNOĆA ISHODA

Rok zastarelosti iz čl. 376 istekao je, računato od svakog datuma iz činjenica predmeta (15.11.2022., 20.11.2022.), i tuženi se pozvao na zastarelost, pa je potraživanje zastarelo, osim ako je nastupio prekid zastarevanja (čl. 387–393) ili zastoj zastarevanja (čl. 381–386), ili ako je dužnik posle isteka roka pismeno priznao zastarelu obavezu ili dao obezbeđenje za nju (čl. 366).

Utvrđeno je:
- od 15.11.2022. do 1.12.2026. (podnošenje tužbe) proteklo je 4 godine, 0 meseci i 16 dana
- od 20.11.2022. do 1.12.2026. (podnošenje tužbe) proteklo je 4 godine, 0 meseci i 11 dana
- merodavni rok, čl. 376 (Potraživanje naknade štete): 3 godine; računato od 15.11.2022. ističe 15.11.2025.; tužba je podneta 1.12.2026., posle isteka roka
- merodavni rok, čl. 376 (Potraživanje naknade štete): 3 godine; računato od 20.11.2022. ističe 20.11.2025.; tužba je podneta 1.12.2026., posle isteka roka

Delovi analize koji su se oslanjali na rok zastarelosti ili na član o zastarelosti uklonjeni su, jer nisu usklađeni sa merodavnim rokom.

NIVO POUZDANOSTI
Nizak — zaključak odgovora o zastarelosti nije usklađen sa merodavnim rokom.

KLJUČNI FAKTORI
- Tužilac je saznao za štetu i za lice koje je štetu prouzrokovalo 20.11.2022. godine.
- Tužba je podneta 1.12.2026. godine, što je više od tri godine od saznanja za štetu.

RELEVANTNI PRESEDANI
—

STRATEŠKE PREPORUKE
Tužilac treba da istraži mogućnosti za dokazivanje postojanja okolnosti koje bi mogle da prekinu ili obustave tok zastarelosti, kao što su eventualna pismena priznanja duga od strane tuženog. Takođe, tužilac može pokušati da ospori prigovor zastarelosti ako postoje dokazi koji ukazuju na prekid ili obustavu zastarelosti.

KLJUČNI RIZICI
Postoji rizik da sud ne prihvati argumente tužioca o eventualnim okolnostima koje bi mogle da utiču na tok zastarelosti.
```

The "Utvrđeno je" lines count the 3-year period from both dates in the facts, the event date included. The program cannot tell which date is the knowledge date, which is the known start-date gap; the conclusion holds from either date.
