// Skiltinngangen for SignHub (Fase 7 steg 1, Eirik 28.11.2026): 140100 Plateskilt og 140300 Utfrest skilt.
// SignHub sender radene slik de ligger i databasen (kilder). Her gjøres de om til satsene fresemotoren
// regner med, og alt som mangler meldes i `mangler`. Ingen tall ligger fast her: mangler en sats,
// regnes ingen pris, og SignHub viser rødt varsel (regelen fra produktkalkulatorene).
import { planleggFres as planlegg, lesDeler, type FresBestilling, type FresJobb, type SkiltForm } from "./fres.ts";
import { planleggSkilt, somPlateskilt, strekk } from "./fresskilt.ts";
import { byggFresFiler, type FresFil } from "./frespdf.ts";
import { prisFres, STD_SATSER, type FresSatser, type FresPris } from "./frespris.ts";
import { tomtSkilt } from "./skiltflate.ts";
import { PDFDocument } from "pdf-lib";

/** Radene fra SignHub-databasen, uendret. */
/** Leverandørens artikkelnummer i komponentvare_farger (E751C010, E951010) skrives som verkstedets
 *  fargekode (751-010, 951-010) i filnavn og arbeidsrekkefølge. Annet står som det er. */
export function produksjonskode(kode: string): string {
  const m = /^E(\d{3})C?(\d{3})$/i.exec(String(kode).trim());
  return m ? `${m[1]}-${m[2]}` : String(kode).trim();
}

export interface SkiltKilder {
  /** pris_config.skilt på 140300 Utfrest skilt (felles for 140100 og 140300) */
  oppsett: Record<string, any> | null | undefined;
  /** timeprisen produksjonen regnes med (produksjonstimeprisen 860300, fra 19.12.2026) */
  timepris: number;
  /** overheadfaktoren fra økonomiinnstillingene, bare til DG */
  overhead: number;
  /** machines-radene (MultiCam 3304, Summa F1612, Canon Colorado 1650) */
  maskiner: any[];
  /** operasjoner-radene */
  operasjoner: any[];
  /** print 110100: printmedie og laminat (komponentvarer), produkt_kalkulator-raden, volumtrappen og pris_config */
  print: { printmedie: any; laminat: any; kalkulator: any; trapp: any[]; prisConfig: any };
  /** 270100 Oppstart print: arbeidstid_config på produkt_kalkulator-raden */
  oppstartPrint: any;
}

export interface SkiltBestilling {
  type: "plate" | "utfrest";
  /** utfrest: logoen (PDF/AI). plate: valgfri, uten fil er skiltet en flate på bredde x høyde */
  pdf?: Uint8Array;
  breddeMm: number;
  /** plate uten fil: høyden. Utfrest: settes den, og avviker den fra logoens forhold, strekkes motivet i
   *  høyden til målet (låsen åpnet på linja, Eirik 01.12.2026). Ellers følger høyden av fila. */
  hoydeMm?: number;
  /** utfrest: false = låsen er åpnet på linja, og hoydeMm strekker motivet. Ellers brukes logoens egen høyde
   *  og hoydeMm overses (appen sendte høyden fra et annet forhold, og 6200 mm ble 5461 mm høy, Eirik 01.12.2026). */
  laast?: boolean;
  antall: number;
  /** komponentvare-raden for platen (kategori Plater) */
  plate: any;
  /** utfrest: print på elementene (ellers platens farge) */
  print?: boolean;
  /** utfrest, farge for farge (Eirik 04.12.2026): print, innfarget folie eller platens farge. Nøkkel er fargens hex
   *  fra skiltFarger(). Satt for en farge, går valget foran print-bryteren. Folie: komponentvaren (varenr og
   *  pris_per_m2, standard Oracal 751) og fargekoden som står i filnavnet og arbeidsrekkefølgen (751-010). */
  farger?: Record<string, { valg: "print" | "folie" | "ingen"; folie?: { varenr?: string; kode: string; prisM2: number; bredde?: number } }>;
  /** utfrest: standardvalget for alle farger som ikke er platens farge og ikke har eget valg i `farger`
   *  (Eirik 04.12.2026: valget skal kunne gjøres før fila er lastet opp, som print). Går foran print-bryteren. */
  standard?: { valg: "print" | "folie" | "ingen"; folie?: { varenr?: string; kode: string; prisM2: number; bredde?: number } };
  hull?: { antall: number; type: "skrue" | "avstand" };
  radius?: number;
  bukk?: { antall: 1 | 2; akse: "topp-bunn" | "venstre-hoyre"; mm: number };
  fals?: boolean;
  ordrenr?: string;
  produkt?: string;
  kilder: SkiltKilder;
}

