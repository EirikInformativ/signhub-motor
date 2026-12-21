/**
 * Fresemotoren: utfrest logo i plate (MultiCam), med printet folie (Colorado)
 * på elementene som har farge. Fasit er Innovex (ordre 310278, 4000 mm,
 * PVC hvit 19 mm): to plater, plate 2 bare N.
 *
 * Inn: logo-PDF, bredde, plate. Ut: printfil (Print+thru eller
 * Print+kiss+thru), én fresefil per plate, og tallene prisen regnes av.
 * Alt er mm med y oppover, platen ligger med lengden (1560) langs x.
 */
import { hentGeometriPerFarge, hentMalt, settStrekOmriss, omrissHalvStrekPt, type MultiPoly, type Poly } from "./pdfbaner.ts";
import { kjorJobb, analyserFil } from "./motor.ts";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFArray, decodePDFRawStream } from "pdf-lib";
import {
  avstand, arealMp, bbox, buffer, diff, flytt, forenkle, inniMp, omkretsMp, rastrer,
  rekt, roter, sirkel, snitt, stripe, union, type Pt,
  clipperOp, CLIP,
} from "./fresgeo.ts";
import { FONT } from "./fresfont.ts";
import { prisFres, STD_SATSER, type FresSatser } from "./frespris.ts";

export const FRES_GEO = {
  platekant: 8,       // fresebane til platekant
  kappMinRest: 400,   // kapp resten av platen bare naar den er lengre enn dette
  restBrukMm: 500,    // resten av bredden er en brukbar plate fra dette (Eirik 27.11.2026: 500 mm), og kappes av paa langs (Eirik 27.11.2026)
  klaring: 8,         // mellom fresebaner, og fra fresebane til regmerke
  regR: 3,            // regmerke, 6 mm sirkel
  regSide: 6,         // regmerkene ut fra motivets sidekant
  thruUtenfor: 3,     // thru-cut utenfor regmerkene
  bleed: 2,           // utfallende print utenfor fresebanen
  feltBuffer: 3,      // FJERN MEG-felt rundt et element
  feltMin: 5,         // feltet tynnere enn dette finnes ikke
  feltTilBleed: 0.5,
  bro: [7, 6, 5],
  res: 2,             // rutenett i utlegget
  maksPrint: 1300,
  // innfarget folie over platen (Eirik 27.11.2026: produksjonen maa vite hvor stort feltet er og hvor det ligger,
  // og ingen bit av feil farge skal havne paa et element): feltet gaar folieKant forbi elementene i fargen,
  // legges inn til platekanten naar det er naer den, og elementer i andre farger holdes folieSikker unna feltet
  folieKant: 5,
  folieSikker: 10,
};

export interface FresPlate {
  kode: string; navn: string;
  lengde: number; bredde: number;   // 1560 x 1220
  pass: number; mmPerS: number;
}
export interface FresBestilling {
  pdf: Uint8Array;
  breddeMm: number;
  plate: FresPlate;
  ordrenr: string;
  produkt?: string;     // "Logo"
  foliekode?: string;   // "3165-215"
  fals?: boolean;       // V-spor 1 mm utenfor ytterkanten, eget lag i fresefila
  /** satsene prisen regnes med (artefakten kan endre dem); brukes til aa velge om et element skal skjoetes */
  satser?: Partial<FresSatser>;
  antall?: number;
  /** platens farge (hex) eller "klar". Elementer uten print i en annen farge enn platen gir
   *  printoppsett per plate (jobben har print) eller innfarget folie over platen (ingen print). */
  plateFarge?: string;
  /** foliekoden som legges over platen ved sarg uten print (standard 751-010 for hvitt) */
  folieKodeSarg?: string;
  /** foliekode per farge (hex) for innfarget folie over platen */
  folieKoder?: Record<string, string>;
  /** valgt i skjemaet: print (3165-215), innfarget folie (751) eller ingen. Uten valg avgjør motoren selv. */
  overflate?: "print" | "folie" | "ingen";
  /** valg per farge i logoen (hex): print, innfarget folie eller ingen (platen). Går foran overflate. */
  fargeValg?: Record<string, "print" | "folie" | "ingen">;
  /** valg per element (Del.id): går foran alt annet. Ingen valg = platens farge. */
  delValg?: Record<number, "print" | "folie" | "ingen">;
  /** foliekode per element ved innfarget folie (fargen som ligger over platen) */
  delFolie?: Record<number, string>;
  /** innpris per m² for hver foliekode (komponentvaren), til prisen (Eirik 04.12.2026) */
  foliePris?: Record<string, number>;
  /** rullbredde i mm for hver foliekode (komponentvarens bredde, Eirik 21.12.2026). Mangler den, regnes 1260. */
  folieRullMm?: Record<string, number>;
  /** element med flere farger og innfarget folie: foliekode per farge (hex) som skjæres lagvis oppå,
   *  med utskåret folie-motoren (Eirik 27.11.2026, Byggoppdrag) */
  /** per element: farge -> foliekode, eller "negativt" (skjæres ut av alle lagene under) */
  delLagFolie?: Record<number, Record<string, string>>;
  /** per element: alle fargene (hex) -> foliekode eller "negativt", ogsaa bunnfargen. Folien skjæres med
   *  negative regmerker og legges paa foer fresing (Eirik 10.12.2026). Gjelder bare naar elementet faar ett
   *  oppsett med regmerker; ellers brukes delFolie og delLagFolie som foer. */
  delFolieReg?: Record<number, Record<string, string>>;
  /** internt: alle printede elementer i ett oppsett selv om de er flere grupper (folie med regmerker) */
  enGruppe?: boolean;
  /** plateskilt: hele artboardet er skiltet, innholdet printes (pdf er gjort om med somPlateskilt) */
  plateskilt?: boolean;
  /** plateskilt: avrundede hjoerner, hull og bukkemerker (Eirik 27.11.2026) */
  skiltForm?: SkiltForm;
  /** rekkefolger aa proeve i utlegget (flere gir tettere, tar lengre tid) */
  forsok?: number;
}

export interface SkiltForm {
  radius?: number;                                        // hjoerneradius mm, 0 = rette hjoerner
  /** antall i partall (Eirik 28.11.2026): 2 = de to øverste hjørnene, ellers halvparten langs toppen og halvparten
   *  langs bunnen, jevnt fordelt. Skrue Ø5 15 mm inn, avstandsstykke Ø9 20 mm inn (hode Ø25). */
  hull?: { antall: number; type: "skrue" | "avstand" };
  /** delt skilt: hullene for denne delen (mm fra delens nedre venstre hjørne), regnet på hele skiltet */
  hullPos?: Pt[];
  bukk?: { antall: 1 | 2; akse: "topp-bunn" | "venstre-hoyre"; mm: number };   // bare aluminium, alltid rett
  /** hvilke hjoerner som rundes: nede til hoyre, oppe til hoyre, oppe til venstre, nede til venstre. Mangler = alle.
   *  Delt skilt (Eirik 27.11.2026): bare de fire ytterhjoernene paa hele skiltet rundes. */
  hjorner?: [boolean, boolean, boolean, boolean];
}
export const SKILT_HULL = { skrue: { d: 5, inn: 15 }, avstand: { d: 9, inn: 20 } };
export const INNHUK = { bredde: 2, dybde: 2 };

/** Hullene paa et skilt W x H (mm fra nedre venstre hjørne): 2 = øverst i hjørnene, ellers n/2 langs toppen og
 *  n/2 langs bunnen, jevnt fra hjørne til hjørne (Eirik 28.11.2026). */
export function hullPlass(W: number, H: number, antall: number, inn: number): Pt[] {
  const n = Math.max(2, Math.round(antall / 2) * 2);
  const rad = (y: number, k: number): Pt[] => Array.from({ length: k }, (_, i) => [k === 1 ? W / 2 : inn + ((W - 2 * inn) * i) / (k - 1), y] as Pt);
  if (n === 2) return rad(H - inn, 2);
  return [...rad(H - inn, n / 2), ...rad(inn, n / 2)];
}

/** Plateskiltets form: artboardets rektangel med avrunding, hull og innhuk for bukk. Med hull = false
 *  er hullene ute (Summa: de bores for haand ved borremerkene). */
export function formSkilt(d: Del, f: SkiltForm, medHull = true): { geo: MultiPoly; hull: Pt[] } {
  const [x0, y0, x1, y1] = bbox(d.geo), w = x1 - x0, h = y1 - y0;
  const r = Math.max(0, Math.min(f.radius ?? 0, w / 2, h / 2));
  const ring: Pt[] = [];
  const hj = (cx: number, cy: number, a0: number) => { const n = Math.max(2, Math.ceil(r / 0.5)); for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * Math.PI / 2; ring.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
  const rh = f.hjorner ?? [true, true, true, true];
  if (r > 0 && rh.some(Boolean)) {
    const hjp: [number, number, number, Pt][] = [[x1 - r, y0 + r, -Math.PI / 2, [x1, y0]], [x1 - r, y1 - r, 0, [x1, y1]], [x0 + r, y1 - r, Math.PI / 2, [x0, y1]], [x0 + r, y0 + r, Math.PI, [x0, y0]]];
    hjp.forEach(([cx, cy, a0, p], i) => { if (rh[i]) hj(cx, cy, a0); else ring.push(p); });
  }
  else ring.push([x0, y0], [x1, y0], [x1, y1], [x0, y1]);
  let geo: MultiPoly = [[ring]];
  const kutt: MultiPoly[] = [];
  if (f.bukk) {
    const { bredde: bw, dybde: dd } = INNHUK, m = f.bukk.mm;
    const linjer = f.bukk.antall === 2 ? [m, -m] : [-m];   // én bukk: oeverst / til hoyre
    for (const l of linjer) {
      if (f.bukk.akse === "topp-bunn") { const y = l > 0 ? y0 + l : y1 + l;
        kutt.push([[[[x0 - 0.01, y - bw / 2], [x0 + dd, y], [x0 - 0.01, y + bw / 2]]]], [[[[x1 + 0.01, y - bw / 2], [x1 + 0.01, y + bw / 2], [x1 - dd, y]]]]);
      } else { const x = l > 0 ? x0 + l : x1 + l;
        kutt.push([[[[x - bw / 2, y0 - 0.01], [x + bw / 2, y0 - 0.01], [x, y0 + dd]]]], [[[[x - bw / 2, y1 + 0.01], [x, y1 - dd], [x + bw / 2, y1 + 0.01]]]]);
      }
    }
  }
  const hull: Pt[] = [];
  if (f.hull) {
    const { d: dia, inn } = SKILT_HULL[f.hull.type];
    const pos = f.hullPos ?? hullPlass(x1 - x0, y1 - y0, f.hull.antall, inn);
    for (const [px, py] of pos) hull.push([x0 + px, y0 + py]);
    if (medHull) for (const [cx, cy] of hull) kutt.push(sirkel(cx, cy, dia / 2, 48));
  }
  if (kutt.length) geo = diff(geo, ...kutt);
  return { geo, hull };
}

/** Leser delene; et plateskilt faar formen fra skjemaet (radius, hull, innhuk). */
export async function lesFor(b: FresBestilling, medHull = true): Promise<Awaited<ReturnType<typeof lesDeler>>> {
  const L = await lesDeler(b.pdf, b.breddeMm);
  const f = b.skiltForm;
  if (!b.plateskilt || !f || L.deler.length !== 1 || (!f.radius && !f.hull && !f.bukk)) return L;
  const d = L.deler[0];
  const { geo } = formSkilt(d, f, medHull);
  d.geo = geo; d.areal = arealMp(geo); d.omkrets = omkretsMp(geo); d.hull = geo.reduce((a, p) => a + p.length - 1, 0);
  return L;
}

export interface Del {
  id: number; navn: string;
  geo: MultiPoly;          // i logoens mm, ikke flyttet
  print: boolean;
  /** fargen som dekker mest av delen i logoen (hex), til kontroll mot platens farge */
  farge: string;
  /** har farge i logoen (ikke bare hvit) */
  farget: boolean;
  /** flere farger i samme element: kan ikke skjæres i én folie */
  flerfarget: boolean;
  /** fargen som danner ytterkanten (dekker hele delen med hullene fylt), ellers den som dekker mest.
   *  Ved innfarget folie ligger den over platen; fargene oppå skjæres lagvis (Eirik 27.11.2026) */
  bunn?: string;
  /** fargene i delen med andel, stoerst foerst */
  farger?: { hex: string; andel: number }[];
  areal: number; omkrets: number; objekter: number; hull: number;
  /** skjoett stykke: id-en til elementet det er kuttet fra */
  opphav?: number;
}
export interface Plassering { del: number; kopi: number; vinkel: number; dx: number; dy: number; geo: MultiPoly; }
export interface FolieSone { farge: string; x0: number; x1: number; y0: number; y1: number }
export interface PlateUtlegg {
  soner?: FolieSone[];   // innfarget folie over platen, én sone per farge langs lengden
  thru?: [number, number, number, number];   // printflaten paa platen (plateprint)
  plasseringer: Plassering[];
  merker: Pt[];          // regmerkesentre paa platen (tomt uten print)
  brukt: [number, number];   // lengde langs x og hoyde langs y som er tatt i bruk, med platekant
  felt?: MultiPoly;      // i printgruppens lokale ramme
  kiss?: Pt[][];
  tekst?: string;        // innholdsoperatorer for FJERN MEG, lokal ramme
  tekstStr?: number;
  /** rett kapp paa tvers av platen etter siste element, saa resten blir en ren plate (Eirik 27.11.2026) */
  kapp?: { x: number; y0: number; y1: number };
  /** rett kapp paa langs naar resten av bredden er brukbar: den gaar tilbake paa lager og betales ikke av kunden */
  kappL?: { y: number; x0: number; x1: number };
}
export interface FresJobb {
  /** halv strekbredde i mm for omriss (bare strek) i logoen; printet trekkes så langt ekstra ut */
  halvStrekMm?: number;
  /** gruppe: print rundt de fargede elementene. plateprint: hele utlegget printes per plate.
   *  folie: innfarget folie over platen, ingen print. */
  modus: "gruppe" | "plateprint" | "folie";
  folieFarge?: string;
  folieFarger?: string[];
  k: number;                 // mm per pt i kilden
  X0: number; Y0: number;    // kildens nullpunkt i pt
  deler: Del[];
  gruppe: MultiPoly | null;  // printgruppen, lokal ramme
  merkerLokalt: Pt[];
  thru: [number, number, number, number] | null;
  plater: PlateUtlegg[];
  advarsler: string[];
  maal: { breddeMm: number; hoydeMm: number };
  /** ved flere stk: settet med k logoer kjoeres `ganger` ganger, resten som eget sett (Eirik 27.11.2026) */
  sett?: { k: number; ganger: number; rest: number; plater: number; filer: number };
  /** fargene oppå elementer med flere farger og innfarget folie: skåret i utskåret folie-motoren, lagt paa etter fresingen */
  lag?: { ark: { kode: string; breddeMm: number; lengdeMm: number }[]; stk: number; farger: number; filer: { navn: string; data: Uint8Array }[] };
  /** folie med regmerker (Eirik 10.12.2026): printgruppen skjæres i folie i stedet for aa printes. kart: farge
   *  (hex) -> foliekode eller "negativt"; bunn: koden som dekker hele feltet. */
  folieReg?: { kart: Record<string, string>; bunn: string; koder: string[]; fler?: number[] };
  /** elementer som er delt fordi det var billigere enn aa legge dem helt (Eirik 27.11.2026) */
  skjot?: { del: number; stykker: number; kuttMm: number[]; sparerKr: number }[];
  /** plateskilt: fres, Summa (kniv) eller hel plate (Eirik 27.11.2026) */
  vei?: "fres" | "summa" | "helplate";
  veiTekst?: string;
  skiltForm?: SkiltForm;
  /** Summa og hel plate: hullsentre (mm, lokal ramme) som printes som borremerker og bores for haand */
  borr?: Pt[];
  /** hel plate kappet i én retning (Eirik 27.11.2026): skiltet deler et mål med platen, resten klippes for hånd */
  klipp?: { kutt: number; kuttM: number };
  /** hjørner per skilt som rundes for hånd (hel plate og klipp går ikke innom fresen) */
  avrundHaand?: number;
  /** jobben er et plateskilt: utprisen settes etter DG-trappen (Eirik 28.11.2026) */
  plateskilt?: boolean;
  /** delt plateskilt (Eirik 27.11.2026): skiltet er større enn platen og lages i flere deler som monteres kant i kant */
  delt?: { tekst: string; kutt?: { xs: number[]; ys: number[] }; deler: { navn: string; mm: [number, number]; b: FresBestilling; j: FresJobb }[] };
}

/* ------------------------------------------------------------------ */
/* 1. Geometri og deler                                                */
/* ------------------------------------------------------------------ */

/** Har fila gradienter (Shading eller Pattern)? Da kan fargen ikke skjæres i innfarget folie. */
export async function harGradient(pdf: Uint8Array): Promise<boolean> {
  try {
    const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      const d = obj instanceof PDFRawStream ? obj.dict : obj instanceof PDFDict ? obj : null;
      if (!d) continue;
      if (d.has(PDFName.of("ShadingType")) || d.has(PDFName.of("PatternType"))) return true;
    }
  } catch { /* lar seg ikke lese: gaa ut fra flate farger */ }
  return false;
}

