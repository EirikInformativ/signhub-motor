/**
 * Korrektur (A4 staaende) og produksjonsskisse (A4 liggende, skalert x3) for fres, som en del av filpakken
 * (Eirik 27.11.2026). Bygget etter skillene «korrektur» og «produksjonsskisse» (variant fres med print):
 * Informativs korrekturmal med DESIGN ©UTKAST-feltet, maalestokk og maalpiler, arbeidsrekkefoelge.
 */
import { PDFDocument, StandardFonts, rgb, degrees, type PDFFont, type PDFPage, type PDFEmbeddedPage } from "pdf-lib";
import { KORREKTURMAL } from "./fresmal.ts";
import { lesDeler, lesFor, grupper, plateSignatur, FRES_GEO, type FresBestilling, type FresJobb } from "./fres.ts";
import { bbox } from "./fresgeo.ts";
import type { MultiPoly } from "./pdfbaner.ts";

const MM = 72 / 25.4;
const INK = rgb(0.137, 0.122, 0.125), GREY = rgb(0.45, 0.45, 0.45), FRES = rgb(0, 0.62, 0.38), RED = rgb(0.85, 0.15, 0.15);
const fra64 = (s: string) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const hexRgb = (h: string) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return rgb(v[0] || 0, v[1] || 0, v[2] || 0); };
const dato = () => { const d = new Date(); return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`; };
const komma = (v: number) => String(Math.round(v)).replace(".", ",");
/** WinAnsi taaler ikke alt: bytt ut tegn Helvetica ikke har */
const ren = (s: string) => s.replace(/[–—]/g, ",").replace(/[^\x20-\x7E -ÿ]/g, "");

interface Tegner { page: PDFPage; H: number; reg: PDFFont; bold: PDFFont }
/** tekst med y maalt ovenfra (som i skillene) */
function T(t: Tegner, x: number, y: number, s: string, font: "reg" | "bold" = "reg", size = 9, col = INK, align: "l" | "c" | "r" = "l", rot = 0) {
  const f = font === "bold" ? t.bold : t.reg, tx = ren(s), w = f.widthOfTextAtSize(tx, size);
  if (rot === 90) { t.page.drawText(tx, { x: x + size * 0.35 + size * 0.7, y: t.H - (y + w / 2), size, font: f, color: col, rotate: degrees(90) }); return; }
  t.page.drawText(tx, { x: x - (align === "c" ? w / 2 : align === "r" ? w : 0), y: t.H - y, size, font: f, color: col });
}
function Lj(t: Tegner, a: [number, number], b: [number, number], w = 0.4, col = INK, dash?: number[]) {
  t.page.drawLine({ start: { x: a[0], y: t.H - a[1] }, end: { x: b[0], y: t.H - b[1] }, thickness: w, color: col, dashArray: dash });
}
function pil(t: Tegner, tip: [number, number], d: [number, number], s = 4) {
  const [x, y] = tip, [dx, dy] = d, px = -dy, py = dx;
  const p = [[x, y], [x - dx * s + px * s * 0.35, y - dy * s + py * s * 0.35], [x - dx * s - px * s * 0.35, y - dy * s - py * s * 0.35]];
  t.page.drawSvgPath(`M${p[0][0]},${p[0][1]} L${p[1][0]},${p[1][1]} L${p[2][0]},${p[2][1]} Z`, { x: 0, y: t.H, color: INK, borderWidth: 0 });
}
function maalH(t: Tegner, x0: number, x1: number, y: number, lab: string, size = 9) { Lj(t, [x0, y], [x1, y]); pil(t, [x0, y], [-1, 0]); pil(t, [x1, y], [1, 0]); T(t, (x0 + x1) / 2, y - 3, lab, "bold", size, INK, "c"); }
function maalV(t: Tegner, y0: number, y1: number, x: number, lab: string, size = 9) { Lj(t, [x, y0], [x, y1]); pil(t, [x, y0], [0, -1]); pil(t, [x, y1], [0, 1]); T(t, x + 3, (y0 + y1) / 2, lab, "bold", size, INK, "l", 90); }
/** flate i mm (y opp) som SVG-sti i side-punkter (y ned), med origo (ox, oy) og skala s */
function sti(mp: MultiPoly, ox: number, oy: number, s: number, hoyde: number) {
  let d = "";
  for (const p of mp) for (const r of p) r.forEach(([x, y], i) => { d += `${i ? "L" : "M"}${(ox + x * s).toFixed(2)},${(oy + (hoyde - y) * s).toFixed(2)} `; });
  return d + "Z";
}
function brytLinje(f: PDFFont, s: string, size: number, maks: number): string[] {
  const ord = ren(s).split(" "), ut: string[] = []; let l = "";
  for (const o of ord) { const prov = l ? l + " " + o : o; if (f.widthOfTextAtSize(prov, size) > maks && l) { ut.push(l); l = o; } else l = prov; }
  if (l) ut.push(l);
  return ut;
}

interface Felles { L: Awaited<ReturnType<typeof lesDeler>>; valg: (id: number) => "print" | "folie" | "ingen"; plateHex: string; overflate: string; kodeHex: Map<string, string> }
async function felles(b: FresBestilling, j: FresJobb): Promise<Felles> {
  const L = await lesFor(b, j.vei === "fres");
  const valg = (id: number): "print" | "folie" | "ingen" => {
    const d = j.deler.find((x) => x.id === id), o = d?.opphav ?? id;
    if (d?.print) return j.folieReg ? "folie" : "print";
    const v = b.delValg?.[id] ?? b.delValg?.[o];
    return v === "folie" ? "folie" : v === "print" ? "print" : "ingen";
  };
  const pf = b.plateFarge ?? "#FFFFFF";
  const plateHex = pf === "klar" ? "#DFE9EE" : pf;
  const v = new Set(L.deler.map((d) => valg(d.id)));
  const koder = [...new Set([...Object.values(b.delFolie ?? {}), ...Object.values(b.delLagFolie ?? {}).flatMap((m) => Object.values(m)), ...(j.folieReg?.koder ?? [])].filter((k) => k !== "negativt"))];
  const deler: string[] = [];
  if (v.has("print")) deler.push(v.size === 1 ? `print på alle elementer (${b.foliekode ?? "3165-215"})` : `print (${b.foliekode ?? "3165-215"})`);
  if (v.has("folie")) deler.push(`innfarget folie ${koder.join(", ")}`);
  if (v.has("ingen")) deler.push(v.size === 1 ? "i platens farge" : "resten i platens farge");
  const kodeHex = new Map<string, string>();
  // folien har fargen som ble valgt, d.farge (400422: bunn var den sorte konturen, og feltene ble tegnet sorte)
  for (const [id, k] of Object.entries(b.delFolie ?? {})) { const d = L.deler.find((x) => x.id === +id); if (d && !kodeHex.has(k)) kodeHex.set(k, d.farge); }
  return { L, valg, plateHex, overflate: deler.join(", "), kodeHex };
}

/** Logoen slik den blir: originalen, med elementene i platens farge tegnet i platefargen med tynt omriss. */
async function tegnLogo(t: Tegner, doc: PDFDocument, b: FresBestilling, F: Felles, x: number, yTopp: number, s: number) {
  const { L } = F, bredde = b.breddeMm, hoyde = L.hoyde;
  const kilde = await PDFDocument.load(b.pdf, { ignoreEncryption: true });
  const ptW = bredde / L.k, ptH = hoyde / L.k;
  let side: PDFEmbeddedPage | null = null;
  try { side = await doc.embedPage(kilde.getPage(0), { left: L.X0, bottom: L.Y0, right: L.X0 + ptW, top: L.Y0 + ptH }); } catch { side = null; }
  if (side) t.page.drawPage(side, { x, y: t.H - yTopp - hoyde * s, width: bredde * s, height: hoyde * s });
  for (const d of L.deler) {
    if (F.valg(d.id) !== "ingen") continue;
    t.page.drawSvgPath(sti(d.geo, x, yTopp, s, hoyde), { x: 0, y: t.H, color: hexRgb(F.plateHex), borderColor: GREY, borderWidth: 0.3 });
  }
}

export async function byggKorrektur(b: FresBestilling, j: FresJobb): Promise<Uint8Array> {
  const F = await felles(b, j);
  const doc = await PDFDocument.create();
  const [mal] = await doc.embedPdf(fra64(KORREKTURMAL), [0]);
  const page = doc.addPage([595.276, 841.89]);
  page.drawPage(mal, { x: 0, y: 0 });
  const t: Tegner = { page, H: 841.89, reg: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  const LM = 21.26, RM = 575.45, produkt = b.produkt ?? "Logo", B = Math.round(b.breddeMm), H = Math.round(F.L.hoyde);
  T(t, LM, 62, produkt.toUpperCase(), "bold", 22);
  T(t, LM, 80, j.vei === "summa" || j.vei === "helplate" ? `Skilt i ${b.plate.navn}` : `Utfrest i ${b.plate.navn}`, "reg", 13);
  T(t, RM, 62, "KORREKTUR", "bold", 14, INK, "r"); T(t, RM, 80, `Ordre ${b.ordrenr}  ·  rev. 1`, "reg", 11, INK, "r");
  Lj(t, [LM, 92], [RM, 92]);
  const rader: [string, string][] = [["Ordrenr.", b.ordrenr], ["Format", `${B} x ${H} mm`], ["Antall", `${Math.max(1, b.antall ?? 1)} stk`],
    ["Spesifikasjon", `${b.plate.navn}, ${F.overflate}`]];
  if (b.fals) rader.push(["Utførelse", "Fals rundt ytterkanten"]);
  if (j.delt) rader.push(["Utførelse", `Delt i ${j.delt.deler.length} deler som monteres kant i kant: ${j.delt.deler.map((x) => `${x.navn} ${Math.round(x.mm[0])} x ${Math.round(x.mm[1])} mm`).join(", ")}`]);
  for (const sk of j.skjot ?? []) {
    const d = F.L.deler.find((x) => x.id === sk.del); if (!d) continue;
    const [a0, b0, a1, b1] = bbox(d.geo), langs = a1 - a0 >= b1 - b0;
    rader.push(["Utførelse", `Elementet på ${Math.round(Math.max(a1 - a0, b1 - b0))} mm skjøtes i ${sk.stykker} deler, ${langs ? "loddrett" : "vannrett"} skjøt (stiplet rødt)`]);
  }
  rader.push(["Dato", dato()]);
  let y = 112;
  for (const [k, v] of rader) { T(t, LM, y, k, "bold", 9.5); for (const l of brytLinje(t.reg, v, 9.5, RM - LM - 74)) { T(t, LM + 74, y, l, "reg", 9.5); y += 13; } y += 2; }
  const DW = 520, HB = 470, TOPY = Math.max(y + 40, 250);
  const en = B * MM <= DW && H * MM <= HB;
  const s = en ? MM : Math.min(DW / B, HB / H);
  const w = B * s, h = H * s, x0 = 595.276 / 2 - w / 2;
  await tegnLogo(t, doc, b, F, x0, TOPY, s);
  // delt skilt: skjoetene stiplet, med delenes navn
  // skjoette elementer: kuttene stiplet paa tvers av elementet
  for (const sk of j.skjot ?? []) {
    const d = F.L.deler.find((x) => x.id === sk.del); if (!d) continue;
    const [a0, b0, a1, b1] = bbox(d.geo), langs = a1 - a0 >= b1 - b0, Hl = F.L.hoyde;
    for (const k of sk.kuttMm) {
      if (langs) Lj(t, [x0 + (a0 + k) * s, TOPY + (Hl - b1) * s - 6], [x0 + (a0 + k) * s, TOPY + (Hl - b0) * s + 6], 0.8, RED, [4, 3]);
      else Lj(t, [x0 + a0 * s - 6, TOPY + (Hl - (b0 + k)) * s], [x0 + a1 * s + 6, TOPY + (Hl - (b0 + k)) * s], 0.8, RED, [4, 3]);
    }
  }
  if (j.delt?.kutt) {
    let X = 0; for (const v of j.delt.kutt.xs.slice(0, -1)) { X += v; Lj(t, [x0 + X * s, TOPY], [x0 + X * s, TOPY + h], 0.8, RED, [4, 3]); }
    let Y = 0; for (const v of j.delt.kutt.ys.slice(0, -1)) { Y += v; Lj(t, [x0, TOPY + h - Y * s], [x0 + w, TOPY + h - Y * s], 0.8, RED, [4, 3]); }
    let n = 0; const ys = j.delt.kutt.ys, xs = j.delt.kutt.xs;
    for (let iy = ys.length - 1; iy >= 0; iy--) { const yt = ys.slice(0, iy + 1).reduce((a, c) => a + c, 0); let xa = 0;
      for (const xv of xs) { const nv = j.delt.deler[n++]?.navn ?? ""; T(t, x0 + (xa + xv / 2) * s, TOPY + h - (yt - ys[iy] / 2) * s + 4, nv, "bold", 12, RED, "c"); xa += xv; } }
  }
  const g = 12;
  Lj(t, [x0, TOPY - 4], [x0, TOPY - g - 4], 0.3, GREY); Lj(t, [x0 + w, TOPY - 4], [x0 + w, TOPY - g - 4], 0.3, GREY);
  Lj(t, [x0 + w + 4, TOPY], [x0 + w + g + 4, TOPY], 0.3, GREY); Lj(t, [x0 + w + 4, TOPY + h], [x0 + w + g + 4, TOPY + h], 0.3, GREY);
  maalH(t, x0, x0 + w, TOPY - g, `${B} mm`); maalV(t, TOPY, TOPY + h, x0 + w + g, `${H} mm`);
  T(t, x0, TOPY + h + 16, en ? "Faktisk størrelse 1:1 (skriv ut i 100 %)" : `Målestokk 1:${Math.round(MM / s)}`, "reg", 8.5, GREY);
  doc.setTitle(`${b.ordrenr} Korrektur ${produkt}`); doc.setAuthor("Informativ Skilt & Dekor AS");
  return await doc.save();
}

/** Foliefeltet med maal og plassering, saa det kan skjæres og legges uten å gjette (Eirik 27.11.2026). */
export function feltTekst(z: { x0: number; y0: number; x1: number; y1: number }, kode: string): string {
  // staaende plate (Eirik 04.12.2026): liggende x er hoeyden fra nedre kant, liggende y avstanden fra hoyre kant
  const w = Math.round(z.y1 - z.y0), h = Math.round(z.x1 - z.x0), x = Math.round(z.y0), y = Math.round(z.x0);
  const pos = x === 0 && y === 0 ? "i hjørnet nede til høyre" : x === 0 ? `inntil høyre kant, ${y} mm fra nedre kant`
    : y === 0 ? `inntil nedre kant, ${x} mm fra høyre kant` : `${x} mm fra høyre og ${y} mm fra nedre kant`;
  return `${kode} ${w} x ${h} mm, ${pos}`;
}

/** Arbeidsrekkefoelgen, kort, ut fra hva jobben inneholder. */
const KNIVMAT = new Set(["850200", "850600", "850300", "850700"]);
function arbeid(b: FresBestilling, j: FresJobb): string[] {
  const steg: string[] = [];
  const n = Math.max(1, b.antall ?? 1), folie = b.foliekode ?? "3165-215";
  if (j.vei === "summa") {
    return [`Hent ${j.plater.length > 1 ? `${j.plater.length} plater` : "platen"} på lager.`, `Print på Colorado (${folie}), ${n} stk.`,
      "Rengjør platen og legg på printene ett og ett, med regmerkene hele.",
      `Skjær gjennom folie og plate på Summa med kniv, kamera på regmerkene. Kjør fila ${n} gang${n > 1 ? "er" : ""}.`,
      ...(j.borr?.length ? [`Bor ${j.borr.length} hull per skilt ved borremerkene (Ø ${j.skiltForm?.hull?.type === "avstand" ? "9 mm, avstandsstykker" : "5 mm, skruer"}).`] : []), "Kvalitetssikre, rydd og pakk."];
  }
  if (j.vei === "helplate" && j.klipp) {
    const d = j.deler[0], [x0, y0, x1, y1] = bbox(d.geo), m = j.plater.length;
    const rest = j.plater.some((p) => p.kappL || p.brukt[0] < b.plate.lengde - 2);
    return [`Hent ${m > 1 ? `${m} plater` : "platen"} på lager.`, `${KNIVMAT.has(b.plate.kode) ? "Kapp" : "Klipp"} platene til ${Math.round(x1 - x0)} x ${Math.round(y1 - y0)} mm (${j.klipp.kutt} kutt, se platene).${rest ? " Brukbar rest (minst 500 mm) går på lager." : ""}`,
      `Print på Colorado (${folie}), ${n} stk, og thru på Summa (folien ${FRES_GEO.bleed} mm større enn platen).`,
      ...(j.avrundHaand ? [`Rund ${j.avrundHaand === 4 ? "hjørnene" : `${j.avrundHaand} hjørner (ytterhjørnene)`} for hånd, R ${j.skiltForm?.radius} mm.`] : []), "Rengjør platene og legg på folien.", "Renskjær langs platekanten med kniv.",
      ...(j.borr?.length ? [`Bor ${j.borr.length} hull per skilt ved borremerkene (Ø ${j.skiltForm?.hull?.type === "avstand" ? "9 mm, avstandsstykker" : "5 mm, skruer"}).`] : []), "Kvalitetssikre, rydd og pakk."];
  }
  if (j.vei === "helplate") {
    return [`Hent ${n > 1 ? `${n} hele plater` : "en hel plate"} på lager.`, `Print på Colorado (${folie}), ${n} stk, og thru på Summa (folien ${FRES_GEO.bleed} mm større enn platen).`,
      ...(j.avrundHaand ? [`Rund ${j.avrundHaand === 4 ? "hjørnene" : `${j.avrundHaand} hjørner (ytterhjørnene)`} for hånd, R ${j.skiltForm?.radius} mm.`] : []), "Rengjør platen og legg på folien.", "Renskjær langs platekanten med kniv.",
      ...(j.borr?.length ? [`Bor ${j.borr.length} hull per skilt ved borremerkene (Ø ${j.skiltForm?.hull?.type === "avstand" ? "9 mm, avstandsstykker" : "5 mm, skruer"}).`] : []), "Kvalitetssikre, rydd og pakk."];
  }
  const pr = j.plater.filter((p) => p.merker.length);
  const soner = j.plater.flatMap((p) => p.soner ?? []);
  if (soner.length) {
    const flere = j.plater.filter((p) => p.soner?.length).length > 1;
    // maal og plassering staar paa platene i skissen; her bare hva som skjæres (Eirik 04.12.2026)
    steg.push(`Skjær foliefeltene og legg dem på ${flere ? "platene" : "platen"} før fresing: det første helt i hjørnet nede til høyre, de neste kant i kant oppover, i rekkefølgen under.`);
    for (const [i, p] of j.plater.entries()) { const zs = (p.soner ?? []).filter((z) => z.farge !== "print"); if (!zs.length) continue;
      steg.push(`${flere ? `Plate ${i + 1}: ` : ""}${zs.map((z) => `${b.folieKoder?.[z.farge] ?? z.farge} ${Math.round(z.y1 - z.y0)} x ${Math.round(z.x1 - z.x0)} mm`).join(", ")}.`); }
  }
  const fr = j.folieReg;
  if (pr.length) {
    const felt = pr.some((p) => p.felt?.length);
    if (fr) {
      // folie med regmerker (Eirik 10.12.2026): ingen print, folien skjæres med negative regmerker
      steg.push(`Skjær foliefilene (${fr.koder.join(", ")}) og luk dem. Regmerkene er hull i bunnfolien ${fr.bunn}.`);
      if (fr.koder.length > 1) steg.push(`Legg fargene oppå bunnfolien med transfertape, med regmerkehullene over hullene i bunnfolien.`);
    } else {
      steg.push(`Print på Colorado (${b.foliekode ?? "3165-215"}).`);
      steg.push(felt ? "Kiss og thru på Summa." : "Thru på Summa.");
    }
    const p = pr[0];
    let tx = 0, ty = 0;
    if (p.thru) { tx = p.thru[0]; ty = p.thru[1]; }
    else if (j.thru) {
      const q = p.plasseringer.find((x) => x.del < 0);
      if (q) { const a = (q.vinkel * Math.PI) / 180, c = Math.cos(a), s2 = Math.sin(a), [t0, u0, t1, u1] = j.thru;
        const pts = [[t0, u0], [t1, u0], [t1, u1], [t0, u1]].map(([x, y]) => [c * x - s2 * y + q.dx, s2 * x + c * y + q.dy]);
        tx = Math.min(...pts.map((v) => v[0])); ty = Math.min(...pts.map((v) => v[1])); }
    }
    // folien følger formen og har ingen rett kant å måle fra: montøren treffer på midten av regmerkehullet
    const m0 = fr && p.merker.length ? p.merker.reduce((a, b2) => (b2[0] + b2[1] < a[0] + a[1] ? b2 : a)) : null;
    steg.push(m0
      ? `Lim folien på den stående platen med midten av regmerkehullet nede til høyre ${Math.round(m0[1])} mm fra høyre og ${Math.round(m0[0])} mm fra nedre platekant.`
      : `Lim ${fr ? "folien" : "printet"} på den stående platen med thru-kanten ${Math.round(ty)} mm fra høyre og ${Math.round(tx)} mm fra nedre platekant.`);
    if (fr) {
      const pf = (b.plateFarge ?? "#FFFFFF").toLowerCase(), v = /^#[0-9a-f]{6}$/.test(pf) ? [1, 3, 5].map((i) => parseInt(pf.slice(i, i + 2), 16)) : [255, 255, 255];
      if (Math.max(...v) > 60) steg.push(`Legg sorte regmerker (${2 * FRES_GEO.regR} mm) i regmerkehullene: fresen leser bare sorte merker.`);
    }
    if (felt && !fr) steg.push("Trekk av det gule feltet i ett stykke.");
    steg.push(`${pr.length > 1 ? "Fres platene" : "Fres platen"} med ${fr ? "folie" : "print"}, med kamera på regmerkene.`);
    if (pr.length < j.plater.length) steg.push(`Fres resten av platene (uten ${fr ? "folie" : "print"} og regmerker).`);
  } else steg.push(j.plater.length > 1 ? "Fres platene." : "Fres platen.");
  if (b.fals) steg.push("Bytt til V-fres og fres falsen (18 000 rpm).");
  if (j.plater.some((p) => p.kapp || p.kappL)) steg.push("Kapp-linjene freses til slutt. Restene av platen går tilbake på lager.");
  if (j.skiltForm?.bukk) steg.push(`Buk platen langs innhukene (${j.skiltForm.bukk.antall === 2 ? "to sider" : "én side"}, ${j.skiltForm.bukk.mm} mm fra kanten).`);
  if (j.lag) steg.push("Skjær lagfilene, luk og legg dem på elementene etter fresingen, nederste farge først.");
  steg.push("Kvalitetssikre, rydd og pakk.");
  return steg;
}

export async function byggProduksjonsskisse(b: FresBestilling, j: FresJobb, filer: { navn: string }[], printSider: Map<number, Uint8Array>): Promise<Uint8Array> {
  const F = await felles(b, j);
  const doc = await PDFDocument.create();
  const page = doc.addPage([842, 595]);
  const t: Tegner = { page, H: 595, reg: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  const LM = 34, RM = 808, objekt = b.produkt ?? "Logo";
  const unike: { i: number; n: number }[] = [];
  j.plater.forEach((p, i) => { const u = unike.find((x) => plateSignatur(j.plater[x.i]) === plateSignatur(p)); if (u) u.n++; else unike.push({ i, n: 1 }); });
  T(t, LM, 48, "PRODUKSJONSSKISSE", "bold", 20);
  T(t, LM, 66, `${j.vei === "summa" ? "Skilt skåret på Summa" : j.vei === "helplate" ? "Skilt i hel plate" : `Utfrest ${objekt.toLowerCase()}`}, ${Math.max(1, b.antall ?? 1)} stk, ${j.plater.length} plate${j.plater.length > 1 ? "r" : ""}`, "reg", 12);
  T(t, RM, 48, `Ordre ${b.ordrenr}`, "bold", 13, INK, "r"); T(t, RM, 66, dato(), "reg", 10, INK, "r");
  Lj(t, [LM, 76], [RM, 76]);
  const print = filer.filter((f) => /Print/.test(f.navn)).map((f) => f.navn), fres = filer.filter((f) => / Fres /.test(f.navn)).map((f) => f.navn);
  const lag = filer.filter((f) => /Kiss|Appliser/.test(f.navn) && !/Print/.test(f.navn)).map((f) => f.navn);
  // kort: ett navn per filtype, ikke alle delene etter hverandre (Eirik 01.12.2026: «altfor mye tekst»)
  const kort = (navn: string[]) => {
    const baser = [...new Set(navn.map((n) => n.replace(/ del \d+ av \d+/, "").replace(/\.pdf$/, "")))];
    // eksakte filnavn (Eirik 04.12.2026): produksjonen skal finne fila med navnet i skissen
    void baser; return navn.map((n) => n.replace(/\.pdf$/, "")).join(", ");
  };
  const linjer: [string, string][] = [["Materiale", `${b.plate.navn}, ${F.overflate}`]];
  if (print.length) linjer.push([print.length > 1 ? "Printfiler" : "Printfil", kort(print)]);
  if (fres.length) linjer.push([fres.length > 1 ? "Fresefiler" : "Fresefil", kort(fres)]);
  if (lag.length) linjer.push([j.folieReg && !j.lag ? "Folie" : "Folie oppå", kort(lag)]);
  linjer.push(["Mål", `${Math.round(b.breddeMm)} x ${Math.round(F.L.hoyde)} mm`]);
  let y = 94;
  for (const [k, v] of linjer) { T(t, LM, y, k, "bold", 9); for (const l of brytLinje(t.reg, v, 8.5, RM - LM - 62)) { T(t, LM + 62, y, l, "reg", 8.5); y += 11.5; } y += 2; }
  // bunnfeltet fra korrekturmalen (DESIGN ©UTKAST, juridisk tekst, logo) over hele bredden
  const malDoc = await PDFDocument.load(fra64(KORREKTURMAL));
  const fotSide = await doc.embedPage(malDoc.getPage(0), { left: 21.16, bottom: 841.89 - 828, right: 575.45, top: 841.89 - 778 });
  const fh = ((RM - LM) * 50) / (575.45 - 21.16);
  page.drawPage(fotSide, { x: LM, y: 8, width: RM - LM, height: fh });
  // tegningen: platene staaende side ved side (Eirik 04.12.2026: fresen tenker vertikalt, origo nede til
  // hoyre), samme maalestokk, bunnjustert; hoeyre kolonne til logo og arbeidsrekkefoelge
  const KOL = 210, top = y + 22, bunn = 595 - 8 - fh - 34;
  const venstreB = RM - LM - KOL - 20, gap = 40;
  const PL = b.plate.lengde, PB = b.plate.bredde;
  // Summa og hel plate er ikke fres: der staar platen liggende som foer
  const staa = j.vei !== "summa" && j.vei !== "helplate";
  const BW = staa ? PB : PL, BH = staa ? PL : PB;
  const s = Math.min((venstreB - (staa ? gap : 18) * (unike.length - 1)) / (BW * unike.length), (bunn - top - 14) / BH);
  let x = LM;
  for (const [k, { i, n }] of unike.entries()) {
    const p = j.plater[i];
    // platen tegnes liggende paa et eget lerret og legges inn dreid 90 grader mot klokka:
    // liggende (0, 0) havner nede til hoyre, lengden gaar opp
    const tmp = await PDFDocument.create();
    const cw = PL * s, ch = PB * s, cp = tmp.addPage([cw, ch]);
    const X = (v: number) => v * s, Y = (v: number) => v * s;
    cp.drawRectangle({ x: 0, y: 0, width: cw, height: ch, color: hexRgb(F.plateHex), borderColor: INK, borderWidth: 0.8 });
    for (const z of p.soner ?? []) {
      const zh = /^#/.test(z.farge) ? z.farge : F.kodeHex.get(z.farge);
      cp.drawRectangle({ x: X(z.x0), y: Y(z.y0), width: (z.x1 - z.x0) * s, height: (z.y1 - z.y0) * s, color: zh ? hexRgb(zh) : rgb(0.85, 0.85, 0.85), opacity: 0.35, borderColor: INK, borderWidth: 0.6, borderDashArray: [3, 2] });
    }
    const ps = printSider.get(i);
    if (ps) {
      try {
        const pd = await PDFDocument.load(ps); const [ep] = await tmp.embedPdf(pd, [0]);
        if (p.thru) cp.drawPage(ep, { x: X(p.thru[0]), y: Y(p.thru[1]), width: (p.thru[2] - p.thru[0]) * s, height: (p.thru[3] - p.thru[1]) * s });
        else if (j.thru) for (const q of p.plasseringer.filter((q2) => q2.del < 0)) {
          const a = (q.vinkel * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a), [t0, u0, t1, u1] = j.thru;
          const px = c * t0 - sn * u0 + q.dx, py = sn * t0 + c * u0 + q.dy;
          cp.drawPage(ep, { x: X(px), y: Y(py), width: (t1 - t0) * s, height: (u1 - u0) * s, rotate: degrees(q.vinkel) });
        }
      } catch { /* printet vises ikke, fresebanene står */ }
    }
    for (const q of p.plasseringer) {
      if (q.del < 0) continue;
      const v = F.valg(q.del), d = j.deler.find((x2) => x2.id === q.del)!;
      const fyll = v === "print" ? undefined : v === "folie" ? hexRgb(b.delFolie?.[q.del] != null || b.delFolie?.[d.opphav ?? -1] != null ? d.farge : d.bunn ?? d.farge) : hexRgb(F.plateHex);
      cp.drawSvgPath(sti(q.geo, 0, 0, s, PB), { x: 0, y: ch, color: fyll, borderColor: FRES, borderWidth: 0.6 });
    }
    for (const [mx, my] of p.merker) cp.drawCircle({ x: X(mx), y: Y(my), size: Math.max(1, 3 * s), color: INK });
    const kappL = (a: [number, number], c: [number, number]) => cp.drawLine({ start: { x: a[0], y: a[1] }, end: { x: c[0], y: c[1] }, thickness: 0.8, color: RED, dashArray: [4, 3] });
    if (p.kapp) kappL([X(p.kapp.x), Y(p.kapp.y0)], [X(p.kapp.x), Y(p.kapp.y1)]);
    if (p.kappL) kappL([X(p.kappL.x0), Y(p.kappL.y)], [X(p.kappL.x1), Y(p.kappL.y)]);
    const [lerret] = await doc.embedPdf(await tmp.save(), [0]);
    const yb = 595 - bunn;
    if (staa) {
      const xr = x + PB * s;
      page.drawPage(lerret, { x: xr, y: yb, width: cw, height: ch, rotate: degrees(90) });
      // maal: utlegget maalt fra origo nede til hoyre
      maalV(t, bunn - p.brukt[0] * s, bunn, xr + 6, komma(p.brukt[0]), 8);
      maalH(t, xr - p.brukt[1] * s, xr, bunn - PL * s - 8, komma(p.brukt[1]), 8);
      // foliefeltene med maal (Eirik 04.12.2026): de ligger kant i kant fra hjørnet nede til hoyre, saa
      // storrelsen inne i feltet er nok
      for (const z of p.soner ?? []) {
        if (z.farge === "print") continue;
        const fx0 = xr - z.y1 * s, fx1 = xr - z.y0 * s, fyT = bunn - z.x1 * s, fyB = bunn - z.x0 * s;
        Lj(t, [fx0, fyB], [fx1, fyB], 0.9, INK); Lj(t, [fx0, fyT], [fx1, fyT], 0.9, INK);
        Lj(t, [fx0, fyT], [fx0, fyB], 0.9, INK); Lj(t, [fx1, fyT], [fx1, fyB], 0.9, INK);
        const kode = b.folieKoder?.[z.farge] ?? z.farge, w = Math.round(z.y1 - z.y0), h = Math.round(z.x1 - z.x0);
        const linjer = [kode, `${w} x ${h}`];
        const fs = Math.min(7, Math.max(5, (fyB - fyT - 4) / linjer.length / 1.15));
        const bx = (fx0 + fx1) / 2, by0 = (fyT + fyB) / 2 - ((linjer.length - 1) * fs * 1.15) / 2 + fs * 0.35;
        const bw = Math.max(...linjer.map((l) => t.bold.widthOfTextAtSize(ren(l), fs))) + 4;
        page.drawRectangle({ x: bx - bw / 2, y: t.H - (by0 + (linjer.length - 1) * fs * 1.15 + fs * 0.45), width: bw, height: linjer.length * fs * 1.15 + 1, color: rgb(1, 1, 1), opacity: 0.85 });
        linjer.forEach((l, k2) => T(t, bx, by0 + k2 * fs * 1.15, l, "bold", fs, INK, "c"));
      }
    } else {
      page.drawPage(lerret, { x, y: yb, width: cw, height: ch });
      maalH(t, x, x + p.brukt[0] * s, bunn - PB * s - 8, komma(p.brukt[0]), 8);
      maalV(t, bunn - p.brukt[1] * s, bunn, x + PL * s + 6, komma(p.brukt[1]), 8);
    }
    T(t, x, bunn + 13, `Plate ${k + 1}${n > 1 ? `, ${n} stk` : ""}`, "bold", 9.5);
    x += BW * s + (staa ? gap : 18);
  }
  T(t, LM, bunn + 27, `Grønt: ${j.vei === "summa" ? "knivlinje" : j.vei === "helplate" ? "platekant" : "fresebane"}${j.plater.some((p) => p.kapp || p.kappL) ? ", rødt stiplet: kapp" : ""}. ${staa ? `Platen står, ${PB} x ${PL} mm, origo nede til høyre` : `Platen ${PL} x ${PB} mm`}. Målene er utlegget på platen.`, "reg", 8, GREY);
  // hoeyre kolonne
  const kx = RM - KOL;
  T(t, kx, top + 4, "Ferdig logo", "bold", 11);
  const ls = Math.min((KOL - 6) / b.breddeMm, 90 / F.L.hoyde);
  await tegnLogo(t, doc, b, F, kx, top + 22, ls);
  const ly = top + 22 + F.L.hoyde * ls;
  maalH(t, kx, kx + b.breddeMm * ls, top + 18, `${Math.round(b.breddeMm)}`, 8);
  T(t, kx, ly + 12, `Høyde ${Math.round(F.L.hoyde)} mm`, "reg", 8, GREY);
  let ay = ly + 34;
  T(t, kx, ay, "Arbeidsrekkefølge", "bold", 11); ay += 15;
  // teksten skal aldri gaa ned i bunnfeltet (400422: steg 8 til 10 sto oppaa logoen)
  const stegL = arbeid(b, j), grense = 595 - 8 - fh - 6;
  let fsA = 8.5;
  const hoydeA = (f: number) => stegL.reduce((h2, st) => h2 + brytLinje(t.reg, st, f, KOL - 14).length * f * 1.24 + 3, 0);
  while (fsA > 5.5 && ay + hoydeA(fsA) > grense) fsA -= 0.25;
  for (const [n, st] of stegL.entries()) {
    const l = brytLinje(t.reg, st, fsA, KOL - 14);
    T(t, kx, ay, `${n + 1}.`, "bold", fsA);
    for (const r of l) { T(t, kx + 12, ay, r, "reg", fsA); ay += fsA * 1.24; }
    ay += 3;
  }
  // CAPTOR viser PDF-en i fast skala: hele siden x3 (891 x 630 mm)
  const ut = await PDFDocument.create();
  const [ep] = await ut.embedPdf(await doc.save(), [0]);
  const sp = ut.addPage([842 * 3, 595 * 3]);
  sp.drawPage(ep, { x: 0, y: 0, width: 842 * 3, height: 595 * 3 });
  ut.setTitle(`${b.ordrenr} Produksjonsskisse ${objekt}`); ut.setAuthor("Informativ Skilt & Dekor AS");
  void grupper; void bbox;
  return await ut.save();
}