export interface SkiltPris {
  ok: boolean;
  mangler: string[];
  advarsler: string[];
  utpris: number; innpris: number; innprisOverhead: number; dg: number;
  utprisPerStk: number; innprisPerStk: number;
  vei: string; plater: number;
  /** utfrest: logoens høyde / bredde slik fresemotoren leser den (bruk denne for låste mål), og høyden i mm som er regnet */
  forhold?: number; hoydeMm?: number;
  linjer: FresPris["linjer"]; arbeid: FresPris["arbeid"];
}

const tall = (v: any) => (v === null || v === undefined || v === "" ? NaN : Number(v));
const ok = (v: number) => Number.isFinite(v) && v >= 0;

function op(ops: any[], navn: RegExp) { return ops.find((o) => o && o.aktiv !== false && navn.test(String(o.navn ?? ""))); }

/** Satsene fresemotoren regner med, bygget av databaseradene. Felt i `oppsett` som mangler, meldes. */
export function skiltSatser(k: SkiltKilder): { satser: FresSatser | null; mangler: string[] } {
  const mangler: string[] = [];
  const o = (k.oppsett ?? {}) as Record<string, any>;
  if (!k.oppsett) mangler.push("skilt-oppsettet (pris_config.skilt på 140300)");
  const s: any = {};
  // fra skilt-oppsettet: alt som bare gjelder fres og skilt
  const FRA_OPPSETT = ["paaslagPlate", "paaslagRest", "paaslagMaskin", "paaslagArbeid", "oppstartMin", "avslutningMin",
    "avslutningFastMin", "avslutningPerSkiltMin", "oppstartUt", "plateByttMin", "appliseringOppstartMin", "appliseringMinPerM2",
    "haandteringMinPerObjekt", "haandteringMinPerOA", "betjeningAndel", "tomgangFaktor", "senkMm", "senkMmPerS", "falsMmPerS",
    "bukkMinPerBukk", "plateHentMin", "summaMmPerS", "dgPlate1", "dgPlate2Fra", "dgPlate2", "dgPlate3Fra", "dgPlate3",
    "dgMinOverhead", "printMaksMm", "paaslagFolie", "skjotGrenseKr", "lagOppstartMin", "lagMinPerStk", "printMinM2"] as const;
  if (k.oppsett) for (const n of FRA_OPPSETT) { const v = tall(o[n]); if (ok(v)) s[n] = v; else mangler.push(`skilt-oppsett: ${n}`); }
  if (k.oppsett) {
    const r = Array.isArray(o.printRuller) ? o.printRuller.filter((x: any) => ok(tall(x?.rull)) && ok(tall(x?.maks))).map((x: any) => ({ rull: +x.rull, maks: +x.maks })) : [];
    if (r.length) { s.printRuller = r; s.printRullMm = r[r.length - 1].rull; } else mangler.push("skilt-oppsett: printRuller");
  }
  s.folieInnprisM2 = ok(tall(o.folieInnprisM2)) ? tall(o.folieInnprisM2) : 0;   // bare innfarget folie, ikke brukt i steg 1
  s.printInnprisM2 = 0;   // utgått, innprisen regnes som i 110100
  // timepris og overhead
  if (ok(tall(k.timepris)) && k.timepris > 0) s.arbeidTimekost = +k.timepris; else mangler.push("timepris (produksjon, 860300)");
  if (ok(tall(k.overhead)) && k.overhead > 0) s.overhead = +k.overhead; else mangler.push("overheadfaktor");
  // maskinene
  const m = (re: RegExp) => (k.maskiner ?? []).find((x) => re.test(`${x?.key ?? ""} ${x?.name ?? ""}`));
  const tk = (x: any) => { const t = tall(x?.maskin_timekost); if (ok(t) && t > 0) return t;
    const sum = [x?.leasing_per_aar, x?.avskrivning_per_aar, x?.forsikring_per_aar, x?.vedlikehold_per_aar, x?.strom_andel_kr_per_aar].map(tall).filter(ok).reduce((a, b) => a + b, 0);
    const h = tall(x?.forventet_driftstimer_per_aar); return sum > 0 && h > 0 ? sum / h : NaN; };
  const fres = m(/multicam|fres/i), summa = m(/summa/i), colorado = m(/colorado/i);
  // strategisk kost (Eirik 21.12.2026): kost_sats er kost i innprisen, prisfaktor gjor utprisen uendret og lar den folge kosten
  const kost = (x: any) => { const v = tall(x?.kost_sats); return ok(v) && v > 0 ? v : NaN; };
  if (ok(kost(fres))) { s.maskinTimekost = kost(fres); const f = tall(fres?.prisfaktor); s.maskinPrisfaktor = ok(f) && f >= 0 ? f : 1; }
  else if (ok(tk(fres))) s.maskinTimekost = tk(fres); else mangler.push("maskinkost for fresen (MultiCam under Maskiner)");
  if (ok(kost(summa))) s.summaTimekost = kost(summa);
  else if (ok(tk(summa))) s.summaTimekost = tk(summa); else mangler.push("maskinkost for Summa");
  const cm2 = ok(kost(colorado)) ? kost(colorado) : tall(colorado?.maskin_kost_per_m2);
  if (ok(cm2)) s.coloradoKrPerM2 = cm2; else { const t = tk(colorado), kap = tall(colorado?.kapasitet_m2_per_time); if (ok(t) && kap > 0) s.coloradoKrPerM2 = t / kap; else mangler.push("maskinkost per m² for Colorado"); }
  // operasjonene for hånd (samme som plateskilt-operasjonene)
  const ops = k.operasjoner ?? [];
  const hull = op(ops, /^hulling/i), avr = op(ops, /^avrunding/i), klipp = op(ops, /^klipping plate/i), rens = op(ops, /^rensk/i);
  if (hull && ok(tall(hull.oppstart_min)) && ok(tall(hull.per_stk_min))) { s.hullOppstartMin = +hull.oppstart_min; s.hullMinPerHull = +hull.per_stk_min; } else mangler.push("operasjon Hulling");
  if (avr && ok(tall(avr.oppstart_min)) && ok(tall(avr.per_stk_min))) { s.avrundOppstartMin = +avr.oppstart_min; s.avrundMinPerSkilt = +avr.per_stk_min; } else mangler.push("operasjon Avrunding hjørner");
  if (klipp && ok(tall(klipp.oppstart_min)) && ok(tall(klipp.per_m_omkrets_min))) { s.klippOppstartMin = +klipp.oppstart_min; s.klippMinPerM = +klipp.per_m_omkrets_min; } else mangler.push("operasjon Klipping plate");
  if (rens && ok(tall(rens.per_m_omkrets_min))) s.renskjaeringMinPerM = +rens.per_m_omkrets_min; else mangler.push("operasjon Renskjæring");
  // print som 110100
  const p = k.print ?? ({} as any);
  const folie = tall(p.printmedie?.pris_per_m2), lam = p.laminat ? tall(p.laminat?.pris_per_m2) : 0, blekk = tall(p.kalkulator?.blekk_sats);
  const ac = p.kalkulator?.arbeidstid_config ?? {};
  const lamMaskin = op(ops, /^laminering maskin/i), lamMan = op(ops, /^laminering manuell/i), rulle = op(ops, /^rulle opp/i), thru = op(ops, /^summaskj/i);
  const trapp = (p.trapp ?? []).map((t: any) => [tall(t.m2_fra), tall(t.paslag_prosent)] as [number, number]).filter((t: [number, number]) => ok(t[0]) && ok(t[1]));
  const mm = p.prisConfig?.print?.material_multiplikator ?? {};
  const pr = { folieM2: folie, laminatM2: lam, blekkM2: blekk, minM2: s.printMinM2,
    lamMaskinMin: tall(lamMaskin?.oppstart_min), lamManuellMin: tall(lamMan?.oppstart_min), lamManuellPerM2: tall(lamMan?.per_m2_min),
    lamManuellMaksLm: tall(ac.lam_manuell_max_lm), rulleOppMin: tall(rulle?.oppstart_min), rulleOppPerM2: tall(rulle?.per_m2_min),
    summaThruMin: tall(thru?.oppstart_min), summaThruPerM2: tall(thru?.per_m2_min), trapp, matK: tall(mm.k), matGulv: tall(mm.gulv) };
  for (const [n, v] of Object.entries(pr)) if (n !== "trapp" && n !== "minM2" && !ok(v as number)) mangler.push(`print 110100: ${n}`);
  if (!trapp.length) mangler.push("print 110100: volumtrappen");
  s.print110100 = pr;
  if (ok(folie) && ok(lam)) s.printRestInnprisM2 = folie + lam;
  // 270100 Oppstart print, regnet som oppstart-print-calc i SignHub
  const op2 = k.oppstartPrint ?? {};
  const rigg = tall(op2.oppstart_print_rigg_min), skift = tall(op2.oppstart_folieskifte_min), lm = tall(op2.oppstart_materialspill_lm),
    br = tall(op2.oppstart_snitt_bredde_m), kr = tall(op2.oppstart_snitt_pris_kr_per_m2), pas = tall(op2.oppstart_paslag_pct);
  if ([rigg, skift, lm, br, kr, pas].every(ok) && s.arbeidTimekost) {
    s.oppstartPrintInn = (rigg + skift) / 60 * s.arbeidTimekost + lm * br * kr;
    s.oppstartPrintUt = Math.round(s.oppstartPrintInn * (1 + pas / 100));
  } else mangler.push("270100 Oppstart print");
  s.plateInnprisM2 = 0;   // settes per plate i prisSkilt
  return { satser: mangler.length ? null : (s as FresSatser), mangler };
}