/**
 * Har logoen strek (stroke)? Fresemotoren leser en strek som en tynn farget flate: bokstaver tegnet som
 * omriss blir freset langs begge kantene av streken og printet (Innovex 310562, Eirik 01.12.2026). Motoren
 * gjetter ikke hva streken betyr; den melder fra, og designeren gjør streken om til flater eller fjerner den.
 * Bare innholdet som tegnes (sidens innhold og Form XObjects), ikke Illustrators egne data.
 */
export async function harStrek(pdf: Uint8Array): Promise<boolean> {
  try {
    const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
    const sett = new Set<unknown>();
    const tekst = (st: PDFRawStream) => { try { return new TextDecoder("latin1").decode(decodePDFRawStream(st).decode()); } catch { return ""; } };
    const strek = /(?:^|[\s\]\)>])(?:S|s|B\*?|b\*?)(?=[\s\[\(\/<]|$)/;
    const les = (innhold: unknown, res: unknown): boolean => {
      const strommer: PDFRawStream[] = [];
      const lu = (x: unknown) => (x && (x as any).constructor?.name === "PDFRef" ? doc.context.lookup(x as any) : x);
      const c = lu(innhold);
      if (c instanceof PDFRawStream) strommer.push(c);
      else if (c instanceof PDFArray) for (const e of c.asArray()) { const v = lu(e); if (v instanceof PDFRawStream) strommer.push(v); }
      for (const st of strommer) {
        const t = tekst(st).replace(/\((?:\\.|[^\\)])*\)/g, "()");   // tekst i strenger teller ikke
        if (strek.test(t)) return true;
      }
      const r = lu(res);
      const xo = r instanceof PDFDict ? lu(r.get(PDFName.of("XObject"))) : null;
      if (xo instanceof PDFDict) for (const [, ref] of xo.entries()) {
        if (sett.has(ref)) continue; sett.add(ref);
        const f = lu(ref);
        if (f instanceof PDFRawStream && f.dict.get(PDFName.of("Subtype"))?.toString() === "/Form" && les(f, f.dict.get(PDFName.of("Resources")))) return true;
      }
      return false;
    };
    for (const page of doc.getPages()) if (les(page.node.get(PDFName.of("Contents")), page.node.Resources())) return true;
  } catch { /* lar seg ikke lese: ingen melding */ }
  return false;
}

/**
 * Fargelag fra maleoperasjonene med klipp, alt i clipper-lib (polygon-clipping taaler ikke
 * hundrevis av gradienttrinn som deler kanter). Naere farger (inntil 24 per kanal) slaas sammen,
 * saa en gradient blir noen faa lag. Malerrekkefoelge: det som males sist, dekker det under.
 */
function lagFraMalt(mm: { malt: { flate: MultiPoly; hvit: boolean; hex: string; klipp?: MultiPoly[] }[]; levendeTekst: boolean }) {
  const kCache = new Map<MultiPoly[], MultiPoly>();
  const klippAv = (k: MultiPoly[]) => { let v = kCache.get(k); if (!v) { v = k.slice(1).reduce((a, b) => clipperOp(CLIP.snitt, [a], [b]), clipperOp(CLIP.union, [k[0]], [])); kCache.set(k, v); } return v; };
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const rep: { hex: string; hvit: boolean; c: number[] }[] = [];
  const repFor = (hex: string, hvit: boolean) => {
    const c = rgb(hex);
    let r = rep.find((x) => x.hvit === hvit && Math.max(...x.c.map((v, i) => Math.abs(v - c[i]))) <= 24);
    if (!r) { r = { hex, hvit, c }; rep.push(r); }
    return r;
  };
  let dekket: MultiPoly = [];
  const vis = new Map<object, MultiPoly[]>();
  const rekkef: object[] = [];
  for (let i = mm.malt.length - 1; i >= 0; i--) {
    const m = mm.malt[i];
    if (!m.flate.length) continue;
    const f = m.klipp ? clipperOp(CLIP.snitt, [m.flate], [klippAv(m.klipp)]) : clipperOp(CLIP.union, [m.flate], []);
    if (!f.length) continue;
    const v = dekket.length ? clipperOp(CLIP.diff, [f], [dekket]) : f;
    dekket = clipperOp(CLIP.union, [dekket, f], []);
    if (!v.length) continue;
    const r = repFor(m.hex, m.hvit);
    if (!vis.has(r)) { vis.set(r, []); rekkef.push(r); }
    vis.get(r)!.push(v);
  }
  const lag = rekkef.map((r: any) => ({ hex: r.hex as string, hvit: r.hvit as boolean, flate: clipperOp(CLIP.union, vis.get(r)!, []) }));
  return { lag, bbox: bbox(dekket) as [number, number, number, number], levendeTekst: mm.levendeTekst };
}

const LES_CACHE = new Map<string, any>();
/** Leser logoen; samme fil og bredde leses bare én gang (planleggingen leser to ganger, artefakten tre). Gir alltid en fersk kopi. */
export async function lesDeler(pdf: Uint8Array, breddeMm: number): Promise<Awaited<ReturnType<typeof lesDelerFersk>>> {
  let h = 0; for (let i = 0; i < pdf.length; i += 251) h = (h * 31 + pdf[i]) | 0;
  const nk = `${pdf.length}:${h}:${breddeMm}`;
  if (!LES_CACHE.has(nk)) { if (LES_CACHE.size > 6) LES_CACHE.clear(); LES_CACHE.set(nk, await lesDelerFersk(pdf, breddeMm)); }
  return structuredClone(LES_CACHE.get(nk));
}
async function lesDelerFersk(pdf: Uint8Array, breddeMm: number) {
  // klippebanene teller: gradienttrinn klippet til en ellipse er ellipsen (Naerbutikken, Eirik 27.11.2026).
  // Bare naar et klipp faktisk skjaerer noe, leses fila paa den nye maaten; ellers som foer.
  // bare-strek er omriss: fylles langs midten, punsene blir hull (Eirik 01.12.2026, Innovex 310562)
  let mm: Awaited<ReturnType<typeof hentMalt>>, g: any, halvPt = 0;
  // kurvene flates ut med en toleranse i ferdig størrelse: en logo skalert opp 20 ganger fikk
  // ellers 0,3 mm avvik i fresebanen og knekker der designet har buer (Eirik 02.12.2026)
  const les = async (skala: number) => {
    settStrekOmriss(true);
    try {
      mm = await hentMalt(pdf, skala);
      halvPt = omrissHalvStrekPt();
      const kutter = mm.malt.some((m) => m.klipp && m.flate.length && (() => { const [a0, b0, a1, b1] = bbox(m.flate), [c0, d0, c1, d1] = bbox(m.klipp![m.klipp!.length - 1]); return a0 < c0 - 0.5 || b0 < d0 - 0.5 || a1 > c1 + 0.5 || b1 > d1 + 0.5; })());
      g = kutter ? lagFraMalt(mm) : await hentGeometriPerFarge(pdf, skala);
    } finally { settStrekOmriss(false); }
  };
  await les(1);
  { const skala = (breddeMm / (g.bbox[2] - g.bbox[0])) * 72 / 25.4; if (skala > 1.5) await les(skala); }
  const gradient = await harGradient(pdf);
  const strek = await harStrek(pdf);
  const [X0, Y0, X1] = g.bbox;
  const k = breddeMm / (X1 - X0);
  const tilMm = (mp: MultiPoly): MultiPoly =>
    mp.map((p) => p.map((r) => r.map(([x, y]) => [(x - X0) * k, (y - Y0) * k] as Pt)));
  const lag = g.lag.map((l) => ({ hex: l.hex, hvit: l.hvit, flate: tilMm(l.flate) }));
  // det fresen kan lage (Eirik 10.12.2026, Hardanger Målarmeister): deler nærmere hverandre enn klaringen
  // slås sammen, og spor og hull smalere enn fresen fylles (morfologisk lukking med halve klaringen). Fargene
  // skilles av folien eller printet, ikke av fresen. Konvekse hjørner står; innvendige får fresens radius.
  const r = FRES_GEO.klaring / 2;
  const raa = union(...lag.map((l) => l.flate));
  let alle = raa;
  try {
    const lukket = buffer(buffer(raa, r), -r);
    // bare når lukkingen faktisk fyller noe: ellers står geometrien urørt (radiene på et plateskilt)
    if (lukket.length && arealMp(diff(lukket, raa)) > 1) alle = union(lukket, raa);
  } catch { /* står som den er */ }
  const farget = union(...lag.filter((l) => !l.hvit).map((l) => l.flate));
  const deler: Del[] = [];
  alle.forEach((poly0) => {
    // glipper ingen fres kan lage er tegnefeil og fylles (som GLIPPE_MM i folie-motoren): hull med snittbredde
    // under 0,1 mm (2 x areal / omkrets). Naerbutikken: 941 slike mellom gradienttrinnene ble frest som hull.
    const poly = [poly0[0], ...poly0.slice(1).filter((r) => { const a2 = Math.abs(arealMp([[r]])), o = omkretsMp([[r]]); return o > 0 && (2 * a2) / o >= 0.1; })];
    const mp: MultiPoly = [poly];
    const a = arealMp(mp);
    const f = farget.length ? arealMp(snitt(mp, farget)) : 0;
    let farge = "#FFFFFF", maks = 0, antFarger = 0, bunn = "";
    const fa: { hex: string; andel: number }[] = [];
    for (const l of lag) {
      const s2 = snitt(mp, l.flate), a2 = arealMp(s2);
      const hx = l.hvit ? "#FFFFFF" : l.hex;
      if (a2 > 0.02 * a) { antFarger++; fa.push({ hex: hx, andel: a2 / a });
        // ytterkanten: fargen som med hullene fylt dekker hele delen (som RAMME_FYLL i folie-motoren)
        if (!bunn && arealMp(s2.map((p) => [p[0]])) >= 0.995 * a) bunn = hx; }
      if (a2 > maks) { maks = a2; farge = hx; }
    }
    fa.sort((x, y) => y.andel - x.andel);
    // print bare der folie ikke holder: gradienter, eller flere farger i samme element (Eirik 27.11.2026)
    const trengerPrint = f > 0.01 * a && (gradient || antFarger > 1);
    // en flis uten flate etter forenklingen (null areal) er ingen del: den kan ikke freses og ikke legges ut
    const geo = forenkle(mp, 0.03);
    if (!geo.length || !(a > 0.01)) return;
    const id = deler.length;
    deler.push({
      id, navn: `D${id + 1}`, geo, print: trengerPrint, farge, farget: f > 0.01 * a, flerfarget: antFarger > 1,
      bunn: bunn || farge, farger: fa,
      areal: a, omkrets: omkretsMp(forenkle(mp, 0.03)),   // fresebanen er den forenklede (Naerbutikken: hakkete klipp ga 50 timer)
      objekter: 1, hull: poly.length - 1,
    });
  });
  return { k, X0, Y0, deler, lag, gradient, strek, halvStrekMm: halvPt * k, grupper: grupper(deler), levendeTekst: g.levendeTekst, hoyde: (g.bbox[3] - Y0) * k };
}

