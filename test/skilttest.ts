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
  const { satser, mangler } = skiltSatser(kilder);
  sjekk(!!satser && !mangler.length, `satsene bygges fra radene (${mangler.join(", ") || "ingen mangler"})`);
  const avvik = Object.entries(STD_SATSER).filter(([k, v]) => !["plateInnprisM2", "printTrapp", "printInnprisM2", "printRullMm", "print110100", "folieInnprisM2"].includes(k) && JSON.stringify((satser as any)?.[k]) !== JSON.stringify(v) && !(Math.abs((satser as any)?.[k] - (v as number)) < 0.05));
  sjekk(avvik.length === 0, `samme satser som kalkulatoren (${avvik.map(([k, v]) => `${k}: ${(satser as any)?.[k]} mot ${v}`).join("; ") || "alle like"})`);

  // plateskilt uten fil: samme pris som kalkulatoren
  const mm = 72 / 25.4;
  const lagR = async (w: number, h: number) => { const d = await PD.create(); const p = d.addPage([w * mm, h * mm]); p.drawRectangle({ x: 0, y: 0, width: w * mm, height: h * mm, color: RGB(0.2, 0.3, 0.8) }); return somPlateskilt(await d.save()); };
  const VBp = { kode: "851500", navn: "Vikubond hvit 3mm", lengde: 2000, bredde: 1000, pass: 1, mmPerS: 60, falsMmPerS: 45 };
  for (const [w, h, n] of [[600, 400, 1], [10, 10, 1], [600, 400, 10], [3000, 1000, 10]] as const) {
    const r = await prisSkilt({ type: "plate", breddeMm: w, hoydeMm: h, antall: n, plate: VIKU, kilder });
    const pdf = await lagR(w, h); const L: any = await lesDeler(pdf.slice(0), 1000);
    const j = await planleggSkilt({ pdf, breddeMm: w, plate: VBp, ordrenr: "1", produkt: "Skilt", antall: n, plateFarge: "#FFFFFF", plateskilt: true, delValg: Object.fromEntries(L.grupper.flatMap((g: any) => g.deler).map((id: number) => [id, "print"])) } as any);
    const f = prisFres(j, VBp as any, { antall: n, fals: false }, { ...STD_SATSER, plateInnprisM2: 135.08 });
    sjekk(r.ok && Math.abs(r.utpris - f.utpris) < 0.5 && Math.abs(r.innpris - f.innpris) < 0.5, `plateskilt ${w}x${h} ${n} stk: ${r.utpris.toFixed(0)} mot kalkulatoren ${f.utpris.toFixed(0)} (inn ${r.innpris.toFixed(0)} mot ${f.innpris.toFixed(0)})`);
  }
  // utfrest logo: samme pris som kalkulatoren
  const logo = new Uint8Array(readFileSync("informativ_hvit.pdf"));
  const PVCp = { kode: "850400", navn: "PVC Hvit 10 mm", lengde: 2440, bredde: 1220, pass: 2, mmPerS: 60, falsMmPerS: 80 };
  const r = await prisSkilt({ type: "utfrest", pdf: logo, breddeMm: 600, antall: 2, plate: PVC, print: false, kilder });
  const L: any = await lesDeler(logo.slice(0), 1000);
  const dv: any = {}; for (const g of L.grupper) for (const id of g.deler) dv[id] = "ingen";
  const j = await planleggFres({ pdf: logo, breddeMm: 600, plate: PVCp, ordrenr: "1", produkt: "Logo", antall: 2, plateFarge: "#FFFFFF", delValg: dv } as any);
  const f = prisFres(j, PVCp as any, { antall: 2, fals: false }, { ...STD_SATSER, plateInnprisM2: 251.04 });
  sjekk(r.ok && Math.abs(r.utpris - f.utpris) < 0.5, `utfrest logo 600 mm x 2: ${r.utpris.toFixed(0)} mot kalkulatoren ${f.utpris.toFixed(0)}`);

  // strategisk kost (Eirik 21.12.2026): kost 500 kr/t i innprisen, prisfaktor 404/500 gir samme utpris
  {
    const mk = kilder.maskiner!.map((m: any) => m.key === "multicam-3304" ? { ...m, kost_sats: 500, prisfaktor: 404 / 500 } : m);
    const k2 = await prisSkilt({ type: "utfrest", pdf: logo, breddeMm: 600, antall: 2, plate: PVC, print: false, kilder: { ...kilder, maskiner: mk } as any });
    sjekk(k2.ok && Math.abs(k2.utpris - r.utpris) < 0.01, `strategisk kost: utpris uendret (${k2.utpris.toFixed(2)} mot ${r.utpris.toFixed(2)})`);
    sjekk(k2.ok && k2.innpris > r.innpris, `strategisk kost: innpris opp (${k2.innpris.toFixed(0)} mot ${r.innpris.toFixed(0)})`);
    const mk2 = mk.map((m: any) => m.key === "multicam-3304" ? { ...m, kost_sats: 550 } : m);
    const k3 = await prisSkilt({ type: "utfrest", pdf: logo, breddeMm: 600, antall: 2, plate: PVC, print: false, kilder: { ...kilder, maskiner: mk2 } as any });
    sjekk(k3.ok && k3.utpris > k2.utpris, `strategisk kost: høyere kost gir høyere utpris (${k3.utpris.toFixed(0)} mot ${k2.utpris.toFixed(0)})`);
  }

  // ulåst høyde (Eirik 01.12.2026): samme høyde som logoen gir samme pris, høyere høyde strekker motivet
  {
    const naturlig = L.hoyde * 600 / 1000;
    const lik = await prisSkilt({ type: "utfrest", pdf: logo, breddeMm: 600, hoydeMm: naturlig, antall: 2, plate: PVC, print: false, kilder });
    const hoy = await prisSkilt({ type: "utfrest", pdf: logo, breddeMm: 600, hoydeMm: naturlig * 2, laast: false, antall: 2, plate: PVC, print: false, kilder });
    sjekk(lik.ok && Math.abs(lik.utpris - r.utpris) < 0.5, `utfrest med logoens egen høyde gir samme pris (${lik.utpris.toFixed(0)})`);
    const feilH = await prisSkilt({ type: "utfrest", pdf: logo, breddeMm: 600, hoydeMm: naturlig * 4, antall: 2, plate: PVC, print: false, kilder });
    sjekk(feilH.ok && Math.abs(feilH.utpris - r.utpris) < 0.5 && Math.abs((feilH.hoydeMm ?? 0) - naturlig) < 0.5, `låst: hoydeMm fra appen overses, logoens høyde brukes (${feilH.hoydeMm?.toFixed(1)} mm)`);
    sjekk(hoy.ok && hoy.utpris > r.utpris, `utfrest strukket til dobbel høyde koster mer (${hoy.utpris.toFixed(0)} mot ${r.utpris.toFixed(0)})`);
  }

  // mangler: ingen pris, ingen reserveverdi
  const m1 = await prisSkilt({ type: "plate", breddeMm: 600, hoydeMm: 400, antall: 1, plate: { ...VIKU, fres_pass: null }, kilder });
  sjekk(!m1.ok && m1.utpris === 0 && m1.mangler.some((x) => /pass/.test(x)), `plate uten fresedata gir ingen pris (${m1.mangler.join(", ")})`);
  // ingen plate valgt: én enkel beskjed (Eirik 10.12.2026)
  const m0 = await prisSkilt({ type: "plate", breddeMm: 600, hoydeMm: 400, antall: 1, plate: null, kilder } as any);
  sjekk(!m0.ok && m0.mangler.length === 1 && m0.mangler[0] === "Velg plate for å kalkulere", `uten plate: «${m0.mangler.join(", ")}»`);
  const m2 = await prisSkilt({ type: "plate", breddeMm: 600, hoydeMm: 400, antall: 1, plate: VIKU, kilder: { ...kilder, oppsett: { ...skiltOppsettStandard(), dgPlate1: undefined } } });
  sjekk(!m2.ok && m2.mangler.includes("skilt-oppsett: dgPlate1"), `manglende sats i oppsettet meldes (${m2.mangler.join(", ")})`);
  const m3 = await prisSkilt({ type: "utfrest", breddeMm: 600, antall: 1, plate: PVC, kilder });
  sjekk(!m3.ok && m3.mangler.includes("logofil"), "utfrest skilt uten fil gir ingen pris");
  const m4 = await prisSkilt({ type: "plate", breddeMm: 600, antall: 1, plate: VIKU, kilder });
  sjekk(!m4.ok && m4.mangler.includes("høyde"), "plateskilt uten fil og uten høyde gir ingen pris");

  // filer
  const ff = await lagSkiltFiler({ type: "plate", breddeMm: 600, hoydeMm: 400, antall: 2, plate: VIKU, ordrenr: "999999", kilder });
  sjekk(ff.filer.length >= 2 && ff.filer.some((x) => /Print/.test(x.navn)) && ff.filer.every((x) => x.data.length > 500), `filer for plateskilt (${ff.filer.map((x) => x.navn).join(" | ")})`);
  const fu = await lagSkiltFiler({ type: "utfrest", pdf: logo, breddeMm: 600, antall: 1, plate: PVC, ordrenr: "999999", kilder });
  sjekk(fu.filer.some((x) => /Fres/.test(x.navn)), `filer for utfrest skilt (${fu.filer.map((x) => x.navn).join(" | ")})`);

  if (feil) { console.log(`${feil} feil`); process.exit(1); }
  console.log("alt ok");
}
main();