/** Platen slik fresemotoren vil ha den (mm, lengste side først). */
export function skiltPlate(rad: any, hel = false): { plate: any; innprisM2: number; farge: string; mangler: string[] } {
  const mangler: string[] = [];
  // ingen plate valgt: én beskjed, ikke fire tekniske (Eirik 10.12.2026)
  if (!rad || (!rad.varenr && !rad.bredde && !rad.lengde && !rad.pris_per_m2))
    return { plate: { kode: "", navn: "", lengde: 0, bredde: 0, pass: 0, mmPerS: 0 }, innprisM2: 0, farge: "#FFFFFF", mangler: ["Velg plate for å kalkulere"] };
  const lb = tall(rad?.levert_bredde), ll = tall(rad?.levert_lengde);
  const [a, b] = !hel && lb > 0 && ll > 0 ? [lb, ll] : [tall(rad?.bredde), tall(rad?.lengde)];
  if (!(a > 0 && b > 0)) mangler.push(`platemål på ${rad?.varenr ?? "platen"}`);
  const pass = tall(rad?.fres_pass), v = tall(rad?.fres_mm_per_s), fals = tall(rad?.fres_fals_mm_per_s);
  if (!(pass > 0)) mangler.push(`fres: antall pass på ${rad?.varenr ?? "platen"}`);
  if (!(v > 0)) mangler.push(`fres: mm/s på ${rad?.varenr ?? "platen"}`);
  const pris = tall(rad?.pris_per_m2);
  if (!(pris > 0)) mangler.push(`innpris på ${rad?.varenr ?? "platen"}`);
  const navn = String(rad?.navn_velger || rad?.navn || "");
  const farge = /sort/i.test(navn) ? "#1d1d1b" : /akryl|polycarb|klar/i.test(navn) ? "klar" : "#FFFFFF";
  return { plate: { kode: String(rad?.varenr ?? ""), navn, lengde: Math.round(Math.max(a, b) * 1000), bredde: Math.round(Math.min(a, b) * 1000),
    pass, mmPerS: v, falsMmPerS: fals > 0 ? fals : undefined }, innprisM2: pris, farge, mangler };
}