export interface Gruppe { id: number; navn: string; deler: number[]; bbox: [number, number, number, number] }
/** Elementene slik prosjektlederen ser dem: én gruppe per farge i logofila. */
export function grupper(deler: Del[]): Gruppe[] {
  // ett element per farge i logofila, uansett hvor delene ligger (Eirik 27.11.2026).
  // En del med flere farger er sitt eget element (Byggoppdrag: B-ruta skal ikke ligge sammen med de grå bokstavene).
  const m = new Map<string, Del[]>();
  for (const d of deler) { const nk = d.flerfarget ? `#del${d.id}` : d.farge; if (!m.has(nk)) m.set(nk, []); m.get(nk)!.push(d); }
  const ut = [...m.entries()].map(([farge, ds]) => {
    const b2 = ds.map((d) => bbox(d.geo));
    return { id: 0, navn: farge, deler: ds.map((d) => d.id),
      bbox: [Math.min(...b2.map((x) => x[0])), Math.min(...b2.map((x) => x[1])), Math.max(...b2.map((x) => x[2])), Math.max(...b2.map((x) => x[3]))] as [number, number, number, number] };
  }).sort((a2, c) => a2.bbox[0] - c.bbox[0] || c.bbox[3] - a2.bbox[3]);
  ut.forEach((g, i) => { g.id = i; g.navn = `Element ${i + 1}`; });
  return ut;
}

/**
 * Regmerker som i fasiten: fire hjoerner, ute paa platens lengde og flukt med kantene paa tvers, pluss
 * retningsmerket. Staaende (Eirik 04.12.2026): fresen tenker vertikalt med origo nede til hoyre, og
 * staaende (X, Y) = (-y, x) fra liggende platekoordinater. Merket nede til hoyre paa den staaende platen er
 * liggende [x0 - ..., y0 + R], og dobbeltmerket legges rett under det (liggende -x), saa de to staar over
 * hverandre nede til hoyre. Merkene ligger ute langs platens lengde, saa printet faar hele bredden (1220).
 */
export function regmerker(gruppe: MultiPoly, staaende = true): { sentre: Pt[]; thru: [number, number, number, number] } {
  const { regR: R, klaring, thruUtenfor } = FRES_GEO;
  const [ix0, iy0, ix1, iy1] = bbox(gruppe);
  let dx = FRES_GEO.regSide;
  let sentre: Pt[] = [];
  for (let n = 0; n < 60; n++, dx += 0.5) {
    sentre = [[ix0 - dx - R, iy1 - R], [ix1 + dx + R, iy1 - R], [ix0 - dx - R, iy0 + R],
              [ix1 + dx + R, iy0 + R], staaende ? [ix0 - dx - 3 * R - 6, iy0 + R] : [ix1 + dx + R, iy0 + 3 * R + 6]];
    const m = union(...sentre.map(([x, y]) => sirkel(x, y, R)));
    if (avstand(gruppe, m) >= klaring) break;
  }
  const xs = sentre.map((c) => c[0]), ys = sentre.map((c) => c[1]);
  const thru: [number, number, number, number] = [
    Math.min(ix0, ...xs.map((x) => x - R)) - thruUtenfor, Math.min(iy0, ...ys.map((y) => y - R)) - thruUtenfor,
    Math.max(ix1, ...xs.map((x) => x + R)) + thruUtenfor, Math.max(iy1, ...ys.map((y) => y + R)) + thruUtenfor,
  ];
  return { sentre, thru };
}

/* ------------------------------------------------------------------ */
/* 2. Utlegg paa plate                                                 */
/* ------------------------------------------------------------------ */

/** pc, pr, pl: kolonnen i kjernen med lengst sammenhengende opptatt strekk (start og lengde), til rask forhaandssjekk */
interface Variant { vinkel: number; kw: number; kh: number; ox: number; oy: number; ww: number; skift: Uint32Array[]; rader: Int32Array; pc: number; pr: number; pl: number; }
interface Brikke { del: number; kopi: number; geo: MultiPoly; hinder: MultiPoly; vinkler: number[]; var?: Variant[]; ar: number; sone?: string; }

const B = FRES_GEO.klaring / 2;

/** Konservativ rastrering: hver celle som beroerer flaten er med. */
function kjerne(hinder: MultiPoly, vinkel: number, res: number): Variant {
  let h = buffer(roter(hinder, vinkel), res * 0.7072);
  // bufferen kan bli tom for en flate med null areal (en pigg igjen fra lesingen): da brukes rammen
  if (!h.length || !isFinite(bbox(h)[0])) { const [a0, b0, a1, b1] = bbox(roter(hinder, vinkel)); const r = res * 0.7072;
    h = [[[[a0 - r, b0 - r], [a1 + r, b0 - r], [a1 + r, b1 + r], [a0 - r, b1 + r], [a0 - r, b0 - r]]]]; }
  const [x0, y0, x1, y1] = bbox(h);
  const ox = Math.floor(x0 / res) * res, oy = Math.floor(y0 / res) * res;
  const kw = Math.ceil((x1 - ox) / res), kh = Math.ceil((y1 - oy) / res);
  const g = rastrer(h, kw, kh, ox, oy, res);
  const ww = Math.ceil((kw + 31) / 32) + 1;
  const skift: Uint32Array[] = [];
  for (let s = 0; s < 32; s++) {
    const a = new Uint32Array(kh * ww);
    for (let r = 0; r < kh; r++) for (let c = 0; c < kw; c++) if (g[r * kw + c]) {
      const b = c + s; a[r * ww + (b >>> 5)] |= 1 << (b & 31);
    }
    skift.push(a);
  }
  // radene i spredt rekkefolge, saa en kollisjon finnes tidlig
  const rader: number[] = [], sett = new Uint8Array(kh);
  for (let steg = 1 << Math.ceil(Math.log2(Math.max(kh, 1))); steg >= 1; steg >>= 1)
    for (let r = steg >> 1; r < kh; r += Math.max(steg, 1)) if (!sett[r]) { sett[r] = 1; rader.push(r); }
  for (let r = 0; r < kh; r++) if (!sett[r]) rader.push(r);
  let pc = 0, pr = 0, pl = 0;
  for (let c = 0; c < kw; c++) for (let r = 0, n = 0; r <= kh; r++) {
    if (r < kh && g[r * kw + c]) n++;
    else { if (n > pl) { pl = n; pc = c; pr = r - n; } n = 0; }
  }
  return { vinkel, kw, kh, ox, oy, ww, skift, rader: Int32Array.from(rader), pc, pr, pl };
}

class Rutenett {
  W: number; H: number; WW: number; d: Uint32Array;
  constructor(public L: number, public Bd: number, public res: number, kantX = FRES_GEO.platekant, kantY = FRES_GEO.platekant) {
    this.W = Math.floor(L / res); this.H = Math.floor(Bd / res);
    this.WW = Math.ceil(this.W / 32) + 4;
    this.d = new Uint32Array(this.WW * this.H);
    const kant = kantY - B, kx = kantX - B;
    for (let j = 0; j < this.H; j++) for (let i = 0; i < this.W; i++) {
      if (i * res < kx || (i + 1) * res > L - kx || j * res < kant || (j + 1) * res > Bd - kant) this.sett(i, j);
    }
    for (let j = 0; j < this.H; j++) for (let i = this.W; i < this.WW * 32; i++) this.sett(i, j);
  }
  /** ledig strekk nedover fra hver celle, kolonnevis (i * H + j); bygges ved behov */
  run: Uint16Array | null = null;
  maks: Uint16Array | null = null;   // lengste ledige strekk per kolonne
  sett(i: number, j: number) { this.d[j * this.WW + (i >>> 5)] |= 1 << (i & 31); this.run = null; this.maks = null; }
  opptatt(i: number, j: number) { return (this.d[j * this.WW + (i >>> 5)] >>> (i & 31)) & 1; }
  kolonneRun(i: number) {
    const H = this.H, run = this.run!, o = i * H;
    let n = 0, m = 0;
    for (let j = H - 1; j >= 0; j--) { n = this.opptatt(i, j) ? 0 : n + 1; run[o + j] = n; if (n > m) m = n; }
    this.maks![i] = m;
  }
  byggRun() { this.run = new Uint16Array(this.W * this.H); this.maks = new Uint16Array(this.W); for (let i = 0; i < this.W; i++) this.kolonneRun(i); return this.run; }
  /** kopi der rektanglene (mm) er opptatt */
  medRekter(r: [number, number, number, number][]): Rutenett {
    const n = this.medSperre(0);
    for (const [x0, y0, x1, y1] of r) {
      for (let j = Math.max(0, Math.floor(y0 / this.res)); j < Math.min(this.H, Math.ceil(y1 / this.res)); j++)
        for (let i = Math.max(0, Math.floor(x0 / this.res)); i < Math.min(this.W, Math.ceil(x1 / this.res)); i++) n.sett(i, j);
    }
    return n;
  }
  /** kopi der alle kolonner foer i0 er opptatt */
  medSperre(i0: number): Rutenett {
    const n = Object.create(Rutenett.prototype) as Rutenett;
    Object.assign(n, { W: this.W, H: this.H, WW: this.WW, L: this.L, Bd: this.Bd, res: this.res, d: this.d.slice(), run: null, maks: null });
    for (let j = 0; j < this.H; j++) for (let i = 0; i < Math.min(i0, this.W); i++) n.sett(i, j);
    return n;
  }
  kolliderer(v: Variant, x: number, y: number): boolean {
    const base = x >>> 5, a = v.skift[x & 31], WW = this.WW, d = this.d, ww = v.ww;
    const rr = v.rader;
    for (let q = 0; q < rr.length; q++) {
      const r = rr[q], ro = (y + r) * WW + base, ko = r * ww;
      for (let w = 0; w < ww; w++) if (a[ko + w] && (d[ro + w] & a[ko + w])) return true;
    }
    return false;
  }
  legg(v: Variant, x: number, y: number) {
    const base = x >>> 5, a = v.skift[x & 31];
    for (let r = 0; r < v.kh; r++) for (let w = 0; w < v.ww; w++) this.d[(y + r) * this.WW + base + w] |= a[r * v.ww + w];
    if (this.run) for (let i = x; i < Math.min(this.W, x + v.kw); i++) this.kolonneRun(i);
  }
  /** strategi 0: lavest x forst; 1: lavest y forst */
  /** start: foerste posisjon i soekeretningen som kan vaere ledig (fra forrige kopi paa samme plate) */
  finn(v: Variant, st: number, grense = Infinity, start: [number, number] = [0, 0]): [number, number] | null {
    let mx = this.W - v.kw, my = this.H - v.kh;
    if (st === 0) mx = Math.min(mx, grense - v.kw); else my = Math.min(my, grense - v.kh);
    if (mx < 0 || my < 0) return null;
    // forhaandssjekk: kjernens lengste kolonnestrekk maa ha like langt ledig strekk under seg i platen
    const run = this.run ?? this.byggRun(), H = this.H, pc = v.pc, pr = v.pr, pl = v.pl;
    const maks = this.maks!;
    if (st === 0) {
      for (let x = start[0]; x <= mx; x++) {
        if (maks[x + pc] < pl) continue;              // ingen plass i hele kolonnen
        const o = (x + pc) * H + pr;
        for (let y = x === start[0] ? start[1] : 0; y <= my;) {
          const k = run[o + y];
          if (k < pl) { y += k + 1; continue; }        // hopp forbi det opptatte
          if (!this.kolliderer(v, x, y)) return [x, y];
          y++;
        }
      }
    } else {
      for (let y = start[1]; y <= my; y++) for (let x = y === start[1] ? start[0] : 0; x <= mx; x++)
        if (maks[x + pc] >= pl && run[(x + pc) * H + y + pr] >= pl && !this.kolliderer(v, x, y)) return [x, y];
    }
    return null;
  }
}

