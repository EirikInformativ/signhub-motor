/**
 * Prisgrunnlag for fres med print. Maskintid og arbeidstid holdes hver for seg
 * og prises med hver sin sats (Eirik 26.11.2026). Alle satser er data, ingen
 * staar fast i koden: standardverdiene under er utgangspunktet til de ligger i
 * SignHub-databasen (maskiner, operasjoner, komponentvarer, volumtrapp).
 */
import type { FresJobb } from "./fres.ts";
import { fresTall, FOLIE_RULL_MM } from "./fres.ts";

export interface FresSatser {
  plateInnprisM2: number;        // komponentvaren, kr/m2
  maskinTimekost: number;        // fresen, kr/t selvkost (kost i innprisen)
  /** utpris for maskintid = kost x prisfaktor x (1 + paaslagMaskin). Satt slik at utprisen var uendret da kost ble innfort (Eirik 21.12.2026); oker kosten, oker utprisen likt. Mangler den: 1 */
  maskinPrisfaktor?: number;
  arbeidTimekost: number;        // produksjonstimepris (860300), kr/t
  paaslagPlate: number;          // 1.0 = 100 %
  paaslagRest: number;           // resten av platebredden
  paaslagMaskin: number;
  paaslagArbeid: number;
  oppstartMin: number;           // finne plate, fil, oppsett
  avslutningMin: number;         // tak: rydde, avfall, pakke, kvalitetssikre
  avslutningFastMin: number;     // fast del av avslutningen
  avslutningPerSkiltMin: number; // per ferdig skilt, opp til taket
  oppstartUt: number;            // utpris for hele oppstartsbolken (oppstart + avslutning)
  plateByttMin: number;
  appliseringOppstartMin: number;  // operasjon 7
  appliseringMinPerM2: number;
  haandteringMinPerObjekt: number;
  haandteringMinPerOA: number;     // per objekt og per cm/cm2
  betjeningAndel: number;          // andel av maskintiden som er arbeid
  tomgangFaktor: number;           // luftkutt, inn- og utkjoering
  senkMm: number;                  // verktoeyet senkes saa langt per bane
  senkMmPerS: number;              // senkehastighet (loeft er raskt og regnes ikke)
  falsMmPerS: number;
  printTrapp?: [number, number][];  // utgått 28.11.2026: utprisen regnes nå som i 110100 (print110100Ut)
  hullOppstartMin?: number;        // Summa, hel plate og klipp: hullene bores for haand (SignHub-operasjonen Hulling)
  hullMinPerHull?: number;
  avrundOppstartMin?: number;      // hel plate og klipp: hjørnene rundes for haand (SignHub-operasjonen Avrunding hjørner)
  avrundMinPerSkilt?: number;      // per skilt med fire hjørner
  bukkMinPerBukk?: number;         // bukking per linje per skilt (prislisten: 10 min for 2 sider)
  plateHentMin?: number;           // plateskilt paa Summa og hel plate: hente platen paa lager (Eirik 27.11.2026)
  renskjaeringMinPerM?: number;    // hel plate: renskjaere folien langs platekanten (SignHub-operasjonen Renskjaering)
  summaTimekost?: number;          // Summa kr/t: gjenanskaffelse + vedlikehold / timer
  coloradoKrPerM2?: number;        // Colorado kr per printet m2: timekost / m2 per time
  /** maskinkost for Summa og Colorado gaar bare i innprisen (Eirik 27.11.2026: spiser av DG, legges ikke paa utprisen) */
  summaMmPerS?: number;            // knivhastighet gjennom plate, ANSLAG
  klippOppstartMin?: number;       // SignHub-operasjonen Klipping: 5 min oppstart
  klippMinPerM?: number;           // og 1,5 min per meter kutt
  dgPlate1?: number;               // plateskilt: DG på rå innpris under dgPlate2Fra m² (Eirik 28.11.2026)
  dgPlate2Fra?: number; dgPlate2?: number;
  dgPlate3Fra?: number; dgPlate3?: number;
  dgMinOverhead?: number;          // gulv: DG på innpris med overhead blir aldri lavere enn dette (0 = aldri negativ)
  printMinM2: number;              // utgaatt 27.11.2026 (Eirik): print prises som platekapp, se printRull
  printRullMm?: number;            // rullbredden folien kjoepes i (3165-215: 1370)
  /** rullbreddene for printfolien med printbar bredde. Velges den som gir lavest kostnad (Eirik 27.11.2026:
   *  3165 finnes i 1050, 1372 og 1520). SKAL OVER I KOMPONENTVARENE I SIGNHUB: hvilke folier som finnes i hvilke bredder. */
  printRuller?: { rull: number; maks: number }[];
  /** rest av rullbredden: bare folie og laminat (ingen blekk, ingen operasjoner). 3165 M 33,07 + 215 45,44 (SignHub 27.11) */
  printRestInnprisM2?: number;
  printMaksMm?: number;            // printbar bredde (1300)
  printInnprisM2: number;          // utgått 28.11.2026: innprisen regnes nå som i 110100 (print110100Inn)
  /** print-kalkulatoren 110100 i SignHub (calculatePrint), lest 28.11.2026: folie og laminat per m², blekk per m², og
   *  operasjonene med oppstart + minutter per m² til produksjonstimeprisen (860300). Regnes på HELE printjobben, så
   *  oppstarten fordeles på alle m² (Eirik 28.11.2026: 100 skilt på 3 m² er 300 m² folie på én jobb). */
  print110100?: { folieM2: number; laminatM2: number; blekkM2: number; minM2: number; lamMaskinMin: number; lamManuellMin: number; lamManuellPerM2: number; lamManuellMaksLm: number; rulleOppMin: number; rulleOppPerM2: number; summaThruMin: number; summaThruPerM2: number; trapp?: [number, number][]; matK?: number; matGulv?: number };
  folieInnprisM2: number;          // innfarget folie over platen ved sarg uten print (751-010)
  paaslagFolie: number;
  oppstartPrintUt: number;         // 270100
  oppstartPrintInn: number;
  overhead: number;                // bare til DG
  skjotGrenseKr?: number;          // et element skjoetes bare naar det sparer mer enn dette i innpris
  lagOppstartMin?: number;         // lagvis folie oppå: per fil (skjæring, oppsett)
  lagMinPerStk?: number;           // lagvis folie oppå: luking og legging per element og farge
}

