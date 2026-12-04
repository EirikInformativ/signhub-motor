// Skiltinngangen for SignHub (Fase 7 steg 1): samme pris som skiltkalkulatoren Eirik godkjente 28.11.2026,
// når databaseradene har de samme tallene. Mangler noe, regnes ingen pris.
import { readFileSync } from "fs";
import { PDFDocument as PD, rgb as RGB } from "pdf-lib";
import { prisSkilt, lagSkiltFiler, skiltSatser, skiltOppsettStandard, type SkiltKilder } from "../src/skilt.ts";
import { prisFres, STD_SATSER } from "../src/frespris.ts";
import { planleggSkilt, somPlateskilt } from "../src/fresskilt.ts";
import { planleggFres, lesDeler } from "../src/fres.ts";

let feil = 0;
const sjekk = (b: boolean, t: string) => { console.log(`${b ? "ok  " : "FEIL"} ${t}`); if (!b) feil++; };

// radene slik de lå i SignHub 28.11.2026 kl. 22
const kilder: SkiltKilder = {
  oppsett: skiltOppsettStandard(),
  timepris: 561, overhead: 1.5,
  maskiner: [
    { key: "multicam-3304", name: "MultiCam 3304 (fres)", leasing_per_aar: 147648, forsikring_per_aar: 3000, vedlikehold_per_aar: 30000, strom_andel_kr_per_aar: 5000, forventet_driftstimer_per_aar: 460, maskin_timekost: 404 },
    { key: "summa-f1612", name: "Summa F1612", maskin_timekost: 240 },
    { key: "canon-colorado-1650", name: "Canon Colorado 1650", maskin_timekost: 240, maskin_kost_per_m2: 12, kapasitet_m2_per_time: 20 },
  ],
  operasjoner: [
    { navn: "Hulling", oppstart_min: 1, per_stk_min: 0.5 }, { navn: "Avrunding hjørner", oppstart_min: 1, per_stk_min: 1 },
    { navn: "Klipping plate", oppstart_min: 5, per_m_omkrets_min: 1.5 }, { navn: "Renskjæring av folie rundt plate", oppstart_min: 0, per_m_omkrets_min: 0.25 },
    { navn: "Laminering maskin", oppstart_min: 20 }, { navn: "Laminering manuell", oppstart_min: 8, per_m2_min: 2 },
    { navn: "Rulle opp", oppstart_min: 3, per_m2_min: 1 }, { navn: "Summaskjæring thru", oppstart_min: 4, per_m2_min: 1 },
  ],
  print: {
    printmedie: { varenr: "810600", pris_per_m2: 38.73 }, laminat: { varenr: "830100", pris_per_m2: 45.44 },
    kalkulator: { blekk_sats: 10, arbeidstid_config: { lam_manuell_max_lm: 5.5 } },
    trapp: [{ m2_fra: 0, paslag_prosent: 308.2 }, { m2_fra: 1, paslag_prosent: 452.2 }, { m2_fra: 5, paslag_prosent: 389.2 }, { m2_fra: 25, paslag_prosent: 342.7 }, { m2_fra: 50, paslag_prosent: 287.2 }],
    prisConfig: { print: { material_multiplikator: { k: 0.002, gulv: 0.15 } } },
  },
  oppstartPrint: { oppstart_paslag_pct: 249.5, oppstart_print_rigg_min: 5, oppstart_snitt_bredde_m: 1.3, oppstart_folieskifte_min: 4, oppstart_materialspill_lm: 0.5, oppstart_snitt_pris_kr_per_m2: 44.43 },
};
const VIKU = { varenr: "851500", navn_velger: "Vikubond Hvit 3 mm", bredde: 2, lengde: 1, pris_per_m2: 135.08, fres_pass: 1, fres_mm_per_s: 60, fres_fals_mm_per_s: 45 };
const PVC = { varenr: "850400", navn_velger: "PVC Hvit 10 mm", bredde: 2.44, lengde: 1.22, pris_per_m2: 251.04, fres_pass: 2, fres_mm_per_s: 60, fres_fals_mm_per_s: 80 };

async function main() {
  const PVC19 = { varenr: "850500", navn_velger: "PVC Hvit 19 mm", bredde: 1.56, lengde: 1.22, pris_per_m2: 625.92, fres_pass: 3, fres_mm_per_s: 60, fres_fals_mm_per_s: 80 };
  const pdf = new Uint8Array(readFileSync("310562.pdf"));
  const H19 = { ...PVC19, bredde: 2.44, lengde: 1.22, levert_bredde: 1.56, levert_lengde: 1.22 };
  const plater: any = { "hvit dagens (levert 1560)": H19, "hvit kappet 1220": { ...H19, levert_bredde: 1.22 },
    "sort dagens (levert 1560)": { ...H19, navn_velger: "PVC Sort 19 mm", varenr: "850900", bredde: 3.05, pris_per_m2: 636.48 },
    "sort kappet 1525": { ...H19, navn_velger: "PVC Sort 19 mm", varenr: "850900", bredde: 3.05, levert_bredde: 1.525, pris_per_m2: 636.48 } };
  for (const [navn, pl] of Object.entries(plater)) for (const b of [600, 1000, 1500, 2000, 3000, 4000, 6200]) {
    const r = await prisSkilt({ type: "utfrest", pdf, breddeMm: b, laast: true, antall: 1, plate: pl as any, print: true, kilder });
    console.log("PRIS", navn, b, "ut", Math.round(r.utpris), "plater", r.plater, r.advarsler.join(" / ").slice(0,120));
  }
  for (const [b, laast, h] of [] as any) {
    const t0 = Date.now();
    const r = await prisSkilt({ type: "utfrest", pdf, breddeMm: b, hoydeMm: h, laast, antall: 1, plate: PVC19, print: true, kilder });
    console.log(b, laast, h, "->", r.ok, r.mangler, r.advarsler, "ut", Math.round(r.utpris), "inn", Math.round(r.innpris), "plater", r.plater, "h", r.hoydeMm && Math.round(r.hoydeMm), Date.now()-t0, "ms");
  }
  const f = await lagSkiltFiler({ type: "utfrest", pdf, breddeMm: 6200, laast: true, antall: 1, plate: { ...PVC19, bredde: 2.44, lengde: 1.22, levert_bredde: 1.22, levert_lengde: 1.22 }, print: true, kilder, ordrenr: "400417", produkt: "Logo" } as any);
  console.log(f.filer.map((x: any) => x.navn).join("\n"));
  const { writeFileSync } = await import("fs"); for (const x of f.filer as any[]) writeFileSync("/tmp/k9_"+x.navn.replace(/ /g,"_"), x.data);
}
main();