let KANT_X = FRES_GEO.platekant, KANT_Y = FRES_GEO.platekant;
let PRINT_SONE_SPERRES = false;
/** deler lagt ut totalt over alle forsoek (styrer tiden ved store antall) */
const UTLEGG_BUDSJETT = 400;
/** dreide kjerner per hinder; kopiene av samme del deler hinder og dermed kjerner */
const KJERNER = new WeakMap<MultiPoly, Variant[]>();
/** Foliefeltet som skjæres og legges paa platen: elementene i fargen + folieKant, inn til platekanten naar det er naer. */
export function foliefelt(z: FolieSone, plate: { lengde: number; bredde: number }): [number, number, number, number] {
  const k = FRES_GEO.folieKant, naer = FRES_GEO.platekant + k;
  // feltet går alltid fra hoyre kant (Eirik 04.12.2026: lagt nede til hoyre, kant i kant)
  let x0 = z.x0 - k, x1 = z.x1 + k, y1 = z.y1 + k; const y0 = 0;
  if (x0 < naer) x0 = 0;
  if (x1 > plate.lengde - naer) x1 = plate.lengde; if (y1 > plate.bredde - naer) y1 = plate.bredde;
  return [Math.max(0, x0), Math.max(0, y0), Math.min(plate.lengde, x1), Math.min(plate.bredde, y1)];
}
const utvid = (r: [number, number, number, number], d: number): [number, number, number, number] => [r[0] - d, r[1] - d, r[2] + d, r[3] + d];

/** Foliefeltene kant i kant fra origo (Eirik 04.12.2026): første felt helt i hjørnet nede til høyre, neste
 *  rett oppå osv., så montøren bare trenger maalene. Grensen mellom to farger ligger midt i glippen mellom
 *  elementene (minst folieSikker inn til hver side), og hvert felt går fra hoyre kant. */
function feltKantIKant(soner: FolieSone[], plate: { lengde: number; bredde: number }): FolieSone[] {
  const ut: FolieSone[] = [];
  for (let i = 0; i < soner.length; i++) {
    const z = soner[i];
    if (z.farge === "print") continue;
    const [fx0, , fx1, fy1] = foliefelt(z, plate);
    const forrige = soner[i - 1], neste = soner[i + 1];
    const x0 = !forrige ? 0 : forrige.farge === "print" ? fx0 : ut.length ? ut[ut.length - 1].x1 : (forrige.x1 + z.x0) / 2;
    const x1 = neste && neste.farge !== "print" ? (z.x1 + neste.x0) / 2 : Math.max(fx1, Math.min(plate.lengde, z.x1 + FRES_GEO.folieSikker));
    ut.push({ farge: z.farge, x0, y0: 0, x1, y1: fy1 });
  }
  return ut;
}

/** platevis: fyll én plate ferdig med det som faar plass (stoerst foerst) foer neste aapnes */
function legUt(brikker: Brikke[], rekkef: number[], st: number, plate: FresPlate, platevis = false) {
  const res = FRES_GEO.res;
  const plater: { nett: Rutenett; pl: Plassering[]; maxX: number; soner: FolieSone[]; sperretSoner?: boolean; full: Set<number>; fra: Map<string, [number, number]> }[] = [];
  const nyPlate = () => { const P = { nett: new Rutenett(plate.lengde, plate.bredde, res, KANT_X, KANT_Y), pl: [] as Plassering[], maxX: 0, soner: [] as FolieSone[], sperretSoner: undefined as boolean | undefined, full: new Set<number>(), fra: new Map<string, [number, number]>() }; plater.push(P); return P; };
  const prov = (P: (typeof plater)[number], b: Brikke): boolean => {
    if (!b.var) { b.var = KJERNER.get(b.hinder) ?? b.vinkler.map((a) => kjerne(b.hinder, a, res)); KJERNER.set(b.hinder, b.var); }
      // en plate blir bare fullere: fikk en kopi av samme del ikke plass, faar ingen senere kopi det heller
    if (P.full.has(b.del)) return false;
    // ny folie paa platen: elementene i den fargen begynner etter forrige sone
    let sperre = -1;
    const naa = P.soner[P.soner.length - 1];
    if (b.sone && naa && naa.farge !== b.sone) {
      if (P.soner.some((z) => z.farge === b.sone)) return false;   // fargen er allerede ferdig paa denne platen
      const ekstra = naa.farge === "print" && PRINT_SONE_SPERRES ? FRES_GEO.regSide + 2 * FRES_GEO.regR + FRES_GEO.thruUtenfor : 0;
      sperre = Math.ceil((naa.x1 + (naa.farge === "print" ? FRES_GEO.klaring : 2 * FRES_GEO.folieKant + FRES_GEO.folieSikker) + ekstra) / res);
    }
    let nett = sperre > 0 ? P.nett.medSperre(sperre) : P.nett;
    // elementer uten folie skal ikke ligge under en foliesone
    if (!b.sone && !P.sperretSoner && P.soner.some((z) => z.farge !== "print" || PRINT_SONE_SPERRES)) {
      const ekstra = FRES_GEO.regSide + 2 * FRES_GEO.regR + FRES_GEO.thruUtenfor + FRES_GEO.klaring;
      nett = P.nett.medRekter(P.soner.filter((z) => z.farge !== "print" || PRINT_SONE_SPERRES).map((z) => z.farge === "print"
        ? [z.x0 - ekstra, z.y0 - FRES_GEO.thruUtenfor - FRES_GEO.klaring, z.x1 + ekstra, z.y1 + FRES_GEO.thruUtenfor + FRES_GEO.klaring] as [number, number, number, number]
        : utvid(foliefelt(z, plate), FRES_GEO.folieSikker)));
      P.sperretSoner = true;
    }
    let best: { s: number; v: Variant; x: number; y: number } | null = null;
    const sorterte = [...b.var].sort((a, c) => st === 0 ? a.kw - c.kw : a.kh - c.kh);
    for (const v of sorterte) {
      // platen blir bare fullere: neste kopi av samme del og vinkel kan ikke ligge foer forrige fant plass
      const nk = `${b.del}|${v.vinkel}|${st}`;
      const f = nett.finn(v, st, best ? Math.floor(best.s / 1e4) : Infinity, P.fra.get(nk));
      if (!f) continue;
      P.fra.set(nk, f);
      const s = st === 0 ? (f[0] + v.kw) * 1e4 + f[1] + v.kh : (f[1] + v.kh) * 1e4 + f[0] + v.kw;
      if (!best || s < best.s) best = { s, v, x: f[0], y: f[1] };
    }
    if (!best) { if (P.pl.length === 0) throw new Error(`${b.del >= 0 ? "Et element" : "Printgruppen"} får ikke plass på platen ${plate.lengde} x ${plate.bredde} mm.`); P.full.add(b.del); return false; }
    if (nett !== P.nett) P.nett = nett;
    P.nett.legg(best.v, best.x, best.y);
    const dx = best.x * res - best.v.ox, dy = best.y * res - best.v.oy;
    const geo = flytt(roter(b.geo, best.v.vinkel), dx, dy);
    P.pl.push({ del: b.del, kopi: b.kopi, vinkel: best.v.vinkel, dx, dy, geo });
    const gx = b.sone === "print" ? bbox(flytt(roter(b.hinder, best.v.vinkel), dx, dy)) : bbox(geo);
    P.maxX = Math.max(P.maxX, bbox(geo)[2]);
    if (b.sone) {
      const z = P.soner[P.soner.length - 1];
      if (z && z.farge === b.sone) { z.x1 = Math.max(z.x1, gx[2]); z.y0 = Math.min(z.y0, gx[1]); z.y1 = Math.max(z.y1, gx[3]); }
      else P.soner.push({ farge: b.sone, x0: gx[0], x1: gx[2], y0: gx[1], y1: gx[3] });
    }
    return true;
  };
  if (platevis) {
    let rest = [...rekkef];
    while (rest.length) {
      const P = nyPlate();
      const igjen: number[] = [];
      for (const bi of rest) if (!prov(P, brikker[bi])) igjen.push(bi);
      if (igjen.length === rest.length) throw new Error("Et element får ikke plass på platen.");
      rest = igjen;
    }
    return plater;
  }
  for (const bi of rekkef) {
    const b = brikker[bi];
    let lagt = false;
    for (let p = 0; p <= plater.length && !lagt; p++) lagt = prov(p === plater.length ? nyPlate() : plater[p], b);
  }
  return plater;
}

/* ------------------------------------------------------------------ */
/* 3. FJERN MEG-felt                                                   */
/* ------------------------------------------------------------------ */

function lokalt(pl: Plassering, mp: MultiPoly) { return roter(flytt(mp, -pl.dx, -pl.dy), -pl.vinkel); }