/**
 * Maskinkost per time: leasing MultiCam 3304 (Nordea Finans 11894726,
 * 12 304 kr/mnd = 147 648 kr/aar) pluss anslag verktoey 15 000, vedlikehold
 * 15 000, stroem 5 000, forsikring 3 000 = 185 648 kr/aar. Eirik 27.11.2026: vaer mer
 * pessimistisk paa timene enn 1 time per dag (230 t): 175 t/aar (ca. 45 min per arbeidsdag)
 * = 1 061 kr/t. Eirik 27.11.2026 kveld: naar alle plateskilt freses, gaar fresen ca. 2 timer per
 * arbeidsdag vi er paa jobb. 230 dager (som foer) x 2 t = 460 t/aar: 185 648 / 460 = 404 kr/t.
 */
export const STD_SATSER: FresSatser = {
  plateInnprisM2: 625.92,
  maskinTimekost: 404,
  arbeidTimekost: 561,
  paaslagPlate: 3.0,             // Eirik 27.11.2026: 150 %, saa 300 % (store logoer bærer mer, smaa nesten ikke)
  paaslagRest: 0.3,
  paaslagMaskin: 1.5,
  paaslagArbeid: 1.5,             // Eirik 27.11.2026: 50 til 100 til 150 %
  oppstartMin: 15,
  avslutningMin: 15,              // tak (Eirik 28.11.2026: 5 min fast + 0,5 min per skilt, maks 15)
  avslutningFastMin: 5,
  avslutningPerSkiltMin: 0.5,
  oppstartUt: 750,                // Eirik 27.11.2026: bolken prises som prislistens oppstart fres
  plateByttMin: 10,
  appliseringOppstartMin: 5,      // Eirik 27.11.2026
  appliseringMinPerM2: 1,
  haandteringMinPerObjekt: 0.35,
  haandteringMinPerOA: 5,
  betjeningAndel: 0.5,             // Eirik 27.11.2026: dekker ogsaa haandtering (plukk, rens, pakk én og én logo)
  tomgangFaktor: 1.1,
  senkMm: 100,                    // Eirik 27.11.2026: ca. 10 cm per bane
  senkMmPerS: 10,                 // Eirik 27.11.2026: ca. 10 mm/s
  falsMmPerS: 45,
  printMinM2: 0,                  // Eirik 27.11.2026: ingen minstedebitering, prinsippet fra platekapp
  printRullMm: 1370,
  printRuller: [{ rull: 1050, maks: 1005 }, { rull: 1372, maks: 1300 }, { rull: 1520, maks: 1450 }],
  printRestInnprisM2: 84.17,     // 810600 + 830100 (samme folie som 110100 regner med)
  plateHentMin: 5,
  hullOppstartMin: 1,             // SignHub Hulling: 1 min + 0,5 per stk (28.11.2026)
  hullMinPerHull: 0.5,
  avrundOppstartMin: 1,           // SignHub Avrunding hjørner: 1 min + 1 per stk
  avrundMinPerSkilt: 1,
  bukkMinPerBukk: 5,
  renskjaeringMinPerM: 0.25,
  // Eirik 27.11.2026: (leasing 175 000 + vedlikehold 16 000) / 800 t = 240 kr/t
  summaTimekost: 240,
  // Eirik 27.11.2026: (leasing 151 000 + reserve 40 000) / 800 t = 240 kr/t, 20 m2/t (anslag) = 12 kr/m2
  coloradoKrPerM2: 12,
  summaMmPerS: 20,                // ANSLAG
  klippOppstartMin: 5,            // SignHub plateskilt-operasjonen Klipping (27.11.2026)
  klippMinPerM: 1.5,
  dgPlate1: 0.64, dgPlate2Fra: 50, dgPlate2: 0.58, dgPlate3Fra: 200, dgPlate3: 0.57, dgMinOverhead: 0,   // Eirik 28.11.2026: 11 til 13 % over Ernestus etter riktig print-innpris
  printMaksMm: 1300,
  printInnprisM2: 272,
  // SignHub 28.11.2026: 810600 Oracal 3165 G RA 38,73, 830100 Oraguard 215 45,44, blekk_sats 10, min_m2 1, operasjonene
  // Laminering maskin 20, Laminering manuell 8 + 2/m² (til 5,5 lm), Rulle opp 3 + 1/m², Summaskjæring thru 4 + 1/m²
  print110100: { trapp: [[0, 308.2], [1, 452.2], [5, 389.2], [25, 342.7], [50, 287.2]], matK: 0.002, matGulv: 0.15, // volumtrapp og materialmultiplikator i 110100 (lest 28.11.2026)
    folieM2: 38.73, laminatM2: 45.44, blekkM2: 10, minM2: 0,   // Eirik 27.11.2026: ingen minstedebitering på print (110100 har 1 m²)
    lamMaskinMin: 20, lamManuellMin: 8, lamManuellPerM2: 2, lamManuellMaksLm: 5.5, rulleOppMin: 3, rulleOppPerM2: 1, summaThruMin: 4, summaThruPerM2: 1 },
  folieInnprisM2: 0,
  paaslagFolie: 1.5,
  oppstartPrintUt: 395,
  oppstartPrintInn: 113,           // 270100 i SignHub: 9 min x 561 + 0,5 lm x 1,3 m x 44,43 (raa, uten OH)
  overhead: 1.5,
  skjotGrenseKr: 300,
  lagOppstartMin: 10,             // anslag 27.11.2026, Byggoppdrag
  lagMinPerStk: 3,                // anslag 27.11.2026             // Eirik 27.11.2026: skjoet naar besparelsen er stor nok (forslag 300)
};