const lik = (a: string, b: string) => {
  if (b === "klar" || !/^#/.test(a ?? "")) return false;
  const h = (x: string) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16)); const p = h(a), q = h(b);
  return Math.max(...p.map((v, i) => Math.abs(v - q[i]))) < 60;
};

interface Plan { b: FresBestilling; j: FresJobb; satser: FresSatser; plate: any; advarsler: string[] }

/** Har platen et kappet mål (levert) som er mindre enn hel plate? */
function harKappet(rad: any): boolean {
  const lb = tall(rad?.levert_bredde), ll = tall(rad?.levert_lengde), b = tall(rad?.bredde), l = tall(rad?.lengde);
  return lb > 0 && ll > 0 && b > 0 && l > 0 && lb * ll < b * l - 1e-6;
}

/**
 * Kappet plate er standard (håndterbar); hel plate brukes bare når elementene ikke får plass
 * på den kappede, eller når kappet blir vesentlig dyrere (Eirik 02.12.2026: «de bør kappes i 2
 * for å være mer håndterbare med mindre det gir vesentlig prisøkning»).
 */
export const HEL_PLATE_VED_TILLEGG = 0.05;
async function planleggValgt(x: SkiltBestilling): Promise<Plan | { mangler: string[] }> {
  let p1: Plan | { mangler: string[] } | null = null, feil1: any = null;
  try { p1 = await planlegg2(x, false); } catch (e) { feil1 = e; }
  if (!harKappet(x.plate) || (p1 && "mangler" in p1)) { if (feil1) throw feil1; return p1!; }
  const ikkePlass = feil1 && /får ikke plass/.test(String(feil1?.message ?? feil1));
  if (feil1 && !ikkePlass) throw feil1;
  if (p1 && (p1 as Plan).j.plater.length <= 1) return p1;
  const p2 = await planlegg2(x, true);
  if ("mangler" in p2) { if (p1) return p1; throw feil1; }
  if (!p1) return p2;
  const P1 = p1 as Plan, ant = P1.b.antall ?? 1;
  const r1 = prisFres(P1.j, P1.plate, { antall: ant, fals: !!x.fals, foliePris: (P1.b as any).foliePris, folieRullMm: (P1.b as any).folieRullMm }, P1.satser), r2 = prisFres(p2.j, p2.plate, { antall: ant, fals: !!x.fals, foliePris: (p2.b as any).foliePris, folieRullMm: (p2.b as any).folieRullMm }, p2.satser);
  return r1.utpris > r2.utpris * (1 + HEL_PLATE_VED_TILLEGG) ? p2 : P1;
}