/** Korteste vei i fritt omraade, 1 mm rutenett, 8 naboer. */
function korteste(fri: Uint8Array, W: number, H: number, start: Uint8Array, mål: Uint8Array): number[] | null {
  const dist = new Float64Array(W * H).fill(Infinity), fra = new Int32Array(W * H).fill(-1);
  const heap: [number, number][] = [];
  const push = (d: number, i: number) => { heap.push([d, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const t = heap[0], l = heap.pop()!; if (heap.length) { heap[0] = l; let c = 0; for (;;) { const a = 2 * c + 1, b = a + 1; let m = c; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return t; };
  for (let i = 0; i < W * H; i++) if (start[i]) { dist[i] = 0; push(0, i); }
  const N: [number, number, number][] = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  while (heap.length) {
    const [d, i] = pop();
    if (d > dist[i]) continue;
    if (mål[i]) { const v: number[] = []; for (let c = i; c >= 0; c = fra[c]) v.push(c); return v.reverse(); }
    const x = i % W, y = (i / W) | 0;
    for (const [ax, ay, w] of N) {
      const nx = x + ax, ny = y + ay;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (!fri[j] && !mål[j]) continue;
      if (d + w < dist[j]) { dist[j] = d + w; fra[j] = i; push(d + w, j); }
    }
  }
  return null;
}

function dp(linje: Pt[], tol: number): Pt[] {
  if (linje.length < 3) return linje;
  const keep = new Uint8Array(linje.length); keep[0] = keep[linje.length - 1] = 1;
  const st: [number, number][] = [[0, linje.length - 1]];
  while (st.length) {
    const [a, b] = st.pop()!;
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = linje[i], [ax, ay] = linje[a], [bx, by] = linje[b];
      const L = Math.hypot(bx - ax, by - ay) || 1e-9;
      const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return linje.filter((_, i) => keep[i]);
}

export function lagFelt(bokstaver: MultiPoly[], gruppe: MultiPoly, merker: Pt[],
                        thru: [number, number, number, number], adv: string[]): MultiPoly {
  const G = FRES_GEO;
  const thruP = rekt(...thru);
  const bleed = buffer(gruppe, G.bleed);
  const mU = union(...merker.map(([x, y]) => sirkel(x, y, G.regR)));
  let felt = union(...bokstaver.map((b) => snitt(buffer(b, G.feltBuffer), thruP)));
  if (!felt.length) return [];
  // broer til ett stykke
  const res = 1, [tx0, ty0, tx1, ty1] = thru;
  const W = Math.ceil((tx1 - tx0) / res), H = Math.ceil((ty1 - ty0) / res);
  for (const bredde of G.bro) {
    const m = bredde / 2 + G.feltTilBleed + 0.8;
    const fri = rastrer(diff(rekt(tx0 + m, ty0 + m, tx1 - m, ty1 - m), buffer(bleed, m), buffer(mU, m)), W, H, tx0, ty0, res);
    let u = felt, ok = true, runder = 0;
    while (u.length > 1 && runder++ < 40) {
      const a = [u[0]], resten = u.slice(1);
      const s = rastrer(a, W, H, tx0, ty0, res), mål = rastrer(resten, W, H, tx0, ty0, res);
      const vei = korteste(fri, W, H, s, mål);
      if (!vei) { ok = false; break; }
      const linje: Pt[] = vei.map((i) => [tx0 + (i % W + 0.5) * res, ty0 + (((i / W) | 0) + 0.5) * res]);
      let bro: MultiPoly | null = null;
      for (const tol of [6, 4, 3, 2, 1, 0.5]) {
        const b = stripe(dp(linje, tol), bredde);
        if (avstand(b, bleed) >= G.feltTilBleed && avstand(b, mU) >= G.feltTilBleed && !diff(b, thruP).length) { bro = b; break; }
      }
      if (!bro) { ok = false; break; }
      u = union(u, bro);
    }
    if (ok && u.length <= 1) { felt = u; break; }
    if (bredde === G.bro[G.bro.length - 1]) { felt = u; adv.push(`FJERN MEG-feltene kunne ikke kobles til ett stykke (${u.length} biter).`); }
  }
  const lov = diff(thruP, buffer(bleed, G.feltTilBleed), buffer(mU, G.feltTilBleed));
  felt = snitt(buffer(buffer(felt, 4), -4), lov);
  // ingen smal stripe folie mellom feltet og thru-linjen
  const utenfor = diff(rekt(tx0 - 50, ty0 - 50, tx1 + 50, ty1 + 50), thruP);
  const før = felt;
  felt = snitt(diff(buffer(buffer(union(felt, utenfor), G.feltMin / 2), -G.feltMin / 2), utenfor), lov)
    .filter((p) => snitt([p], før).length);
  // ingen del av feltet tynnere enn feltMin
  for (let it = 0; it < 8; it++) {
    const op = buffer(buffer(felt, -G.feltMin / 2 - 0.05, false), G.feltMin / 2 + 0.05, false);
    const tynt = buffer(diff(felt, op), -0.01).filter((q) => arealMp([q]) > 0.05);
    if (!tynt.length) break;
    // en kile der kiss-linjen moeter thru-linjen skraatt rettes ut til 90 grader
    const vedThru = (q: Poly) => { const [a, b2, c, d] = bbox([q]); return a - tx0 < 0.1 || b2 - ty0 < 0.1 || tx1 - c < 0.1 || ty1 - d < 0.1; };
    const tillegg = tynt.map((q) => {
      if (!vedThru(q)) return buffer([q], G.feltMin / 2 + 0.3);
      const [a, b2, c, d] = bbox([q]), e = G.feltMin;
      return rekt(a - e, b2 - e, c + e, d + e);
    });
    felt = snitt(union(felt, ...tillegg), lov);
    felt = snitt(buffer(buffer(felt, 3, false), -3, false), lov);
  }
  return forenkle(felt, 0.1);
}

/** Kiss-linjen: feltets kant, men ikke der den ligger paa thru-linjen. */
export function kissLinjer(felt: MultiPoly, thru: [number, number, number, number]): Pt[][] {
  const [x0, y0, x1, y1] = thru, e = 0.02;
  const paaThru = (p: Pt) => Math.abs(p[0] - x0) < e || Math.abs(p[0] - x1) < e || Math.abs(p[1] - y0) < e || Math.abs(p[1] - y1) < e;
  const ut: Pt[][] = [];
  for (const poly of felt) for (const r0 of poly) {
    const r = r0[0][0] === r0[r0.length - 1][0] && r0[0][1] === r0[r0.length - 1][1] ? r0.slice(0, -1) : r0;
    const n = r.length;
    const segOk = (i: number) => !(paaThru(r[i]) && paaThru(r[(i + 1) % n]) &&
      (Math.abs(r[i][0] - r[(i + 1) % n][0]) < e || Math.abs(r[i][1] - r[(i + 1) % n][1]) < e));
    const ok = Array.from({ length: n }, (_, i) => segOk(i));
    if (ok.every(Boolean)) { ut.push([...r, r[0]]); continue; }
    let s = ok.findIndex((v) => !v);
    let cur: Pt[] = [];
    for (let t = 1; t <= n; t++) {
      const i = (s + t) % n;
      if (ok[i]) { if (!cur.length) cur.push(r[i]); cur.push(r[(i + 1) % n]); }
      else if (cur.length) { ut.push(cur); cur = []; }
    }
    if (cur.length) ut.push(cur);
  }
  return ut;
}

/* ------------------------------------------------------------------ */
/* 4. Teksten i feltet                                                 */
/* ------------------------------------------------------------------ */

const L1 = "FJERN MEG FØR FRESING", L2 = "PLEASE REMOVE BEFORE MILLING";

function tekstBlokk(size: number) {
  const linje = (t: string, s: number) => {
    let w = 0; for (const ch of t) w += (FONT.g[ch]?.w ?? 0) * s / FONT.upm; return w;
  };
  const s2 = size * 0.55, w1 = linje(L1, size), w2 = linje(L2, s2), w = Math.max(w1, w2);
  return { w, w1, w2, s2, y0: -size * 0.95 - s2 * 0.25, y1: size * 0.75 };
}

function tekstOps(size: number, a: number, px: number, py: number): string {
  const b = tekstBlokk(size), cx = b.w / 2, cy = (b.y0 + b.y1) / 2;
  const ca = Math.cos(a * Math.PI / 180), sa = Math.sin(a * Math.PI / 180);
  const T = (x: number, y: number) => { const u = x - cx, v = y - cy; return `${(u * ca - v * sa + px).toFixed(3)} ${(u * sa + v * ca + py).toFixed(3)}`; };
  let ut = "";
  const skriv = (t: string, s: number, x0: number, y: number) => {
    let x = x0; const sc = s / FONT.upm;
    for (const ch of t) {
      const g = FONT.g[ch]; if (!g) continue;
      for (const o of g.o) {
        const op = o[0] as string, v = o.slice(1) as number[];
        const P = (i: number) => T(x + v[i] * sc, y + v[i + 1] * sc);
        if (op === "m") ut += `${P(0)} m\n`; else if (op === "l") ut += `${P(0)} l\n`;
        else if (op === "c") ut += `${P(0)} ${P(2)} ${P(4)} c\n`; else ut += "h\n";
      }
      x += g.w * sc;
    }
  };
  skriv(L1, size, (b.w - b.w1) / 2, 0);
  skriv(L2, b.s2, (b.w - b.w2) / 2, -size * 0.95);
  return ut;
}

export function plasserTekst(felt: MultiPoly): { ops: string; size: number } | null {
  const inner = buffer(felt, -1.5);
  if (!inner.length) return null;
  const [x0, y0, x1, y1] = bbox(inner), res = 1;
  const W = Math.ceil((x1 - x0) / res) + 1, H = Math.ceil((y1 - y0) / res) + 1;
  const m = rastrer(buffer(inner, -0.75), W, H, x0, y0, res);
  const inne = (x: number, y: number) => { const i = Math.floor((x - x0) / res), j = Math.floor((y - y0) / res); return i >= 0 && j >= 0 && i < W && j < H && m[j * W + i] === 1; };
  const vinkler = new Set<number>(); for (let a = -90; a <= 90; a += 5) vinkler.add(a);
  for (const p of inner) { const r = p[0]; for (let i = 0; i + 1 < r.length; i++) { const dx = r[i + 1][0] - r[i][0], dy = r[i + 1][1] - r[i][1]; if (Math.hypot(dx, dy) > 40) { let a = Math.round(Math.atan2(dy, dx) * 180 / Math.PI); if (a > 90) a -= 180; if (a < -90) a += 180; vinkler.add(a); } } }
  const punkt: Pt[] = []; for (let x = x0; x <= x1; x += 4) for (let y = y0; y <= y1; y += 4) if (inne(x, y)) punkt.push([x, y]);
  const prov = (size: number): [number, number, number] | null => {
    const b = tekstBlokk(size), hw = b.w / 2, hh = (b.y1 - b.y0) / 2;
    const prøver: Pt[] = []; for (let u = -hw; u <= hw + 1e-9; u += Math.min(2, hw)) for (let v = -hh; v <= hh + 1e-9; v += Math.min(2, hh)) prøver.push([u, v]);
    for (const a of vinkler) {
      const ca = Math.cos(a * Math.PI / 180), sa = Math.sin(a * Math.PI / 180);
      const rot = prøver.map(([u, v]) => [u * ca - v * sa, u * sa + v * ca] as Pt);
      for (const [px, py] of punkt) if (rot.every(([u, v]) => inne(px + u, py + v))) return [a, px, py];
    }
    return null;
  };
  let lo = 3, hi = 60, best: [number, number, number, number] | null = null;
  if (!prov(lo)) return null;
  while (hi - lo > 0.5) { const mid = (lo + hi) / 2; const r = prov(mid); if (r) { lo = mid; best = [mid, ...r]; } else hi = mid; }
  if (!best) { const r = prov(lo)!; best = [lo, ...r]; }
  const [size, a, px, py] = best;
  return { ops: tekstOps(size, a, px, py), size };
}

/* ------------------------------------------------------------------ */
/* 5. Hele jobben                                                      */
/* ------------------------------------------------------------------ */

/** stoerste sett som proeves ved flere stk */
export const SETT_MAKS = 6;
/** gir hele antallet samlet saa faa ulike filer, proeves ikke sett */
export const SETT_FAA_FILER = 4;

/** signatur for en plate: like plater blir én fil med antall */
export function plateSignatur(p: PlateUtlegg): string {
  return JSON.stringify(p.plasseringer.map((q) => [q.del, q.vinkel, q.dx.toFixed(2), q.dy.toFixed(2)]).sort()) + (p.felt ? "f" : "");
}
function ulikeFiler(j: FresJobb): number {
  return new Set(j.plater.map(plateSignatur)).size + new Set(j.plater.filter((p) => p.merker.length).map(plateSignatur)).size;
}

/**
 * Ved flere stk legges et sett med k logoer ut og kjoeres flere ganger, med antall i filnavnet,
 * i stedet for 30 til 40 ulike filer (Eirik 27.11.2026). k = 1 til 6. Valgt: faerrest plater,
 * deretter faerrest ulike filer. Et sett som bruker inntil 1 plate mer, men halverer filene, vinner.
 * Resten (antall delt paa k) legges ut som eget sett. Det lages aldri flere logoer enn bestilt.
 */
type Lest = Awaited<ReturnType<typeof lesDeler>>;

/**
 * Elementer som ikke faar plass rett paa platen, kan skjoetes (Eirik 27.11.2026). Motoren regner jobben
 * med elementet helt (gjerne paa skraa) og delt i saa faa stykker som mulig, og deler bare naar det
 * sparer mer enn skjotGrenseKr i innpris. Kuttet gaar paa tvers av elementets lengderetning der
 * tverrsnittet er minst, innenfor +-15 % rundt den jevne delingen. Skjoeten koster bare maskintid.
 */
function delLange(L: Lest, plate: FresPlate, medPrint: boolean): { L: Lest; skjot: { del: number; stykker: number; kuttMm: number[] }[]; nyttFra: Map<number, number> } | null {
  const G = FRES_GEO;
  const marg = medPrint ? G.platekant + G.regSide + 2 * G.regR + G.thruUtenfor + 2 : G.platekant;
  const Lu = plate.lengde - 2 * marg - G.klaring, Bu = plate.bredde - 2 * G.platekant - G.klaring;
  const passerRett = (w: number, h: number) => (w <= Lu && h <= Bu) || (h <= Lu && w <= Bu);
  const skjot: { del: number; stykker: number; kuttMm: number[] }[] = [];
  const nyttFra = new Map<number, number>();
  const deler: Del[] = [];
  let nesteId = Math.max(...L.deler.map((d) => d.id)) + 1;
  for (const d of L.deler) {
    const [x0, y0, x1, y1] = bbox(d.geo), w = x1 - x0, h = y1 - y0;
    if (passerRett(w, h)) { deler.push(d); continue; }
    const langs = w >= h, lengde = langs ? w : h, tvers = langs ? h : w;
    if (tvers > Lu) { deler.push(d); continue; }   // for bred uansett: deles ikke paa langs
    const maks = tvers <= Bu ? Lu : Bu;            // stykket ligger med lengden langs platen, eller paa tvers
    const n = Math.ceil(lengde / maks);
    const start = langs ? x0 : y0;
    const kutt: number[] = [];
    for (let k = 1; k < n; k++) {
      const mål = start + (lengde * k) / n, vindu = 0.15 * lengde / n;
      let best = { p: mål, a: Infinity };
      for (let p = mål - vindu; p <= mål + vindu; p += 2) {
        const sl = langs ? rekt(p - 0.5, y0 - 1, p + 0.5, y1 + 1) : rekt(x0 - 1, p - 0.5, x1 + 1, p + 0.5);
        const a = arealMp(snitt(d.geo, sl));
        if (a < best.a - 1e-6 || (Math.abs(a - best.a) < 1e-6 && Math.abs(p - mål) < Math.abs(best.p - mål))) best = { p, a };
      }
      kutt.push(best.p);
    }
    // stykkene maa faa plass rett; ellers jevn deling
    const grenser = [start - 1, ...kutt, start + lengde + 1];
    if (grenser.slice(1).some((g, i) => g - grenser[i] - 2 > maks)) for (let k = 1; k < n; k++) kutt[k - 1] = start + (lengde * k) / n;
    const g2 = [start - 1, ...kutt, start + lengde + 1];
    const biter = g2.slice(1).map((g, i) => snitt(d.geo, langs ? rekt(g2[i], y0 - 1, g, y1 + 1) : rekt(x0 - 1, g2[i], x1 + 1, g))).filter((mp) => mp.length);
    if (biter.length < 2) { deler.push(d); continue; }
    biter.forEach((mp, i) => {
      const id = i === 0 ? d.id : nesteId++;
      deler.push({ ...d, id, opphav: d.id, geo: mp, areal: arealMp(mp), omkrets: omkretsMp(mp), objekter: mp.length, hull: mp.reduce((s2, pg) => s2 + pg.length - 1, 0) });
      if (i > 0) nyttFra.set(id, d.id);
    });
    skjot.push({ del: d.id, stykker: biter.length, kuttMm: kutt.map((p) => Math.round(p - start)) });
  }
  if (!skjot.length) return null;
  const grupper = L.grupper.map((g) => ({ ...g, deler: [...g.deler, ...[...nyttFra.entries()].filter(([, o]) => g.deler.includes(o)).map(([nId]) => nId)] }));
  return { L: { ...L, deler, grupper }, skjot, nyttFra };
}

export async function planleggFres(b: FresBestilling): Promise<FresJobb> {
  // folie med regmerker (Eirik 10.12.2026): elementer med flere farger i folie legges ut som en printgruppe med
  // regmerker, og folien skjæres med negative regmerker og legges paa foer fresing. Bare naar alt faar ett
  // oppsett og ingenting annet printes; ellers lagvis etter fresingen som foer.
  if (b.delFolieReg && b.delValg && Object.keys(b.delFolieReg).length) {
    const regIds = Object.keys(b.delFolieReg).map(Number);
    // alt i en farge i samme fil (Eirik 11.12.2026): elementer i én farge med en kode som også er i
    // folien med regmerker, går inn i samme oppsett i stedet for å få sitt eget felt
    const regKoder = new Set(regIds.flatMap((id) => Object.values(b.delFolieReg![id])).filter((v) => v !== "negativt"));
    const enfarge = Object.entries(b.delFolie ?? {}).filter(([id, k]) => !regIds.includes(+id) && b.delValg?.[+id] === "folie" && regKoder.has(k)).map(([id]) => +id);
    const ids = [...regIds, ...enfarge];
    const annenPrint = Object.entries(b.delValg).some(([id, v]) => v === "print" && !ids.includes(+id));
    let grunn = annenPrint ? "andre elementer printes" : "";
    if (!annenPrint) {
      const dv: Record<number, "print" | "folie" | "ingen"> = { ...b.delValg }; for (const id of ids) dv[id] = "print";
      const dlf = Object.fromEntries(Object.entries(b.delLagFolie ?? {}).filter(([id]) => !ids.includes(+id)));
      const bR: FresBestilling = { ...b, enGruppe: true, delValg: dv, delLagFolie: Object.keys(dlf).length ? dlf : undefined };
      const jR = await planleggFresUtenLag(bR);
      // én logo (gruppe) eller flere stk (plateprint, ett folieoppsett per plate, 11.12.2026)
      const enLogo = jR.modus === "gruppe" && !!jR.gruppe && !!jR.thru && !jR.sett;
      const flereStk = jR.modus === "plateprint" && jR.plater.some((p) => p.merker.length) && jR.plater.every((p) => !p.merker.length || !!p.thru);
      if ((enLogo || flereStk) && !jR.skjot) {
        const kart: Record<string, string> = {};
        for (const id of regIds) Object.assign(kart, b.delFolieReg[id]);
        for (const id of enfarge) { const d = jR.deler.find((x) => x.id === id || x.opphav === id); const h = d?.farge?.toUpperCase(); if (h && !kart[h]) kart[h] = b.delFolie![id]; }
        // bunnen: koden som ligger under alt (ytterkanten), ellers den med stoerst flate
        const bunnHex = regIds.map((id) => jR.deler.find((d) => d.id === id)?.bunn?.toUpperCase()).find((h) => h && kart[h] && kart[h] !== "negativt");
        const koder = [...new Set(Object.values(kart).filter((v) => v !== "negativt"))];
        const bunn = bunnHex ? kart[bunnHex] : koder[0];
        if (bunn) {
          const lag = bR.delLagFolie ? await lagvis(bR, jR) : null;
          return { ...jR, folieReg: { kart, bunn, koder: [bunn, ...koder.filter((k) => k !== bunn)], fler: regIds },
            advarsler: [...jR.advarsler, ...(lag?.advarsler ?? [])], ...(lag ? { lag: lag.lag } : {}) };
        }
      }
      grunn = "elementene ikke får ett oppsett med regmerker";
    }
    const j0 = await planleggFresUtenLag(b);
    const lag0 = await lagvis(b, j0);
    const adv0 = [...j0.advarsler, `Folien skjæres lagvis og legges på etter fresingen, fordi ${grunn}.`, ...(lag0?.advarsler ?? [])];
    return { ...j0, advarsler: adv0, ...(lag0 ? { lag: lag0.lag } : {}) };
  }
  const j = await planleggFresUtenLag(b);
  const lag = await lagvis(b, j);
  if (!lag) return j;
  const adv = [...j.advarsler, ...lag.advarsler];
  return { ...j, advarsler: adv, lag: lag.lag };
}

/**
 * Element med flere farger og innfarget folie (Eirik 27.11.2026, Byggoppdrag): som i utskåret folie-motoren.
 * Fargen som danner ytterkanten ligger over platen og freses med den. Fargene oppå skjæres lagvis i
 * utskåret folie-motoren (kjorJobb) og legges paa etter fresingen: ytterkantfargen settes til «negativt»,
 * saa den faller bort der, og det nederste av de andre lagene fylles under det som ligger oppå.
 */
async function lagvis(b: FresBestilling, j: FresJobb): Promise<{ lag: NonNullable<FresJobb["lag"]>; advarsler: string[] } | null> {
  if (!b.delLagFolie || !b.delValg) return null;
  const L = await lesDeler(b.pdf, b.breddeMm);
  if (L.gradient) return null;   // gradienter kan ikke skjæres i folie, lagvis eller ikke
  const navnAv = new Map<number, string>(); for (const g of grupper(L.deler)) for (const id of g.deler) navnAv.set(id, g.navn);
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const naer = (a: string, c: string) => { const x = rgb(a), y = rgb(c); return Math.max(...x.map((v, i) => Math.abs(v - y[i]))); };
  const linjer: any[] = [], adv: string[] = [];
  let stk = 0;
  const farger = new Set<string>();
  for (const d of j.deler) {
    const orig = d.opphav ?? d.id;
    const kart = b.delLagFolie[orig], od = L.deler.find((x) => x.id === orig);
    if (!kart || !od?.flerfarget || !od.farger) continue;
    // hele stabelen paa plotteren (Eirik 04.12.2026, B-soeylen i Byggoppdrag): har bunnfargen selv en kode i
    // kartet, ligger den ikke som felt paa platen, og et negativt utskjaert motiv gaar gjennom alle lagene
    const somFelt = (b.delValg[d.id] ?? b.delValg[orig]) === "folie";
    const bunnILag = !somFelt && !!kart[od.bunn ?? od.farge];
    if (!bunnILag && !somFelt) continue;
    const n = j.plater.reduce((a, p) => a + p.plasseringer.filter((q) => q.del === d.id).length, 0);
    if (!n) continue;
    const pdf = await lagPdf(d.geo, L.lag);
    const an = await analyserFil(pdf);
    const folier = an.farger.map((f) => {
      const hx = od.farger!.reduce((a, c) => naer(c.hex, f.hex) < naer(a.hex, f.hex) ? c : a).hex;
      if (!bunnILag && naer(hx, od.bunn ?? od.farge) < 8) return "negativt" as const;
      const kode = kart[hx];
      if (kode === "negativt") return "negativt" as const;
      if (!kode) { adv.push(`${navnAv.get(orig) ?? "Et element"}: fargen ${hx} mangler foliekode og slås sammen med en annen farge.`); return null; }
      farger.add(hx);
      return { kode, hex: hx, breddeMm: 1260 };
    });
    if (!folier.some((f) => f && f !== "negativt")) continue;   // ingenting å legge oppå
    const [x0, , x1] = bbox(d.geo);
    linjer.push({ navn: `${navnAv.get(orig) ?? d.navn}${d.opphav !== undefined ? ` del ${d.id}` : ""}`, pdf, breddeMm: x1 - x0, antall: n, folier, lagvis: true });
    stk += n;
  }
  if (!linjer.length) return null;
  const r = await kjorJobb({ jobb: `${b.ordrenr} ${b.produkt ?? "Logo"}`, linjer });
  // bare det et menneske maa gjoere noe med (Eirik 27.11.2026)
  for (const a of r.advarsler) if (!/Kundeskisse|lerret|disclaimer|dreid|ytterkanten og er lagt i bunn/i.test(a)) adv.push(a);
  return {
    lag: { ark: r.ark.map((k: any) => ({ kode: k.foliekode, breddeMm: k.breddeMm, lengdeMm: k.lengdeMm })), stk, farger: farger.size,
      filer: r.filer.filter((f: any) => f.slag === "produksjon").map((f: any) => ({ navn: f.navn, data: f.bytes })) },
    advarsler: adv,
  };
}

/** Elementet som egen PDF, fargene malt nedenfra og opp (som i logoen), i mm-maal. */
async function lagPdf(geo: MultiPoly, lag: { hex: string; hvit: boolean; flate: MultiPoly }[]): Promise<Uint8Array> {
  const [x0, y0, x1, y1] = bbox(geo), k = 72 / 25.4;
  const doc = await PDFDocument.create();
  const page = doc.addPage([(x1 - x0) * k, (y1 - y0) * k]);
  let s = "";
  for (const l of [...lag].reverse()) {
    const del = snitt(geo, l.flate);
    if (!del.length) continue;
    const [r, g, bl] = [1, 3, 5].map((i) => (parseInt((l.hvit ? "#FFFFFF" : l.hex).slice(i, i + 2), 16) / 255).toFixed(4));
    s += `${r} ${g} ${bl} rg\n`;
    for (const p of del) for (const ring of p) ring.forEach(([x, y], i) => { s += `${((x - x0) * k).toFixed(3)} ${((y - y0) * k).toFixed(3)} ${i ? "l" : "m"}\n`; });
    s += "f*\n";
  }
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(s)));
  return await doc.save();
}

async function planleggFresUtenLag(b: FresBestilling): Promise<FresJobb> {
  const L = await lesFor(b);
  const medPrint = !!(b.delValg && Object.values(b.delValg).includes("print")) || !!(b.fargeValg && Object.values(b.fargeValg).includes("print"));
  const delt = delLange(L, b.plate, medPrint);
  if (!delt) return planleggMedDeler(b, L);
  const satser: FresSatser = { ...STD_SATSER, ...(b.satser ?? {}) };
  const pris = (j: FresJobb) => prisFres(j, b.plate, { antall: Math.max(1, b.antall ?? 1), fals: !!b.fals }, satser).innpris;
  let hel: FresJobb | null = null;
  try { hel = await planleggMedDeler(b, L); } catch { hel = null; }   // faar ikke plass helt: skjoet uansett
  // stykkene arver valget (print, folie, foliekode) til elementet de er kuttet fra
  const dv = b.delValg ? { ...b.delValg } : undefined, df = b.delFolie ? { ...b.delFolie } : undefined;
  for (const [nId, o] of delt.nyttFra) { if (dv && o in dv) dv[nId] = dv[o]; if (df && o in df) df[nId] = df[o]; }
  const L2 = await lesFor(b);   // fersk kopi, planleggingen endrer delene
  const d2 = delLange(L2, b.plate, medPrint)!;
  const skjoet = await planleggMedDeler({ ...b, delValg: dv, delFolie: df }, d2.L);
  const sparer = hel ? pris(hel) - pris(skjoet) : Infinity;
  if (hel && sparer <= (satser.skjotGrenseKr ?? 300)) return hel;
  const adv = [...skjoet.advarsler];
  for (const s2 of d2.skjot) adv.push(`Et element på ${Math.round(Math.max(...[bbox(L2.deler.find((d) => d.id === s2.del)!.geo)].map(([a0, b0, a1, b1]) => Math.max(a1 - a0, b1 - b0))))} mm er skjøtt i ${s2.stykker} deler (kutt ${s2.kuttMm.join(" og ")} mm fra kanten)${hel ? `, sparer ${Math.round(sparer)} kr i innpris` : ", fordi det ikke får plass helt"}.`);
  return { ...skjoet, advarsler: adv, skjot: d2.skjot.map((s2) => ({ ...s2, sparerKr: hel ? Math.round(sparer) : 0 })) };
}

async function planleggMedDeler(b: FresBestilling, L: Lest): Promise<FresJobb> {
  const n = Math.max(1, b.antall ?? 1);
  if (n === 1) return planleggEtSett(b, L);
  const sett = new Map<number, FresJobb>();
  const kjor = async (k: number) => { if (!sett.has(k)) sett.set(k, await planleggEtSett({ ...b, antall: k, flereStk: true }, L)); return sett.get(k)!; };
  const kand: { k: number; r: number; J: FresJobb; R: FresJobb | null; plater: number; filer: number }[] = [];
  // hele antallet samlet er ogsaa en kandidat (smaa logoer: mange per plate); gir det faa filer, er det svaret
  const alle = await kjor(n);
  kand.push({ k: n, r: 0, J: alle, R: null, plater: alle.plater.length, filer: ulikeFiler(alle) });
  if (kand[0].filer > SETT_FAA_FILER) for (let k = 1; k <= Math.min(SETT_MAKS, n - 1); k++) {
    const J = await kjor(k), r = n % k, R = r ? await kjor(r) : null;
    kand.push({ k, r, J, R, plater: Math.floor(n / k) * J.plater.length + (R ? R.plater.length : 0), filer: ulikeFiler(J) + (R ? ulikeFiler(R) : 0) });
  }
  kand.sort((a, c) => a.plater - c.plater || a.filer - c.filer);
  let v = kand[0];
  const billig = kand.filter((c) => c.plater <= v.plater + 1 && c.filer * 2 <= v.filer).sort((a, c) => a.filer - c.filer || a.plater - c.plater)[0];
  if (billig) v = billig;
  const ganger = Math.floor(n / v.k);
  const plater: PlateUtlegg[] = [];
  for (let g = 0; g < ganger; g++) plater.push(...v.J.plater);
  if (v.R) plater.push(...v.R.plater);
  const adv = [...new Set([...v.J.advarsler, ...(v.R?.advarsler ?? [])])];
  return { ...v.J, plater, advarsler: adv, sett: { k: v.k, ganger, rest: v.r, plater: v.plater, filer: v.filer } };
}

export async function planleggEtSett(b: FresBestilling & { flereStk?: boolean }, L: Awaited<ReturnType<typeof lesDeler>>): Promise<FresJobb> {
  const adv: string[] = [];
  // plateskilt: teksten printes med resten av artboardet, den skal ikke freses
  if (L.levendeTekst && !b.plateskilt) adv.push("Logoen har levende tekst som ikke er gjort om til kurver. Den er IKKE med i fresefilene.");
  const antall = Math.max(1, b.antall ?? 1);
  const lik = (a: string, c: string) => {
    if (c === "klar") return false;
    const h = (x: string) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
    const p = h(a), q = h(c); return Math.max(...p.map((v, i) => Math.abs(v - q[i]))) < 60;
  };
  let modus: FresJobb["modus"] = "gruppe";
  let folieFarge: string | undefined, folieFarger: string[] | undefined;
  let fargeValg = b.fargeValg;
  if (!fargeValg && b.overflate) {
    fargeValg = {};
    for (const d of L.deler) fargeValg[d.farge] = b.overflate === "print" ? (d.farget ? "print" : "ingen")
      : b.overflate === "folie" ? (b.plateFarge && lik(d.farge, b.plateFarge) ? "ingen" : "folie") : "ingen";
  }
  let folieDeler: Del[] = [];
  const soneNokkel = new Map<number, string>();
  if (b.delValg) {
    // prosjektlederen har valgt per element (Eirik 27.11.2026). Print gjelder alle farger, også hvit.
    for (const d of L.deler) {
      const v = b.delValg[d.id] ?? "ingen";
      d.print = v === "print";
      if (v === "folie") { folieDeler.push(d); soneNokkel.set(d.id, b.delFolie?.[d.id] || d.farge); }
    }
    const printet = L.deler.filter((d) => d.print);
    const gr = grupper(L.deler).filter((g) => g.deler.some((id) => printet.some((d) => d.id === id)));
    if (printet.length) {
      const [x0, y0, x1, y1] = bbox(union(...printet.map((d) => d.geo)));
      const plass = Math.min(Math.max(x1 - x0, y1 - y0) + 40, Math.min(x1 - x0, y1 - y0) + 40);
      const passer = Math.max(x1 - x0, y1 - y0) + 40 <= b.plate.lengde && Math.min(x1 - x0, y1 - y0) + 40 <= b.plate.bredde;
      // flere eksemplarer: alle printede elementer paa en plate i ett printoppsett med fem regmerker,
      // ikke fem regmerker per logo (Eirik 27.11.2026)
      const flere = (b.antall ?? 1) > 1 || !!b.flereStk;
      if ((gr.length > 1 && !b.enGruppe) || !passer || flere) {
        modus = "plateprint";
      }
      void plass;
    } else if (folieDeler.length) modus = "folie";
  } else if (fargeValg) {
    // valgt i skjemaet, farge for farge (Eirik 27.11.2026: sort kan printes mens rødt skjæres)
    if (L.gradient && Object.values(fargeValg).includes("folie")) adv.push("Logoen har gradienter. Innfarget folie gir én flat farge per element (fargen som dekker mest).");
    for (const d of L.deler) {
      const v = fargeValg[d.farge] ?? (d.farget ? "print" : "ingen");
      if (d.flerfarget && v === "folie") adv.push(`Et element har flere farger og skjæres i én innfarget folie (fargen som dekker mest, ${d.farge}).`);
      d.print = v === "print";
      if (v === "folie") folieDeler.push(d);
    }
    const feil = b.plateFarge ? L.deler.filter((d) => !d.print && !folieDeler.includes(d) && !lik(d.farge, b.plateFarge!)) : [];
    if (feil.length) adv.push(`${feil.length} element${feil.length > 1 ? "er" : ""} er ${[...new Set(feil.map((d) => d.farge))].join(", ")} i logoen, men har verken print eller folie. De får platens farge.`);
    if (!L.deler.some((d) => d.print) && folieDeler.length) modus = "folie";
  } else {
    // automatisk: print ved gradient eller flere farger i samme element, ellers innfarget folie
    const avvik = b.plateFarge ? L.deler.filter((d) => !d.print && !lik(d.farge, b.plateFarge!)) : [];
    if (avvik.length && L.deler.some((d) => d.print)) {
      modus = "plateprint";
      for (const d of L.deler) d.print = true;
    } else if (avvik.length) {
      modus = "folie";
      folieDeler = avvik;
    }
  }
  const nk = (d: Del) => soneNokkel.get(d.id) ?? d.farge;
  if (folieDeler.length) {
    folieFarger = [...new Set(folieDeler.map(nk))]
      .sort((x, y) => folieDeler.filter((d) => nk(d) === y).reduce((s2, d) => s2 + d.areal, 0) - folieDeler.filter((d) => nk(d) === x).reduce((s2, d) => s2 + d.areal, 0));
    folieFarge = folieFarger[0];
  }
  const soneAv = new Map(folieDeler.map((d) => [d.id, soneNokkel.get(d.id) ?? d.farge]));
  // printplater og hvite elementer hver for seg (Eirik 01.12.2026, Innovex 6200): regmerkene legges etter
  // utlegget, så et hvitt element kunne havne under et regmerke (0 mm) eller under printet. De printede
  // elementene legges ut alene, de andre på egne plater uten print.
  if (modus === "plateprint" && b.delValg && !folieDeler.length && L.deler.some((d) => d.print) && L.deler.some((d) => !d.print)) {
    const del = (pr: boolean) => { const D = L.deler.filter((d) => d.print === pr); return { ...L, deler: D, grupper: grupper(D) }; };
    const dvP = Object.fromEntries(L.deler.filter((d) => d.print).map((d) => [d.id, "print" as const]));
    const dvH = Object.fromEntries(L.deler.filter((d) => !d.print).map((d) => [d.id, "ingen" as const]));
    const jp = await planleggEtSett({ ...b, delValg: dvP }, del(true) as any);
    const jh = await planleggEtSett({ ...b, delValg: dvH }, del(false) as any);
    return { ...jp, modus: "plateprint", deler: L.deler, plater: [...jp.plater, ...jh.plater], advarsler: [...new Set([...adv, ...jp.advarsler, ...jh.advarsler])] };
  }
  PRINT_SONE_SPERRES = modus === "plateprint";
  // regmerkene ligger ute langs platens lengde (liggende x), med dobbeltmerket ytterst
  KANT_X = modus === "plateprint" ? FRES_GEO.platekant + FRES_GEO.regSide + 4 * FRES_GEO.regR + 6 + FRES_GEO.thruUtenfor + 2 : FRES_GEO.platekant;
  KANT_Y = FRES_GEO.platekant;
  const printDeler = modus === "plateprint" ? [] : L.deler.filter((d) => d.print);
  const gruppe = printDeler.length ? union(...printDeler.map((d) => d.geo)) : null;
  let merker: Pt[] = [], thru: [number, number, number, number] | null = null;
  // printgruppen dreies ikke fritt (Eirik 04.12.2026): dobbeltmerket skal havne nede til hoyre paa den
  // staaende platen, saa gruppen ligger som tegnet, eller dreid 90 grader naar den bare faar plass slik
  let gruppeV = 0;
  if (gruppe) {
    const [g0, h0, g1, h1] = bbox(gruppe), gw = g1 - g0 + 60, gh = h1 - h0 + 60;
    if (!(gw <= b.plate.lengde && gh <= b.plate.bredde) && gh <= b.plate.lengde && gw <= b.plate.bredde) gruppeV = 90;
    const r = regmerker(roter(gruppe, gruppeV));
    const v = -gruppeV, tilbake = (p: Pt): Pt => { const a = v * Math.PI / 180; return [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)]; };
    merker = r.sentre.map(tilbake);
    const hj = [[r.thru[0], r.thru[1]], [r.thru[2], r.thru[1]], [r.thru[2], r.thru[3]], [r.thru[0], r.thru[3]]].map((q) => tilbake(q as Pt));
    thru = [Math.min(...hj.map((q) => q[0])), Math.min(...hj.map((q) => q[1])), Math.max(...hj.map((q) => q[0])), Math.max(...hj.map((q) => q[1]))];
    const bT = thru[2] - thru[0], hT = thru[3] - thru[1];
    if (Math.min(bT, hT) > FRES_GEO.maksPrint) adv.push(`Printflaten er ${bT.toFixed(0)} x ${hT.toFixed(0)} mm, bredere enn ${FRES_GEO.maksPrint} mm på begge ledd.`);
  }
  const brikker: Brikke[] = [];
  // hinderet regnes én gang per del; kopiene deler det, og dermed de dreide kjernene
  const gruppeHinder = gruppe ? union(buffer(gruppe, B), buffer(union(...merker.map(([x, y]) => sirkel(x, y, FRES_GEO.regR))), B)) : null;
  const delHinder = new Map(L.deler.map((d) => [d.id, (d as any).hinder ??= buffer(d.geo, B)]));
  const vinkler15: number[] = []; for (let a = 0; a < 360; a += 15) vinkler15.push(a);
  for (let c = 0; c < antall; c++) {
    if (gruppe) brikker.push({ del: -1, kopi: c, geo: gruppe, hinder: gruppeHinder!, vinkler: [gruppeV], ar: 1e12, sone: soneAv.size ? "print" : undefined });
    const blandet = modus === "plateprint" && L.deler.some((d) => !d.print);
    for (const d of L.deler) if (!d.print || modus === "plateprint") {
      brikker.push({ del: d.id, kopi: c, geo: d.geo, hinder: delHinder.get(d.id)!, vinkler: vinkler15, ar: d.areal, sone: blandet && d.print ? "print" : soneAv.get(d.id) });
    }
  }
  // rekkefolger: stoerst forst, saa tilfeldige (fast fro), to strategier
  const idx = brikker.map((_, i) => i);
  const store = [...idx].sort((a, c) => brikker[c].ar - brikker[a].ar);
  const rekker = [store, idx];
  let fro = 1; const rnd = () => (fro = (fro * 16807) % 2147483647) / 2147483647;
  const forsok = b.forsok ?? 6;
  for (let i = 0; i < forsok; i++) {
    const g = store.filter((j) => brikker[j].del < 0), r = store.filter((j) => brikker[j].del >= 0);
    for (let k = r.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [r[k], r[j]] = [r[j], r[k]]; }
    rekker.push([...g, ...r]);
  }
  if (soneAv.size || (modus === "plateprint" && L.deler.some((d) => !d.print))) {
    const rang = (i: number) => { const z = brikker[i].sone; return z === "print" ? -1 : z ? folieFarger!.indexOf(z) : 1e9; };
    for (const r of rekker) r.sort((a, c) => rang(a) - rang(c));
  }
  let best: { s: [number, number, number]; pl: ReturnType<typeof legUt> } | null = null;
  // antall forsoek foelger jobbstoerrelsen: ca. 400 deler utlagt totalt, minst begge strategier paa stoerst-foerst
  // platevis (fyll én plate ferdig, stoerst foerst) proeves alltid; den er best naar det er mange like kopier
  // kopi for kopi, stoerst foerst innen hver kopi: platene faar en blanding av store og smaa deler
  const perKopi = [...idx].sort((a, c) => brikker[a].kopi - brikker[c].kopi || brikker[c].ar - brikker[a].ar);
  if (soneAv.size || (modus === "plateprint" && L.deler.some((d) => !d.print))) { const rang = (i: number) => { const z = brikker[i].sone; return z === "print" ? -1 : z ? folieFarger!.indexOf(z) : 1e9; }; perKopi.sort((a, c) => rang(a) - rang(c)); }
  // samme folie paa samme plate (Eirik 04.12.2026, 400422: roedt paa alle tre platene): proev ogsaa fargene i
  // motsatt rekkefoelge, minst flate foerst, saa de smaa fargene samles paa én plate foer de store fyller platene
  const omvendt: number[][] = [];
  if (folieFarger && folieFarger.length > 1) {
    const rangO = (i: number) => { const z = brikker[i].sone; return z === "print" ? -1 : z ? -folieFarger!.indexOf(z) : 1e9; };
    for (const r of [perKopi, rekker[0]]) omvendt.push([...r].sort((a, c) => rangO(a) - rangO(c)));
  }
  const forsokPar: [number[], number, boolean][] = [[perKopi, 0, true], [perKopi, 1, true], [rekker[0], 0, true], [rekker[0], 1, true],
    ...omvendt.flatMap((r) => [[r, 0, false], [r, 1, false]] as [number[], number, boolean][]),
    ...rekker.flatMap((r) => [0, 1].map((st) => [r, st, false] as [number[], number, boolean]))];
  const maksPar = Math.max(6, Math.min(forsokPar.length, Math.floor(UTLEGG_BUDSJETT / Math.max(1, brikker.length))));
  for (const [r, st, pv] of forsokPar.slice(0, maksPar)) {
    const t0 = Date.now();
    const pl = legUt(brikker, r, st, b.plate, pv);
    if ((globalThis as any).process?.env?.FRES_TID) console.log("legUt", r.length, st, pv, Date.now() - t0, "ms", pl.length);
    const [, , sx, sy] = bbox(pl[pl.length - 1].pl.flatMap((p) => p.geo));   // bare rammen trengs
    // platen prises etter brukt lengde over hele bredden: kortest lengde paa siste plate vinner, saa lavest hoeyde
    // (Eirik 27.11.2026: en 250 mm logo ble lagt i én rad 500 mm lang og 48 mm hoey, og hele bredden ble fakturert)
    // (flere plater: siste plate legges uansett om med kortest lengde under, saa der holder arealet)
    // saa faerrest foliefelt: én farge samlet paa én plate er ett felt å skjære og legge (Eirik 04.12.2026)
    const felt = pl.reduce((n, P) => n + P.soner.filter((z) => z.farge !== "print").length, 0);
    // én plate: arealet som faktureres, lengden x bredden, der resten av bredden bare går på lager når den er
    // minst restBrukMm (Eirik 10.12.2026, 400428: logoen lå på skrå, 1175 mm over hele bredden, i stedet for
    // rett, 1500 x 430 mm med resten av bredden tilbake på lager)
    const sone = pl[pl.length - 1].soner.filter((z) => z.farge !== "print").reduce((m, z) => Math.max(m, foliefelt(z, b.plate)[3]), 0);
    const hoyde = Math.max(sy, sone), betalt = b.plate.bredde - hoyde >= FRES_GEO.restBrukMm ? hoyde : b.plate.bredde;
    const s: [number, number, number] = [pl.length, felt, pl.length === 1 ? Math.ceil(sx) * betalt + sy * 1e-3 : sx * sy];
    if (!best || s[0] < best.s[0] || (s[0] === best.s[0] && (s[1] < best.s[1] || (s[1] === best.s[1] && s[2] < best.s[2])))) best = { s, pl };
  }
  // siste plate prises etter brukt lengde over hele bredden: legg den om med kortest lengde
  if (best!.pl.length > 1) {
    const siste = best!.pl[best!.pl.length - 1];
    const idx2 = siste.pl.map((q) => brikker.findIndex((b2) => b2.del === q.del && b2.kopi === q.kopi));
    if (idx2.every((i) => i >= 0)) {
      const ny = legUt(brikker, [...idx2].sort((a, c) => brikker[c].ar - brikker[a].ar), 0, b.plate);
      if (ny.length === 1 && ny[0].maxX < siste.maxX - 0.5) best!.pl[best!.pl.length - 1] = ny[0];
    }
  }
  const plater: PlateUtlegg[] = best!.pl.map((P) => {
    const alle = P.pl.map((p) => p.geo);
    const [, , mx, my] = bbox(union(...alle));
    const m = FRES_GEO.platekant;
    const sonerUt = P.soner.filter((z) => z.farge !== "print");
    void m;
    const ut: PlateUtlegg = { soner: sonerUt.length ? feltKantIKant(P.soner, b.plate) : undefined, plasseringer: P.pl, merker: [], brukt: [Math.min(b.plate.lengde, mx + FRES_GEO.platekant), Math.min(b.plate.bredde, my + FRES_GEO.platekant)] };
    if (modus === "plateprint") {
      const pa = P.pl.filter((q) => q.del >= 0 && L.deler.find((d) => d.id === q.del)?.print).map((q) => q.geo);
      const r = pa.length ? regmerker(union(...pa)) : null;
      if (r) {
      ut.merker = r!.sentre; ut.thru = r!.thru;
      const [a0, b0, a1, b1] = r!.thru;
      if (a0 < 0 || b0 < 0 || a1 > b.plate.lengde || b1 > b.plate.bredde) adv.push("Printflaten med regmerker går utenfor platen.");
      if (Math.min(a1 - a0, b1 - b0) > FRES_GEO.maksPrint) adv.push(`Printflaten er ${(a1 - a0).toFixed(0)} x ${(b1 - b0).toFixed(0)} mm, bredere enn ${FRES_GEO.maksPrint} mm på begge ledd.`);
      // elementer uten print som ligger innenfor printflaten: folien over dem trekkes av før fresing (FJERN MEG),
      // som i gruppemodus (Innovex 6200, 310562: I-en lå under printet uten felt)
      const inniP = P.pl.filter((q) => q.del >= 0 && !L.deler.find((d) => d.id === q.del)?.print && snitt(q.geo, rekt(...r!.thru)).length).map((q) => q.geo);
      if (inniP.length) {
        ut.felt = lagFelt(inniP, union(...pa), r!.sentre, r!.thru, adv);
        ut.kiss = kissLinjer(ut.felt, r!.thru);
        const t = plasserTekst(ut.felt);
        if (t) { ut.tekst = t.ops; ut.tekstStr = t.size; } else console.info("signhub-motor: FJERN MEG-feltet er for lite til teksten, feltet staar gult uten tekst");
      }
      }
    }
    const g = P.pl.find((p) => p.del < 0);
    if (g && gruppe && thru) {
      ut.merker = merker.map(([x, y]) => {
        const a = g.vinkel * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
        return [x * c - y * s + g.dx, x * s + y * c + g.dy] as Pt;
      });
      const inni = P.pl.filter((p) => p.del >= 0).map((p) => lokalt(g, p.geo)).filter((l) => snitt(l, rekt(...thru!)).length);
      if (inni.length) {
        ut.felt = lagFelt(inni, gruppe, merker, thru, adv);
        ut.kiss = kissLinjer(ut.felt, thru);
        const t = plasserTekst(ut.felt);
        if (t) { ut.tekst = t.ops; ut.tekstStr = t.size; } else console.info("signhub-motor: FJERN MEG-feltet er for lite til teksten, feltet staar gult uten tekst");
      }
    }
    // kontroll med eksakt geometri
    const mU = ut.merker.map(([x, y]) => sirkel(x, y, FRES_GEO.regR));
    for (let i = 0; i < P.pl.length; i++) {
      const a = P.pl[i].geo;
      for (let j = i + 1; j < P.pl.length; j++) {
        const d = avstand(a, P.pl[j].geo, FRES_GEO.klaring);
        if (d < FRES_GEO.klaring - 0.01) adv.push(`Bare ${d.toFixed(1)} mm mellom to elementer.`);
      }
      if (P.pl[i].del >= 0) for (const m of mU) { const d = avstand(a, m, FRES_GEO.klaring); if (d < FRES_GEO.klaring - 0.01) adv.push(`Bare ${d.toFixed(1)} mm fra et element til et regmerke.`); }
      const [x0, y0, x1, y1] = bbox(a);
      if (Math.min(x0, y0, b.plate.lengde - x1, b.plate.bredde - y1) < FRES_GEO.platekant - 0.01) adv.push("Et element ligger nærmere platekanten enn 8 mm.");
    }
    // rett kapp paa tvers etter alt som ligger paa platen (elementer, print, regmerker, folie), med vanlig klaring
    const xs = [mx, ...(ut.thru ? [ut.thru[2]] : []), ...ut.merker.map(([x]) => x + FRES_GEO.regR), ...(ut.soner ?? []).map((z) => z.x1)];
    if (g && thru) { const gm = ut.merker.map(([x]) => x); if (gm.length) xs.push(Math.max(...gm) + FRES_GEO.regR + FRES_GEO.thruUtenfor); }
    const kx = Math.max(...xs) + FRES_GEO.klaring;
    if (b.plate.lengde - kx > FRES_GEO.kappMinRest) ut.kapp = { x: kx, y0: -2, y1: b.plate.bredde + 2 };
    // paa langs: er resten av bredden brukbar, kappes den av og gaar paa lager (Eirik 27.11.2026: 1010 x 200 paa
    // Vikubond gir 800 mm brukbar rest, den skal ikke kunden betale for og ikke i bosset)
    const ys = [...P.pl.map((q) => bbox(q.geo)[3]), ...(ut.thru ? [ut.thru[3]] : []), ...ut.merker.map(([, y]) => y + FRES_GEO.regR), ...(ut.soner ?? []).map((z) => z.y1)];
    const ky = Math.max(...ys) + FRES_GEO.klaring;
    if (b.plate.bredde - ky >= FRES_GEO.restBrukMm) ut.kappL = { y: ky, x0: -2, x1: ut.kapp ? ut.kapp.x : b.plate.lengde + 2 };
    return ut;
  });
  return {
    modus, folieFarge, folieFarger,
    k: L.k, X0: L.X0, Y0: L.Y0, halvStrekMm: (L as any).halvStrekMm ?? 0, deler: L.deler, gruppe, merkerLokalt: merker, thru, plater, advarsler: adv,
    maal: { breddeMm: b.breddeMm, hoydeMm: L.hoyde },
  };
}

/** Fresetall til prisen: per plate og samlet. */
/** standard rullbredde for innfarget folie når komponentvaren ikke oppgir bredde */
export const FOLIE_RULL_MM = 1260;

export function fresTall(j: FresJobb, antall: number, rullMm: Record<string, number> = {}): any {
  // delt plateskilt: summen av delene, hver med sitt eget antall
  if (j.delt) {
    const t = j.delt.deler.map((x) => fresTall(x.j, Math.max(1, x.b.antall ?? 1), rullMm));
    const sum = (k: string) => t.reduce((a, x) => a + (x[k] ?? 0), 0);
    const omkrets = sum("omkretsM"), areal = sum("arealM2");
    return {
      omkretsM: omkrets, utvendigM: sum("utvendigM"), innvendigM: sum("innvendigM"), arealM2: areal, objekter: sum("objekter"),
      oa: areal > 0 ? (omkrets * 100) / (areal * 1e4) : 0, baner: sum("baner"), utvBaner: sum("utvBaner"), kappM: sum("kappM"), kappBaner: sum("kappBaner"),
      printM2: sum("printM2"), printRuter: t.flatMap((x) => x.printRuter), folieM2: sum("folieM2"), folieM2PerFarge: {}, feltM2: sum("feltM2"), plater: t.flatMap((x) => x.plater),
    };
  }
  const deler = j.deler;
  const utv = deler.reduce((s, d) => s + omkretsMp(d.geo.map((p) => [p[0]])), 0) * antall;
  const omkrets = deler.reduce((s, d) => s + d.omkrets, 0) * antall;
  const areal = deler.reduce((s, d) => s + d.areal, 0) * antall;
  const objekter = deler.length * antall;
  // hver bane (ytterkant og hull) er én nedsenking av verktøyet
  const baner = deler.reduce((s2, d) => s2 + d.geo.reduce((a2, pg) => a2 + pg.length, 0), 0) * antall;
  const utvBaner = deler.reduce((s2, d) => s2 + d.geo.length, 0) * antall;
  const printAreal = j.modus === "plateprint"
    ? j.plater.reduce((s2, p) => s2 + (p.thru ? (p.thru[2] - p.thru[0]) * (p.thru[3] - p.thru[1]) : 0), 0)
    : j.thru ? (j.thru[2] - j.thru[0]) * (j.thru[3] - j.thru[1]) * antall : 0;
  // printflatene (thru-rektanglene) slik de legges paa rullen
  const printRuter: [number, number][] = j.modus === "plateprint"
    ? j.plater.filter((p) => p.thru).map((p) => [p.thru![2] - p.thru![0], p.thru![3] - p.thru![1]] as [number, number])
    : j.thru ? Array.from({ length: antall }, () => [j.thru![2] - j.thru![0], j.thru![3] - j.thru![1]] as [number, number]) : [];
  // folie per farge: sonens lengde over brukt hoeyde paa platen
  const folie: Record<string, number> = {};
  for (const p of j.plater) for (const z of p.soner ?? []) folie[z.farge] = (folie[z.farge] ?? 0) + (z.x1 - z.x0) * (z.y1 - z.y0) / 1e6;
  const folieAreal = Object.values(folie).reduce((a2, c2) => a2 + c2, 0) * 1e6;
  // folien kjoepes paa rull (Eirik 04.12.2026: «rullbredde er 1260 mm, samme prinsipp som på platekapp»): feltets
  // lengde x hele rullbredden, med mindre resten av bredden er minst restBrukMm og gaar paa lager
  // rullbredden leses fra komponentvaren (Eirik 21.12.2026: helfolieringsfoliene er 1520); 1260 når den mangler
  const folieRull: Record<string, number> = {};
  for (const p of j.plater) for (const z of p.soner ?? []) {
    const RULL = rullMm[z.farge] > 0 ? rullMm[z.farge] : FOLIE_RULL_MM;
    const a = z.x1 - z.x0, c = z.y1 - z.y0, w = Math.min(a, c) <= RULL ? Math.min(a, c) : Math.max(a, c), l = w === Math.min(a, c) ? Math.max(a, c) : Math.min(a, c);
    const bredde = RULL - w >= FRES_GEO.restBrukMm ? w : Math.max(w, RULL);
    folieRull[z.farge] = (folieRull[z.farge] ?? 0) + l * bredde / 1e6;
  }
  const feltAreal = j.plater.reduce((s, p) => s + (p.felt ? arealMp(p.felt) : 0), 0);
  return {
    omkretsM: omkrets / 1000, utvendigM: utv / 1000, innvendigM: (omkrets - utv) / 1000,
    arealM2: areal / 1e6, objekter, oa: omkrets / 10 / (areal / 100),
    baner, utvBaner,
    kappM: j.plater.reduce((s2, p) => s2 + (p.kapp ? (p.kapp.y1 - p.kapp.y0) / 1000 : 0) + (p.kappL ? (p.kappL.x1 - p.kappL.x0) / 1000 : 0), 0),
    kappBaner: j.plater.reduce((a, p) => a + (p.kapp ? 1 : 0) + (p.kappL ? 1 : 0), 0),
    printM2: printAreal / 1e6, printRuter, folieM2: folieAreal / 1e6, folieM2PerFarge: folie, folieRullM2PerFarge: folieRull, feltM2: feltAreal / 1e6,
    plater: j.plater.map((p) => ({ lengde: p.brukt[0], hoyde: p.brukt[1], elementer: p.plasseringer.length })),
  };
}