export interface PrisLinje { navn: string; detalj: string; mengde: string; inn: number; ut: number; type: "material" | "maskin" | "arbeid"; }
export interface FresPris {
  linjer: PrisLinje[];
  maskinMin: number; arbeidMin: number;
  arbeid: { navn: string; min: number }[];
  innpris: number; utpris: number; innprisOverhead: number; dg: number;
  tall: ReturnType<typeof fresTall>;
  /** plateskilt: DG-målet på rå innpris som utprisen er satt etter (Eirik 28.11.2026) */
  dgMaal?: { dg: number; m2: number; gulv?: boolean };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

type PlateP = { pass: number; mmPerS: number; bredde: number; falsMmPerS?: number };
type Valg = { antall: number; fals: boolean; folieKoder?: Record<string, string>; foliePris?: Record<string, number>; folieRullMm?: Record<string, number> };
/** utenPrint: printen regnes samlet for alle delene av et delt skilt. utenFelles: oppstart og avslutning bare én gang per jobb. */
type Opt = { utenPrint?: boolean; utenFelles?: boolean; utenDg?: boolean };

/** Plateskilt (Eirik 28.11.2026): utprisen settes etter DG på rå innpris, lavere på større kvantum (målt i total m²
 *  skilt). 45 / 35 / 32 % gir 11 til 13 % over Ernestus (flatbed) på 3000 x 1000 ved 10, 50 og 100 stk: vi skal ligge
 *  over dem, fordi vi folierer. Linjenes utpris skaleres så summen stemmer. */
export function dgPlateskilt(m2: number, s: FresSatser): number {
  const d1 = s.dgPlate1 ?? 0.64, f2 = s.dgPlate2Fra ?? 50, d2 = s.dgPlate2 ?? 0.58, f3 = s.dgPlate3Fra ?? 200, d3 = s.dgPlate3 ?? 0.57;
  return m2 >= f3 ? d3 : m2 >= f2 ? d2 : d1;
}
function medDg(r: FresPris, s: FresSatser): FresPris {
  const m2 = r.tall.arealM2 ?? 0, dg = dgPlateskilt(m2, s);
  // gulv (Eirik 28.11.2026: «vi kan ikke ha negativ DG»): DG på innpris med overhead aldri under dgMinOverhead
  const gulv = r.innprisOverhead / (1 - (s.dgMinOverhead ?? 0));
  const ut = Math.max(r.innpris / (1 - dg), gulv), k = r.utpris > 0 ? ut / r.utpris : 0;
  const linjer = r.linjer.map((l) => ({ ...l, ut: k > 0 ? l.ut * k : l.ut }));
  if (k === 0) linjer.push({ navn: "Utpris etter DG-mål", detalj: `${Math.round(dg * 100)} % DG på innpris`, mengde: "", inn: 0, ut, type: "arbeid" } as PrisLinje);
  return { ...r, linjer, utpris: ut, dg: ut > 0 ? (ut - r.innprisOverhead) / ut : 0, dgMaal: { dg: (ut - r.innpris) / ut, m2, gulv: ut === gulv && ut > r.innpris / (1 - dg) } };
}

export function prisFres(j: FresJobb, p: PlateP, valg: Valg, s: FresSatser = STD_SATSER, opt: Opt = {}): FresPris {
  const r = prisFresRaa(j, p, valg, s, opt);
  return j.plateskilt && !opt.utenDg ? medDg(r, s) : r;
}

/** Avslutningen skalerer med jobben (Eirik 28.11.2026): fast + per skilt, med tak. */
export function avslutningMin(s: FresSatser, skilt: number): number {
  return Math.min(s.avslutningMin, (s.avslutningFastMin ?? s.avslutningMin) + (s.avslutningPerSkiltMin ?? 0) * Math.max(1, skilt));
}

function prisFresRaa(j: FresJobb, p: PlateP, valg: Valg, s: FresSatser, opt: Opt): FresPris {
  if (j.delt) return prisDelt(j, p, valg, s);
  const t = fresTall(j, valg.antall, valg.folieRullMm ?? {});
  const linjer: PrisLinje[] = [];
  // plate: brukt lengde x full bredde, resten av bredden med lavere paaslag
  j.plater.forEach((pl, i) => {
    const L = Math.ceil(pl.brukt[0] / 10) * 10, Hb = Math.min(p.bredde, Math.ceil((pl.kappL ? pl.kappL.y : pl.brukt[1]) / 10) * 10);
    const a = (L * Hb) / 1e6, rest = (L * (p.bredde - Hb)) / 1e6;
    const tag = j.plater.length > 1 ? ` ${i + 1}` : "";
    linjer.push({ navn: `Plate${tag}`, detalj: `${L} x ${Hb} mm`, mengde: `${a.toFixed(3)} m²`, inn: a * s.plateInnprisM2, ut: a * s.plateInnprisM2 * (1 + s.paaslagPlate), type: "material" });
    // brukbar rest paa langs (Eirik 27.11.2026): kappes av og gaar paa lager, kunden betaler ikke for den
    if (pl.kappL && rest > 0.0005) linjer.push({ navn: `Plate${tag}, resten av bredden`, detalj: `${L} x ${p.bredde - Hb} mm, kappes av og går på lager`, mengde: `${rest.toFixed(3)} m²`, inn: 0, ut: 0, type: "material" });
    else if (rest > 0.0005) linjer.push({ navn: `Plate${tag}, resten av bredden`, detalj: `${L} x ${p.bredde - Hb} mm`, mengde: `${rest.toFixed(3)} m²`, inn: rest * s.plateInnprisM2, ut: rest * s.plateInnprisM2 * (1 + s.paaslagRest), type: "material" });
  });
  const regFelt = !j.folieReg ? [] : j.modus === "plateprint" ? j.plater.filter((p) => p.merker.length && p.thru).map((p) => p.thru!) : j.thru ? [j.thru] : [];
  if (j.folieReg && regFelt.length) {
    // folie med regmerker (Eirik 10.12.2026): feltet skjæres i hver foliekode i stedet for aa printes, og prises
    // som platekapp paa 1260-rullen: feltets lengde x hele rullbredden, med mindre resten er brukbar (500 mm)
    // arket er feltet med thru (5 mm) og regmark-kolonner (25 mm) paa tvers og 15 mm i endene, som byggFolieReg.
    // Flere stk: ett ark per plate med folie (11.12.2026)
    for (const kode of j.folieReg.koder) {
      // rullbredden fra komponentvaren (Eirik 21.12.2026), 1260 når den mangler
      const rull = (valg.folieRullMm?.[kode] ?? 0) > 0 ? valg.folieRullMm![kode] : FOLIE_RULL_MM;
      let m2 = 0, a = 0, c = 0, tvers = 0;
      for (const t of regFelt) {
        const [a0, c0] = [t[2] - t[0], t[3] - t[1]].sort((x, y) => x - y);
        a = a0 + 2 * (5 + 25); c = c0 + 2 * (5 + 15); tvers = rull - a >= 500 ? a : Math.max(a, rull); m2 += (c * tvers) / 1e6;
      }
      const pk = valg.foliePris?.[kode], pris = pk ?? s.folieInnprisM2;
      linjer.push({ navn: `Folie med regmerker ${kode}`, detalj: pris > 0 ? `${pris} kr/m² innpris, ${regFelt.length > 1 ? `${regFelt.length} ark, ` : ""}arket ${Math.round(a)} x ${Math.round(c)} mm${tvers >= rull ? ` på hele ${rull}-rullen` : ""}` : "MANGLER innpris for folien", mengde: `${m2.toFixed(3)} m²`, inn: m2 * pris, ut: m2 * pris * (1 + s.paaslagFolie), type: "material" });
    }
  } else if (t.printM2 > 0 && !opt.utenPrint) linjer.push(...printLinjer(t, s));
  for (const [farge, m2f] of Object.entries(t.folieM2PerFarge ?? {}) as [string, number][]) {
    if (m2f <= 0) continue;
    const kode = valg.folieKoder?.[farge] ?? farge;
    // innfarget folie (Eirik 04.12.2026): komponentvarens pris, og rullbredden som på platekapp
    const pk = valg.foliePris?.[farge] ?? valg.foliePris?.[kode];
    const pris = pk ?? s.folieInnprisM2, m2 = pk != null ? (t.folieRullM2PerFarge?.[farge] ?? m2f) : m2f;
    linjer.push({ navn: `Folie over platen ${kode}`, detalj: pris > 0 ? `${pris} kr/m² innpris${pk != null ? `, feltets lengde på ${(valg.folieRullMm?.[farge] ?? valg.folieRullMm?.[kode] ?? 0) > 0 ? (valg.folieRullMm?.[farge] ?? valg.folieRullMm?.[kode]) : FOLIE_RULL_MM}-rullen (rest under 500 mm tas med)` : ", sone langs platen"}` : "MANGLER innpris for folien", mengde: `${m2.toFixed(3)} m²`, inn: m2 * pris, ut: m2 * pris * (1 + s.paaslagFolie), type: "material" });
  }
  if (j.vei === "summa" || j.vei === "helplate") return prisSkilt(j, t, linjer, s, opt);
  return prisFresMaskin(j, p, valg, s, opt, t, linjer);
}

/** printen paa rullen: brukt lengde x brukt bredde til full pris, resten av rullbredden som folie og laminat */
/** Rå innpris for print slik 110100 regner den (calculatePrint i SignHub), for hele jobben. */
export function print110100Inn(m2: number, rullMm: number, s: FresSatser): { kr: number; min: number } {
  const c = s.print110100;
  if (!c) return { kr: m2 * s.printInnprisM2, min: 0 };
  const m = Math.max(m2, c.minM2), lm = m / (rullMm / 1000);
  const lam = lm <= c.lamManuellMaksLm ? c.lamManuellMin + c.lamManuellPerM2 * m : c.lamMaskinMin;
  const min = lam + c.rulleOppMin + c.rulleOppPerM2 * m + c.summaThruMin + c.summaThruPerM2 * m;
  return { kr: (c.folieM2 + c.laminatM2 + c.blekkM2) * m + min / 60 * s.arbeidTimekost, min };
}

/** Utpris som 110100 (Eirik 28.11.2026): innpris x (1 + volumtrapp-påslag x materialmultiplikator), trinnet etter jobbens m². */
export function print110100Ut(m2: number, innKr: number, s: FresSatser): { kr: number; pct: number } {
  const c = s.print110100;
  const trapp = [...(c.trapp ?? [[0, 308.2]])].sort((a, b) => a[0] - b[0]);
  const pct = (trapp.filter(([fra]) => m2 >= fra).pop() ?? trapp[0])[1];
  const mult = Math.max(c.matGulv ?? 0.15, Math.exp(-(c.matK ?? 0.002) * (c.folieM2 + c.laminatM2)));
  return { kr: innKr * (1 + pct * mult / 100), pct: pct * mult };
}

function printLinjer(t: { printM2: number; printRuter?: [number, number][] }, s: FresSatser): PrisLinje[] {
  const linjer: PrisLinje[] = [];
  {
    // samme prinsipp som platekapp (Eirik 27.11.2026): brukt lengde av rullen x brukt bredde til full pris,
    // resten av rullbredden over samme lengde til innpris med paaslagRest. Ingen minstedebitering.
    const restPris = s.printRestInnprisM2 ?? s.printInnprisM2;
    const ruller = s.printRuller?.length ? s.printRuller : [{ rull: s.printRullMm ?? 1370, maks: s.printMaksMm ?? 1300 }];
    const valg = ruller.flatMap(({ rull: R, maks }) => printRull(t.printRuter ?? [], maks).filter((r) => r.bredde <= maks + 0.5).map((r) => {
      const L = Math.ceil(r.lengde / 10) * 10, Hb = Math.min(R, Math.ceil(r.bredde / 10) * 10);
      const m2 = Math.max(t.printM2, (L * Hb) / 1e6), rest = (L * (R - Hb)) / 1e6;
      return { R, L, Hb, m2, rest, ut: print110100Ut(m2, print110100Inn(m2, R, s).kr, s).kr + rest * restPris * (1 + s.paaslagRest) };
    }));
    const { R, L, Hb, m2, rest } = valg.length ? valg.sort((a, b) => a.ut - b.ut)[0] : { R: s.printRullMm ?? 1370, L: 0, Hb: 0, m2: t.printM2, rest: 0 };
    const pi = print110100Inn(m2, R, s), pu = print110100Ut(m2, pi.kr, s);
    linjer.push({ navn: "Print 3165-215", detalj: `innpris som 110100 for hele jobben: ${Math.round(pi.kr / Math.max(m2, 1e-9))} kr/m² (folie, laminat, blekk og ${Math.round(pi.min)} min), ${L} x ${Hb} mm av ${R}-rullen; utpris som 110100, påslag ${Math.round(pu.pct)} %`, mengde: `${m2.toFixed(3)} m²`, inn: pi.kr, ut: pu.kr, type: "material" });
    if (rest > 0.0005) linjer.push({ navn: "Print, resten av rullbredden", detalj: `${L} x ${R - Hb} mm, bare folie og laminat (${restPris} kr/m²) + ${Math.round(s.paaslagRest * 100)} %`, mengde: `${rest.toFixed(3)} m²`, inn: rest * restPris, ut: rest * restPris * (1 + s.paaslagRest), type: "material" });
    linjer.push({ navn: "Oppstart print", detalj: "270100", mengde: "1", inn: s.oppstartPrintInn, ut: s.oppstartPrintUt, type: "material" });
    if (s.coloradoKrPerM2) linjer.push({ navn: "Maskintid Colorado", detalj: `${s.coloradoKrPerM2} kr/m², bare i innprisen`, mengde: `${m2.toFixed(3)} m²`, inn: m2 * s.coloradoKrPerM2, ut: 0, type: "maskin" });
  }
  return linjer;
}

function prisFresMaskin(j: FresJobb, p: PlateP, valg: Valg, s: FresSatser, opt: Opt, t: any, linjer: PrisLinje[]): FresPris {
  // maskintid
  const fresMin = ((t.omkretsM + t.kappM) * 1000 * p.pass / p.mmPerS / 60) * s.tomgangFaktor;
  const falsV = p.falsMmPerS ?? s.falsMmPerS;
  const falsMin = valg.fals ? (t.utvendigM * 1000 / falsV / 60) * s.tomgangFaktor : 0;
  const senkS = s.senkMm / s.senkMmPerS;
  const senkBaner = t.baner + t.kappBaner + (valg.fals ? t.utvBaner : 0);
  const senkMin = senkBaner * senkS / 60;
  const maskinMin = fresMin + falsMin + senkMin;
  linjer.push({ navn: "Maskintid fres", detalj: `${t.omkretsM.toFixed(2)} m${t.kappM ? ` + kapp ${t.kappM.toFixed(2)} m` : ""} x ${p.pass} pass / ${p.mmPerS} mm/s`, mengde: `${r1(fresMin)} min`, inn: fresMin / 60 * s.maskinTimekost, ut: fresMin / 60 * s.maskinTimekost * (s.maskinPrisfaktor ?? 1) * (1 + s.paaslagMaskin), type: "maskin" });
  linjer.push({ navn: "Maskintid nedsenking", detalj: `${senkBaner} baner x ${s.senkMm} mm / ${s.senkMmPerS} mm/s`, mengde: `${r1(senkMin)} min`, inn: senkMin / 60 * s.maskinTimekost, ut: senkMin / 60 * s.maskinTimekost * (s.maskinPrisfaktor ?? 1) * (1 + s.paaslagMaskin), type: "maskin" });
  if (valg.fals) linjer.push({ navn: "Maskintid fals", detalj: `${t.utvendigM.toFixed(2)} m / ${falsV} mm/s, 18 000 rpm`, mengde: `${r1(falsMin)} min`, inn: falsMin / 60 * s.maskinTimekost, ut: falsMin / 60 * s.maskinTimekost * (s.maskinPrisfaktor ?? 1) * (1 + s.paaslagMaskin), type: "maskin" });
  // lagvis folie oppå elementer med flere farger (utskåret folie-motoren)
  if (j.lag) {
    const m2 = j.lag.ark.reduce((a, k) => a + (k.breddeMm * k.lengdeMm) / 1e6, 0);
    // komponentvarens pris per folie naar den er gitt (skiltlinja), ellers fellesprisen
    const prisAv = (k: string) => valg.foliePris?.[k] ?? s.folieInnprisM2;
    const inn = j.lag.ark.reduce((a, k) => a + (k.breddeMm * k.lengdeMm) / 1e6 * prisAv(k.kode), 0);
    const mangler = j.lag.ark.some((k) => !(prisAv(k.kode) > 0));
    linjer.push({ navn: `Folie oppå, lagvis (${j.lag.ark.length} filer)`, detalj: mangler ? "MANGLER innpris for folien" : `${[...new Set(j.lag.ark.map((k) => k.kode))].join(", ")}, arkene fra utskåret folie-motoren`, mengde: `${m2.toFixed(3)} m²`, inn, ut: inn * (1 + s.paaslagFolie), type: "material" });
  }
  // arbeidstid
  // oppstartsbolken (oppstart + avslutning) har fast utpris; resten er loepende arbeid
  const avslMin = avslutningMin(s, valg.antall);
  const bolkMin = opt.utenFelles ? 0 : s.oppstartMin + avslMin;
  if (bolkMin > 0) linjer.push({ navn: "Oppstart og avslutning", detalj: `${s.oppstartMin} min oppstart (plate, fil, oppsett) + ${r1(avslMin)} min avslutning (rydde, avfall, pakke, kvalitetssikre), fast utpris`, mengde: `${bolkMin} min`, inn: bolkMin / 60 * s.arbeidTimekost, ut: s.oppstartUt, type: "arbeid" });
  const arbeid = [
    { navn: `Platebytte (${j.plater.length - 1} stk)`, min: s.plateByttMin * (j.plater.length - 1) },
    // ingen egen haandtering: O/A hoerer til utskaaret folie, ikke fres; betjeningen dekker plukk og pakking (Eirik 27.11.2026)
    { navn: `Betjening og håndtering (${Math.round(s.betjeningAndel * 100)} % av maskintiden)`, min: s.betjeningAndel * maskinMin },
  ];
  if (j.skiltForm?.bukk) arbeid.push({ navn: `Bukking (${j.skiltForm.bukk.antall} x ${valg.antall} stk)`, min: (s.bukkMinPerBukk ?? 5) * j.skiltForm.bukk.antall * valg.antall });
  if (j.lag) arbeid.push({ navn: `Folie oppå, lagvis (${j.lag.ark.length} filer, ${j.lag.stk} stk x ${j.lag.farger} farger)`, min: (s.lagOppstartMin ?? 10) * j.lag.ark.length + (s.lagMinPerStk ?? 3) * j.lag.stk * j.lag.farger });
  if (j.folieReg) arbeid.push({ navn: `Folie med regmerker (${j.folieReg.koder.length} filer): skjæring, luking og legging`, min: (s.lagOppstartMin ?? 10) * j.folieReg.koder.length + (s.lagMinPerStk ?? 3) * j.folieReg.koder.length });
  const applM2 = t.printM2 * (j.folieReg ? j.folieReg.koder.length : 1) + t.folieM2;
  if (applM2 > 0) arbeid.splice(2, 0, { navn: `Applisering folie (${applM2.toFixed(2)} m²)`, min: s.appliseringOppstartMin + s.appliseringMinPerM2 * applM2 });
  const lopendeMin = arbeid.reduce((a, b) => a + b.min, 0);
  const arbeidMin = lopendeMin + bolkMin;
  if (bolkMin > 0) arbeid.unshift({ navn: "Oppstart (plate, fil, oppsett)", min: s.oppstartMin }, { navn: "Avslutning (rydde, avfall, pakke, kvalitetssikre)", min: avslMin });
  linjer.push({ navn: "Arbeidstid, løpende", detalj: `${s.arbeidTimekost} kr/t (produksjon, 860300)`, mengde: `${r1(lopendeMin)} min`, inn: lopendeMin / 60 * s.arbeidTimekost, ut: lopendeMin / 60 * s.arbeidTimekost * (1 + s.paaslagArbeid), type: "arbeid" });
  const innpris = linjer.reduce((a, l) => a + l.inn, 0), utpris = linjer.reduce((a, l) => a + l.ut, 0);
  const innprisOverhead = innpris * s.overhead;
  return { linjer, maskinMin, arbeidMin, arbeid, innpris, utpris, innprisOverhead, dg: utpris > 0 ? (utpris - innprisOverhead) / utpris : 0, tall: t };
}

/** legger printflatene i rader paa rullen (hylle), begge retninger, og velger kortest lengde */
export function printRull(ruter: [number, number][], maks: number): { lengde: number; bredde: number }[] {
  if (!ruter.length) return [];
  const ut: { lengde: number; bredde: number }[] = [];
  for (const tvers of [0, 1]) {
    const r = ruter.map(([a, b]) => { const [x, y] = tvers ? [Math.max(a, b), Math.min(a, b)] : [Math.min(a, b), Math.max(a, b)]; return x > maks ? [y, x] : [x, y]; }).sort((p, q) => q[1] - p[1]);
    let lengde = 0, bredde = 0, rad = 0, radL = 0;
    for (const [x, y] of r) {
      if (rad + x > maks && rad > 0) { lengde += radL; bredde = Math.max(bredde, rad); rad = 0; radL = 0; }
      rad += x; radL = Math.max(radL, y);
    }
    ut.push({ lengde: lengde + radL, bredde: Math.max(bredde, rad) });
  }
  return ut;
}

/** Plateskilt paa Summa (kniv) eller hel plate: print + plate + det som er felles med fresen (Eirik 27.11.2026).
 *  Oppsett av Summa ligger i printkalkulatoren (270100). */
function prisSkilt(j: FresJobb, t: ReturnType<typeof fresTall>, linjer: PrisLinje[], s: FresSatser, opt: Opt = {}): FresPris {
  const summa = j.vei === "summa";
  const knivMin = summa ? (t.omkretsM * 1000 / (s.summaMmPerS ?? 20) / 60) : 0;
  if (summa) linjer.push({ navn: "Maskintid Summa", detalj: `${t.omkretsM.toFixed(2)} m / ${s.summaMmPerS ?? 20} mm/s (anslag), ${s.summaTimekost ?? 0} kr/t, bare i innprisen`, mengde: `${r1(knivMin)} min`, inn: knivMin / 60 * (s.summaTimekost ?? 0), ut: 0, type: "maskin" });
  const arbeid: { navn: string; min: number }[] = [
    { navn: `Hente plate (${j.plater.length} stk)`, min: (s.plateHentMin ?? 5) },
    { navn: `Rengjøring og foliering (${t.printM2.toFixed(2)} m²)`, min: s.appliseringOppstartMin + s.appliseringMinPerM2 * t.printM2 },
  ];
  if (summa) arbeid.push({ navn: `Betjening og håndtering (${Math.round(s.betjeningAndel * 100)} % av knivtiden)`, min: s.betjeningAndel * knivMin });
  else arbeid.push({ navn: `Renskjæring langs platekanten (${t.omkretsM.toFixed(1)} m)`, min: (s.renskjaeringMinPerM ?? 0.25) * t.omkretsM });
  // klipping for haand (SignHub-operasjonen Klipping: 5 min + 1,5 min per meter)
  if (j.klipp?.kutt) arbeid.push({ navn: `Klipping (${j.klipp.kutt} kutt, ${j.klipp.kuttM.toFixed(1)} m)`, min: (s.klippOppstartMin ?? 5) + (s.klippMinPerM ?? 1.5) * j.klipp.kuttM });
  const nSk = j.plater.reduce((a, p) => a + p.plasseringer.length, 0);
  // SignHub-operasjonene Hulling (1 min + 0,5 per hull) og Avrunding hjørner (1 min + 1 per skilt, 4 hjørner)
  if (j.borr?.length) arbeid.push({ navn: `Boring av hull (${j.borr.length} per skilt, ${nSk} stk)`, min: (s.hullOppstartMin ?? 1) + (s.hullMinPerHull ?? 0.5) * j.borr.length * nSk });
  if (j.avrundHaand) arbeid.push({ navn: `Avrunding av hjørner for hånd (${j.avrundHaand} per skilt, ${nSk} stk)`, min: (s.avrundOppstartMin ?? 1) + (s.avrundMinPerSkilt ?? 1) * nSk * j.avrundHaand / 4 });
  if (!opt.utenFelles) arbeid.push({ navn: "Avslutning (rydde, avfall, pakke, kvalitetssikre)", min: avslutningMin(s, nSk) });
  const arbeidMin = arbeid.reduce((a, b) => a + b.min, 0);
  linjer.push({ navn: "Arbeidstid", detalj: `${s.arbeidTimekost} kr/t (produksjon, 860300)`, mengde: `${r1(arbeidMin)} min`, inn: arbeidMin / 60 * s.arbeidTimekost, ut: arbeidMin / 60 * s.arbeidTimekost * (1 + s.paaslagArbeid), type: "arbeid" });
  const innpris = linjer.reduce((a, l) => a + l.inn, 0), utpris = linjer.reduce((a, l) => a + l.ut, 0);
  const innprisOverhead = innpris * s.overhead;
  return { linjer, maskinMin: knivMin, arbeidMin, arbeid, innpris, utpris, innprisOverhead, dg: utpris > 0 ? (utpris - innprisOverhead) / utpris : 0, tall: t };
}

/** Delt plateskilt (Eirik 27.11.2026): hver del prises med sin vei og sine plater. Printen regnes samlet for alle
 *  delene (én printjobb), og oppstart og avslutning er med én gang. */
function prisDelt(j: FresJobb, p: PlateP, valg: Valg, s: FresSatser): FresPris {
  const linjer: PrisLinje[] = [];
  const arbeid: { navn: string; min: number }[] = [];
  let maskinMin = 0, arbeidMin = 0;
  const t = fresTall(j, valg.antall, valg.folieRullMm ?? {});
  if (t.printM2 > 0) linjer.push(...printLinjer(t, s));
  j.delt!.deler.forEach((x, i) => {
    const r = prisFres(x.j, p, { ...valg, antall: Math.max(1, x.b.antall ?? 1) }, s, { utenPrint: true, utenFelles: i > 0, utenDg: true });
    for (const l of r.linjer) linjer.push({ ...l, navn: `Del ${x.navn}: ${l.navn}` });
    for (const a of r.arbeid) arbeid.push({ ...a, navn: `Del ${x.navn}: ${a.navn}` });
    maskinMin += r.maskinMin; arbeidMin += r.arbeidMin;
  });
  const innpris = linjer.reduce((a, l) => a + l.inn, 0), utpris = linjer.reduce((a, l) => a + l.ut, 0);
  const innprisOverhead = innpris * s.overhead;
  return { linjer, maskinMin, arbeidMin, arbeid, innpris, utpris, innprisOverhead, dg: utpris > 0 ? (utpris - innprisOverhead) / utpris : 0, tall: t };
}