async function planlegg2(x: SkiltBestilling, hel = false): Promise<Plan | { mangler: string[] }> {
  const { satser, mangler } = skiltSatser(x.kilder);
  const pl = skiltPlate(x.plate, hel);
  const alle = pl.mangler[0] === "Velg plate for å kalkulere" ? pl.mangler : [...mangler, ...pl.mangler];
  const antall = Math.max(1, Math.round(Number(x.antall) || 1));
  if (!(x.breddeMm > 0)) alle.push("bredde");
  if (x.type === "utfrest" && !x.pdf) alle.push("logofil");
  if (x.type === "plate" && !x.pdf && !(Number(x.hoydeMm) > 0)) alle.push("høyde");
  if (alle.length || !satser) return { mangler: alle };
  const s: FresSatser = { ...satser, plateInnprisM2: pl.innprisM2 };
  const advarsler: string[] = [];
  const skiltForm: SkiltForm = {};
  if (x.radius && x.radius > 0) skiltForm.radius = x.radius;
  if (x.hull && x.hull.antall > 0) skiltForm.hull = { antall: x.hull.antall, type: x.hull.type };
  if (x.bukk) skiltForm.bukk = x.bukk;
  const felles = { breddeMm: x.breddeMm, plate: pl.plate, ordrenr: x.ordrenr || "ORDRENR", produkt: x.produkt || (x.type === "plate" ? "Skilt" : "Logo"),
    foliekode: "3165-215", antall, fals: !!x.fals, satser: s, plateFarge: pl.farge } as any;
  let b: FresBestilling, j: FresJobb;
  if (x.type === "plate") {
    const pdf = x.pdf ? await somPlateskilt(x.pdf) : await tomtSkilt(x.breddeMm, Number(x.hoydeMm));
    const L = await lesDeler(pdf.slice(0), 1000);
    const delValg = Object.fromEntries(L.grupper.flatMap((g: any) => g.deler).map((id: number) => [id, "print"]));
    b = { ...felles, pdf, plateskilt: true, skiltForm: Object.keys(skiltForm).length ? skiltForm : undefined, delValg };
    j = await planleggSkilt(b);
  } else {
    let pdf = x.pdf!;
    // lest i ferdig bredde, som fresemotoren leser den: delene slås sammen etter klaringen i mm, så
    // numrene må være de samme (Hardanger Målarmeister: lest i 1000 mm var HM og penselstrøket ett element,
    // i 1500 mm to, og valget per farge traff feil element)
    let L: any = await lesDeler(pdf.slice(0), x.breddeMm);
    // ulåst på linja: motivet strekkes i høyden til målene (som i skiltkalkulatoren)
    const hy = Number(x.hoydeMm);
    if (x.laast === false && hy > 0 && L.hoyde > 0) {
      const fy = (hy / x.breddeMm) / (L.hoyde / x.breddeMm);
      if (Math.abs(fy - 1) > 1e-3) { pdf = await strekk(pdf, fy); L = await lesDeler(pdf.slice(0), x.breddeMm); }
    }
    const delValg: Record<number, "print" | "folie" | "ingen"> = {};
    const delFolie: Record<number, string> = {};
    const folieKoder: Record<string, string> = {}, foliePris: Record<string, number> = {}, folieRullMm: Record<string, number> = {};
    const delLagFolie: Record<number, Record<string, string>> = {};
    const delFolieReg: Record<number, Record<string, string>> = {};
    const valgFor = (hex: string, somPl: boolean) => (x.farger ? Object.entries(x.farger).find(([h]) => h.toLowerCase() === String(hex).toLowerCase())?.[1] : undefined)
      ?? (x.standard && !somPl ? x.standard : undefined);
    const taKode = (hex: string, f: { kode: string; prisM2: number; bredde?: number }) => {
      const kode = produksjonskode(f.kode); folieKoder[kode] = kode;
      if (f.prisM2 > 0) foliePris[kode] = f.prisM2; else advarsler.push(`Folien ${kode} mangler innpris i komponentvarene.`);
      // rullbredden fra komponentvaren (Eirik 21.12.2026): komponentvarene har bredde i meter (1,52), godtar også mm
      const br = Number(f.bredde);
      if (br > 0) folieRullMm[kode] = Math.round(br < 10 ? br * 1000 : br);
      void hex; return kode;
    };
    for (const g of L.grupper) for (const id of g.deler) {
      const d = L.deler[id]; const somPlate = !d.flerfarget && lik(d.farge, pl.farge);
      // element med flere farger og innfarget folie (Eirik 04.12.2026, B-soeylen i Byggoppdrag: sort i bunn,
      // groent oppå, B i hvit folie oppå det): fargene oppå skjæres lagvis. En farge valgt som platens skjæres
      // negativt ut av alle lagene under, og da ligger ogsaa bunnfargen i stabelen i stedet for som felt
      if (d.flerfarget && Array.isArray(d.farger) && d.farger.length > 1) {
        const vs = d.farger.map((c: any) => ({ hex: String(c.hex).toUpperCase(), v: valgFor(c.hex, lik(c.hex, pl.farge)) }));
        if (vs.some((q: any) => q.v?.valg === "folie") && !vs.some((q: any) => q.v?.valg === "print")) {
          const bunn = String(d.bunn ?? d.farge).toUpperCase(), kart: Record<string, string> = {};
          for (const q of vs) {
            // en farge med egen folie legges oppå, ogsaa naar den er lik platen (Eirik 04.12.2026: B i hvit folie,
            // ellers er det null toleranse mellom groent og sort, og en glippe sort kommer til syne)
            if (!q.v || q.v.valg !== "folie") { kart[q.hex] = "negativt"; continue; }
            if (!q.v.folie?.kode) { advarsler.push(`Fargen ${q.hex} er satt til folie, men mangler fargekode. Den skjæres ut.`); kart[q.hex] = "negativt"; continue; }
            kart[q.hex] = taKode(q.hex, q.v.folie);
          }
          // folie med regmerker (Eirik 10.12.2026): hele kartet, ogsaa bunnen; motoren velger om det faar ett oppsett
          if (Object.values(kart).some((v) => v !== "negativt")) delFolieReg[id] = { ...kart };
          const negativt = vs.some((q: any) => q.hex !== bunn && kart[q.hex] === "negativt");
          if (negativt || kart[bunn] === "negativt" || !kart[bunn]) delValg[id] = "ingen";
          else {
            delValg[id] = "folie"; delFolie[id] = kart[bunn]; delete kart[bunn];
            // samme folie som bunnen ligger allerede der: skjæres ut av lagene over, saa bunnen synes
            // (Byggoppdrag: den nesten sorte ruten med sort kant ga en ekstra 070-fil oppå 070)
            for (const h of Object.keys(kart)) if (kart[h] === delFolie[id]) kart[h] = "negativt";
          }
          // ingenting igjen å legge oppå: elementet er bare bunnfargen
          if (Object.values(kart).some((v) => v !== "negativt")) delLagFolie[id] = kart;
          continue;
        }
      }
      const fv = valgFor(d.farge, somPlate);
      if (fv) {
        delValg[id] = fv.valg;
        if (fv.valg === "folie") {
          if (!fv.folie?.kode) { advarsler.push(`Fargen ${d.farge} er satt til folie, men mangler fargekode. Den blir platens farge.`); delValg[id] = "ingen"; continue; }
          delFolie[id] = taKode(d.farge, fv.folie);
        }
        continue;
      }
      delValg[id] = somPlate ? "ingen" : x.print ? "print" : "ingen";
      if (!somPlate && !x.print) advarsler.push("Logoen har farger som ikke er platens farge, og print er av. De delene blir platens farge.");
    }
    b = { ...felles, pdf, delValg, ...(Object.keys(delFolie).length || Object.keys(delLagFolie).length ? { delFolie, folieKoder, foliePris, folieRullMm } : {}),
      ...(Object.keys(delLagFolie).length ? { delLagFolie } : {}), ...(Object.keys(delFolieReg).length ? { delFolieReg, folieKoder, foliePris, folieRullMm } : {}) };
    // Fyller det som synes bare en liten del av tegneflaten, er resten baner uten fyll og strek
    // (Innovex 310562, 02.12.2026: INNOVEX lå bare som usynlige baner, bare ikonet kom med og ble 6200 mm bredt)
    let usynlig = "";
    try {
      const pg = (await PDFDocument.load(pdf.slice(0), { ignoreEncryption: true, updateMetadata: false })).getPage(0);
      const bx = pg.getCropBox();
      const breddePt = 1000 / L.k;   // L er lest ved 1000 mm, k = mm per pt
      if (bx.width > 0 && breddePt / bx.width < 0.5)
        usynlig = `Bare ${Math.round((breddePt / bx.width) * 100)} % av tegneflaten i fila synes. Baner uten fyll eller strek kommer ikke med: gi dem fyll i platens farge (for eksempel hvit) og last opp fila på nytt.`;
    } catch { /* ingen sidestørrelse: ingen kontroll */ }
    if (usynlig) advarsler.push(usynlig);
    try { j = await planlegg(b); } catch (e: any) { if (usynlig) throw new Error(`${usynlig} (${String(e?.message ?? e)})`); throw e; }
  }
  return { b, j, satser: s, plate: pl.plate, advarsler: [...new Set(advarsler)] };
}

/** Prisen på én skiltlinje. Mangler noe i databasen, er ok false og prisen 0. */
export async function prisSkilt(x: SkiltBestilling): Promise<SkiltPris> {
  const tom = (mangler: string[], advarsler: string[] = []): SkiltPris => ({ ok: false, mangler, advarsler, utpris: 0, innpris: 0, innprisOverhead: 0, dg: 0,
    utprisPerStk: 0, innprisPerStk: 0, vei: "", plater: 0, linjer: [], arbeid: [] });
  try {
    const p = await planleggValgt(x);
    if ("mangler" in p) return tom(p.mangler);
    const antall = p.b.antall ?? 1;
    const r = prisFres(p.j, p.plate, { antall, fals: !!x.fals, folieKoder: (p.b as any).folieKoder, foliePris: (p.b as any).foliePris, folieRullMm: (p.b as any).folieRullMm }, p.satser);
    return { ok: true, mangler: [], advarsler: [...p.advarsler, ...((p.j as any).advarsler ?? [])],
      utpris: r.utpris, innpris: r.innpris, innprisOverhead: r.innprisOverhead, dg: r.dg,
      utprisPerStk: r.utpris / antall, innprisPerStk: r.innpris / antall,
      vei: String((p.j as any).vei ?? (x.type === "plate" ? "skilt" : "fres")), plater: p.j.plater.length, linjer: r.linjer, arbeid: r.arbeid,
      ...(x.type === "utfrest" && (p.j as any).maal?.hoydeMm > 0 ? { hoydeMm: (p.j as any).maal.hoydeMm, forhold: (p.j as any).maal.hoydeMm / x.breddeMm } : {}) };
  } catch (e: any) {
    const m = String(e?.message ?? e);
    if (/SweepLine|segment #|undefined|null|TypeError/i.test(m)) { console.error("Skiltmotoren, intern feil:", e); return tom([], ["Motoren klarte ikke å regne ut dette skiltet. Prøv en litt annen bredde, eller send fila til Eirik."]); }
    return tom([], [m]);
  }
}

/** Produksjonsfilene for én skiltlinje (print, fres, produksjonsskisse og korrektur). */
export async function lagSkiltFiler(x: SkiltBestilling): Promise<{ filer: FresFil[]; pris: SkiltPris }> {
  const p = await planleggValgt(x);
  if ("mangler" in p) throw new Error(`Mangler i oppsettet: ${p.mangler.join(", ")}`);
  const filer = await byggFresFiler(p.b, p.j);
  return { filer, pris: await prisSkilt(x) };
}

/** Standardsatsene fra skiltkalkulatoren Eirik godkjente 28.11.2026, til å fylle pris_config.skilt første gang. */
export function skiltOppsettStandard(): Record<string, any> {
  const s: any = STD_SATSER;
  const n = ["paaslagPlate", "paaslagRest", "paaslagMaskin", "paaslagArbeid", "oppstartMin", "avslutningMin", "avslutningFastMin", "avslutningPerSkiltMin",
    "oppstartUt", "plateByttMin", "appliseringOppstartMin", "appliseringMinPerM2", "haandteringMinPerObjekt", "haandteringMinPerOA", "betjeningAndel",
    "tomgangFaktor", "senkMm", "senkMmPerS", "falsMmPerS", "bukkMinPerBukk", "plateHentMin", "summaMmPerS", "dgPlate1", "dgPlate2Fra", "dgPlate2",
    "dgPlate3Fra", "dgPlate3", "dgMinOverhead", "printMaksMm", "paaslagFolie", "skjotGrenseKr", "lagOppstartMin", "lagMinPerStk", "printRuller"];
  const o: any = Object.fromEntries(n.map((k) => [k, s[k]]));
  o.printMinM2 = 0;
  return o;
}

/** Logoens høyde / bredde slik fresemotoren leser den (omriss, klipp). Brukes for låste mål på skiltlinja. */
export async function skiltForhold(pdf: Uint8Array): Promise<number> {
  const L: any = await lesDeler(pdf.slice(0), 1000);
  return L.hoyde > 0 ? L.hoyde / 1000 : 0;
}

/** Fargene i logoen slik fresemotoren leser dem, med andel av flaten (Eirik 04.12.2026: valget per farge på
 *  skiltlinja, print, innfarget folie eller platens farge). Platens egen farge kommer også med. */
export async function skiltFarger(pdf: Uint8Array): Promise<{ hex: string; andel: number; flerfarget: boolean }[]> {
  const L: any = await lesDeler(pdf.slice(0), 1000);
  const sum = new Map<string, { a: number; fl: boolean }>();
  // alle fargene i hvert element, ikke bare den som dekker mest (Byggoppdrag: den sorte kanten rundt
  // feltene kom ikke med, og kunne ikke få folie)
  for (const d of L.deler) {
    // gradienter gir trinn, ikke farger: der står bare fargen som dekker mest (Innovex 310562)
    const fa = !L.gradient && Array.isArray(d.farger) && d.farger.length ? d.farger : [{ hex: d.farge, andel: 1 }];
    for (const c of fa) { const k = String(c.hex).toUpperCase(); const v = sum.get(k) ?? { a: 0, fl: false }; v.a += d.areal * c.andel; v.fl ||= !!d.flerfarget; sum.set(k, v); }
  }
  const tot = [...sum.values()].reduce((a, v) => a + v.a, 0) || 1;
  return [...sum.entries()].map(([hex, v]) => ({ hex, andel: v.a / tot, flerfarget: v.fl })).sort((a, b) => b.andel - a.andel);
}
