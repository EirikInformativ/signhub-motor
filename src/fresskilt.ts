/**
 * Plateskilt i fresekalkulatoren (Eirik 27.11.2026): prosjektlederen legger inn en PDF der
 * artboardet er skiltet. Alt paa artboardet produseres: platen freses langs artboardet, og
 * innholdet printes. Her gjoeres fila om til en «logo» motoren allerede forstaar: et fylt
 * rektangel paa artboardet nederst, og innholdet klippet til artboardet oppaa. Klippet utvides
 * 2 mm i det utfallende, saa innhold designeren har trukket ut over kanten blir med der.
 */
import { PDFArray, PDFDocument, PDFName, PDFRef } from "pdf-lib";

export interface Artboard { x: number; y: number; b: number; h: number; breddeMm: number; hoydeMm: number }

/** artboardet: TrimBox, ellers ArtBox, ellers CropBox, ellers MediaBox (pdf-lib faller tilbake selv) */
export async function artboard(pdf: Uint8Array): Promise<Artboard> {
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
  const p = doc.getPage(0);
  const a = p.node.get(PDFName.of("TrimBox")) ? p.getTrimBox() : p.node.get(PDFName.of("ArtBox")) ? p.getArtBox() : p.getCropBox();
  const k = 25.4 / 72;
  return { x: a.x, y: a.y, b: a.width, h: a.height, breddeMm: a.width * k, hoydeMm: a.height * k };
}

export async function somPlateskilt(pdf: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
  const p = doc.getPage(0);
  const { x, y, b, h } = await artboard(pdf);
  const f = (n: number) => +n.toFixed(4);
  const re = `${f(x)} ${f(y)} ${f(b)} ${f(h)} re`;
  const ctx = doc.context;
  const foer = ctx.register(ctx.flateStream(`q 1 1 1 rg ${re} f Q\nq ${re} W n\n`));
  const etter = ctx.register(ctx.flateStream(`\nQ\n`));
  const c = p.node.get(PDFName.of("Contents"));
  const liste: PDFRef[] = [];
  if (c instanceof PDFRef) {
    const v = ctx.lookup(c);
    if (v instanceof PDFArray) for (let i = 0; i < v.size(); i++) liste.push(v.get(i) as PDFRef); else liste.push(c);
  } else if (c instanceof PDFArray) for (let i = 0; i < c.size(); i++) liste.push(c.get(i) as PDFRef);
  p.node.set(PDFName.of("Contents"), ctx.obj([foer, ...liste, etter]));
  // siden er artboardet, saa ingenting utenfor teller med i maalene
  p.setMediaBox(x, y, b, h);
  return await doc.save({ useObjectStreams: false });
}

/**
 * Ulåste proporsjoner (Eirik 27.11.2026): bredde og høyde settes hver for seg. Innholdet strekkes
 * loddrett med faktoren fy, og boksene (MediaBox, TrimBox, ArtBox, CropBox, BleedBox) følger med.
 * Bredden skaleres som før av motoren, saa bare forholdet endres her.
 */
export async function strekk(pdf: Uint8Array, fy: number): Promise<Uint8Array> {
  if (!(fy > 0) || Math.abs(fy - 1) < 1e-4) return pdf;
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
  const p = doc.getPage(0);
  const ctx = doc.context;
  const foer = ctx.register(ctx.flateStream(`q 1 0 0 ${+fy.toFixed(6)} 0 0 cm\n`));
  const etter = ctx.register(ctx.flateStream(`\nQ\n`));
  const c = p.node.get(PDFName.of("Contents"));
  const liste: PDFRef[] = [];
  if (c instanceof PDFRef) {
    const v = ctx.lookup(c);
    if (v instanceof PDFArray) for (let i = 0; i < v.size(); i++) liste.push(v.get(i) as PDFRef); else liste.push(c);
  } else if (c instanceof PDFArray) for (let i = 0; i < c.size(); i++) liste.push(c.get(i) as PDFRef);
  p.node.set(PDFName.of("Contents"), ctx.obj([foer, ...liste, etter]));
  const boks = (navn: string, set: (x: number, y: number, b: number, h: number) => void, get: () => { x: number; y: number; width: number; height: number }) => {
    if (navn !== "MediaBox" && !p.node.get(PDFName.of(navn))) return;
    const a = get(); set(a.x, a.y * fy, a.width, a.height * fy);
  };
  boks("MediaBox", (x, y, b, h) => p.setMediaBox(x, y, b, h), () => p.getMediaBox());
  boks("CropBox", (x, y, b, h) => p.setCropBox(x, y, b, h), () => p.getCropBox());
  boks("TrimBox", (x, y, b, h) => p.setTrimBox(x, y, b, h), () => p.getTrimBox());
  boks("ArtBox", (x, y, b, h) => p.setArtBox(x, y, b, h), () => p.getArtBox());
  boks("BleedBox", (x, y, b, h) => p.setBleedBox(x, y, b, h), () => p.getBleedBox());
  return await doc.save({ useObjectStreams: false });
}

/* ------------------------------------------------------------------ */
/* Tre veier for plateskilt (Eirik 27.11.2026)                           */
/* ------------------------------------------------------------------ */
import { lesDeler, lesFor, formSkilt, hullPlass, SKILT_HULL, regmerker, planleggFres, FRES_GEO, type FresBestilling, type FresJobb, type Del, type Plassering, type PlateUtlegg } from "./fres.ts";
import { arealMp, bbox, buffer, type Pt } from "./fresgeo.ts";
import type { MultiPoly } from "./pdfbaner.ts";

/** knivmaterialer paa Summa: hvit og sort PVC 3 og 5 mm, og magnet */
export const KNIV: Record<string, { tykkelse: number; magnet?: boolean }> = {
  "850200": { tykkelse: 3 }, "850600": { tykkelse: 3 },
  "850300": { tykkelse: 5 }, "850700": { tykkelse: 5 },
  "850100": { tykkelse: 0.85, magnet: true },
};
export const SKILT_GEO = {
  minRadiusMm: 5,        // PVC 3 mm: minste radius kniven tåler (Eirik 27.11.2026)
  rettKantMm: 5,         // PVC 5 mm: bare rette linjer, kanter kortere enn dette mellom knekk er en kurve
  helPlateTolMm: 2,      // skiltet har platens format innenfor dette
  kant: 5,               // fra platekanten paa Summa
  gap: 2,                // mellom printflatene paa platen
};

function skall(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const kryss = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Pt[] = [], hi: Pt[] = [];
  for (const q of p) { while (lo.length >= 2 && kryss(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (hi.length >= 2 && kryss(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}

/** Tåler formen kniv? Konvekse former uten hull; PVC 5 mm bare rette linjer; PVC 3 mm radius minst 5 mm. */
export function kniv(d: Del, tykkelse: number): { ok: boolean; grunn?: string } {
  if (d.geo.length !== 1 || d.geo[0].length !== 1) return { ok: false, grunn: "formen har hull eller flere deler" };
  const ring = d.geo[0][0].filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-6);
  if (ring.length > 3 && Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) < 1e-6) ring.pop();
  const sk = skall(ring);
  if (arealMp([[ring]]) < 0.998 * arealMp([[sk]])) return { ok: false, grunn: "formen har konkave linjer" };
  const n = ring.length;
  let minR = Infinity, kurve = false;
  for (let i = 0; i < n; i++) {
    const a = ring[(i - 1 + n) % n], b = ring[i], c = ring[(i + 1) % n];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const v1 = Math.atan2(b[1] - a[1], b[0] - a[0]), v2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    let th = Math.abs(v2 - v1); if (th > Math.PI) th = 2 * Math.PI - th;
    if (th < (1 * Math.PI) / 180) continue;                       // rett linje
    if (Math.min(l1, l2) >= SKILT_GEO.rettKantMm) continue;      // skarpt hjoerne mellom rette kanter
    kurve = true;
    minR = Math.min(minR, (l1 + l2) / 2 / th);
  }
  if (tykkelse >= 5 && kurve) return { ok: false, grunn: "PVC 5 mm tåler bare rette linjer på kniv (avrundinger knekker kniven)" };
  if (kurve && minR < SKILT_GEO.minRadiusMm * 0.9) return { ok: false, grunn: `radius ${minR.toFixed(1)} mm er under ${SKILT_GEO.minRadiusMm} mm` };
  return { ok: true };
}

export type Vei = "fres" | "summa" | "helplate";

/** Delt plateskilt og klipp (Eirik 27.11.2026). */
export const DEL_GEO = {
  fresMargMm: 25,     // fres og Summa trenger saa mye plate rundt skiltet (regmerker, platekant)
  restMinMm: 300,     // full bredde: hele plater + resten, men en rest under dette gir like store deler i stedet (ANSLAG, Eirik avgjoer)
};

/** Faar skiltet plass paa fres eller Summa (med regmerker og platekant)? */
const fresPasser = (w: number, h: number, Lp: number, Bp: number) => { const m = 2 * DEL_GEO.fresMargMm; return (w + m <= Lp && h + m <= Bp) || (h + m <= Lp && w + m <= Bp); };

/** Deler én akse: dim mm paa en plate med mål P. full: den andre aksen fyller platen, saa hele plater + rest. */
function delAkse(dim: number, P: number, full: boolean): number[] {
  const tol = SKILT_GEO.helPlateTolMm;
  if (dim <= P + tol) return [dim];
  const k = Math.floor((dim + tol) / P), rest = dim - k * P;
  if (Math.abs(rest) <= tol * k) return Array(k).fill(dim / k);
  if (full && rest >= DEL_GEO.restMinMm) return [...Array(k).fill(P), rest];
  const n = Math.ceil(dim / P);
  return Array(n).fill(dim / n);
}

/**
 * Hvordan et skilt som er større enn platen deles (Eirik 27.11.2026): 3000 x 1000 paa 2000 x 1000 blir 2000 + 1000
 * (hel plate og en plate klippet paa midten), 3000 x 300 blir 1500 + 1500 (skjoet midt paa). Regelen: fyller skiltet
 * platen i den ene retningen, brukes hele plater og resten; ellers like store deler. Begge retninger proeves, og den
 * med faerrest deler vinner. null = skiltet faar plass paa én plate.
 */
export function delPlan(W: number, H: number, Lp: number, Bp: number): { xs: number[]; ys: number[] } | null {
  const tol = SKILT_GEO.helPlateTolMm;
  if ((W <= Lp + tol && H <= Bp + tol) || (W <= Bp + tol && H <= Lp + tol)) return null;
  const kand: { xs: number[]; ys: number[]; n: number; lang: boolean }[] = [];
  for (const xLangs of [true, false]) {
    const [Px, Py] = xLangs ? [Lp, Bp] : [Bp, Lp];
    const ys0 = delAkse(H, Py, false);
    const yFull = ys0.every((v) => Math.abs(v - Py) <= tol);
    const xs = delAkse(W, Px, yFull);
    const xFull = xs.every((v) => Math.abs(v - Px) <= tol);
    const ys = xFull ? delAkse(H, Py, true) : ys0;
    kand.push({ xs, ys, n: xs.length * ys.length, lang: xLangs === W >= H });
  }
  kand.sort((a, b) => a.n - b.n || Number(b.lang) - Number(a.lang));
  return { xs: kand[0].xs, ys: kand[0].ys };
}

/** Lager PDF-en for én del: siden beskjæres til delen (mm fra nedre venstre hjoerne av skiltet). */
async function beskjaer(pdf: Uint8Array, r: [number, number, number, number], breddeMm: number): Promise<Uint8Array> {
  const a = await artboard(pdf);
  const k = a.b / breddeMm;   // pt per mm
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
  const p = doc.getPage(0);
  const x = a.x + r[0] * k, y = a.y + r[1] * k, bb = (r[2] - r[0]) * k, hh = (r[3] - r[1]) * k;
  p.setMediaBox(x, y, bb, hh); p.setCropBox(x, y, bb, hh); p.setTrimBox(x, y, bb, hh);
  for (const n of ["ArtBox", "BleedBox"]) p.node.delete(PDFName.of(n));
  return somPlateskilt(await doc.save({ useObjectStreams: false }));
}

const BOKST = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Delt plateskilt: hver del planlegges for seg (hel plate, klipp, Summa eller fres), og jobben settes sammen. */
async function planleggDelt(b: FresBestilling, L: Awaited<ReturnType<typeof lesDeler>>, W: number, H: number, plan: { xs: number[]; ys: number[] }): Promise<FresJobb> {
  if (b.skiltForm?.bukk) throw new Error(`Skiltet er større enn platen (${b.plate.lengde} x ${b.plate.bredde} mm) og må deles. Bukking går ikke på delte skilt: ta bort bukkingen.`);
  const xk = [0]; for (const v of plan.xs) xk.push(xk[xk.length - 1] + v);
  const yk = [0]; for (const v of plan.ys) yk.push(yk[yk.length - 1] + v);
  const e = 0.5;
  // hullene regnes paa hele skiltet; et hull som havner naermere en skjøt enn innrykket, flyttes inn paa delen
  const hullDel: Pt[] = [];
  if (b.skiltForm?.hull) {
    const inn = SKILT_HULL[b.skiltForm.hull.type].inn;
    for (const [x, y] of hullPlass(W, H, b.skiltForm.hull.antall, inn)) {
      let nx = x, ny = y;
      for (const k of xk.slice(1, -1)) if (Math.abs(nx - k) < inn) nx = nx < k || (nx === k && k > W / 2) ? k - inn : k + inn;
      for (const k of yk.slice(1, -1)) if (Math.abs(ny - k) < inn) ny = ny < k || (ny === k && k > H / 2) ? k - inn : k + inn;
      hullDel.push([nx, ny]);
    }
  }
  const deler: NonNullable<FresJobb["delt"]>["deler"] = [];
  let n = 0;
  // lesekretsen: oeverst til venstre foerst
  for (let iy = plan.ys.length - 1; iy >= 0; iy--) for (let ix = 0; ix < plan.xs.length; ix++) {
    const r: [number, number, number, number] = [xk[ix], yk[iy], xk[ix + 1], yk[iy + 1]];
    const navn = plan.xs.length * plan.ys.length > 26 ? String(n + 1) : BOKST[n];
    n++;
    const f = b.skiltForm;
    const yttre = (x: number, y: number) => (Math.abs(x) < e || Math.abs(x - W) < e) && (Math.abs(y) < e || Math.abs(y - H) < e);
    const form = f ? { ...f, bukk: undefined, hjorner: [yttre(r[2], r[1]), yttre(r[2], r[3]), yttre(r[0], r[3]), yttre(r[0], r[1])] as [boolean, boolean, boolean, boolean] } : undefined;
    if (form && f?.hull) form.hullPos = hullDel.filter(([x, y]) => x >= r[0] && x < r[2] && y >= r[1] && y < r[3]).map(([x, y]) => [x - r[0], y - r[1]] as Pt);
    const pw = r[2] - r[0], ph = r[3] - r[1];
    const sb: FresBestilling = { ...b, pdf: await beskjaer(b.pdf, r, b.breddeMm), breddeMm: pw, produkt: `${b.produkt ?? "Skilt"} del ${navn}`, skiltForm: form };
    const sj = await planleggSkilt(sb);
    deler.push({ navn, mm: [pw, ph], b: sb, j: sj });
  }
  if (b.skiltForm?.hull) for (const x of deler) { const n = x.b.skiltForm?.hullPos?.length ?? 0; if (n < 2) x.j.advarsler.push(`har ${n} hull og kan ikke festes alene. Velg flere hull (de fordeles langs topp og bunn på hele skiltet).`); }
  // samlet visning: delene og platene etter hverandre, med egne id-er
  const alleDeler: Del[] = [], plater: PlateUtlegg[] = [], adv: string[] = [];
  deler.forEach((x, i) => {
    const off = (i + 1) * 1000;
    for (const d of x.j.deler) alleDeler.push({ ...d, id: d.id + off, opphav: d.opphav != null ? d.opphav + off : undefined } as Del);
    for (const p of x.j.plater) plater.push({ ...p, plasseringer: p.plasseringer.map((q) => (q.del >= 0 ? { ...q, del: q.del + off } : q)) });
    for (const a of x.j.advarsler) adv.push(`Del ${x.navn}: ${a}`);
  });
  const mm = (v: number) => Math.round(v);
  const like = deler.every((x) => mm(x.mm[0]) === mm(deler[0].mm[0]) && mm(x.mm[1]) === mm(deler[0].mm[1]));
  const tekst = `Skiltet (${mm(W)} x ${mm(H)} mm) er større enn platen (${b.plate.lengde} x ${b.plate.bredde} mm) og lages i ${deler.length} deler som monteres kant i kant: ` +
    deler.map((x) => `${x.navn} ${mm(x.mm[0])} x ${mm(x.mm[1])} mm (${x.j.vei === "fres" ? "fres" : x.j.vei === "summa" ? "Summa" : x.j.klipp ? "klippes" : "hel plate"})`).join(", ") +
    `.${like ? "" : " Hele plater der skiltet fyller platen, resten klippes."} Printen lages per del med 2 mm utfallende, så skjøten treffer.`;
  const veier = [...new Set(deler.map((x) => x.j.vei))];
  return {
    modus: "gruppe", k: L.k, X0: L.X0, Y0: L.Y0, deler: alleDeler, gruppe: null, merkerLokalt: [], thru: null, plater, advarsler: adv,
    maal: { breddeMm: W, hoydeMm: H }, vei: veier.length === 1 ? veier[0] : "fres", veiTekst: tekst, skiltForm: b.skiltForm,
    delt: { tekst, kutt: plan, deler },
  } as FresJobb;
}

/** Hel plate kappet til skiltets mål (Eirik 27.11.2026): skiltet deler et mål med platen, eller er for stort til
 *  fres og Summa. Delene ligger kant i kant paa platen, og platen klippes for hånd. */
function lagKlipp(b: FresBestilling, L: Awaited<ReturnType<typeof lesDeler>>, d: Del, antall: number, tekst: string): FresJobb {
  const j = lagJobb(b, L, d, "helplate", tekst, 1);
  const tol = SKILT_GEO.helPlateTolMm, Lp = b.plate.lengde, Bp = b.plate.bredde;
  const [x0, y0, x1, y1] = bbox(d.geo), w = x1 - x0, h = y1 - y0;
  const v = [[w, h, false], [h, w, true]].map(([a, c, snu]) => ({ a: a as number, c: c as number, snu: snu as boolean, nx: Math.floor((Lp + tol) / (a as number)), ny: Math.floor((Bp + tol) / (c as number)) }))
    .filter((o) => o.nx >= 1 && o.ny >= 1).sort((p, q) => q.nx * q.ny - p.nx * p.ny)[0];
  if (!v) throw new Error(`Skiltet får ikke plass på platen (${Lp} x ${Bp} mm).`);
  const per = v.nx * v.ny, plater: PlateUtlegg[] = [];
  let igjen = antall, kopi = 0, kutt = 0, kuttM = 0;
  while (igjen > 0) {
    const m = Math.min(igjen, per), pl: Plassering[] = [];
    for (let i = 0; i < m; i++) {
      const ix = Math.floor(i / v.ny), iy = i % v.ny, ox = ix * v.a, oy = iy * v.c;
      const geo: MultiPoly = d.geo.map((pg) => pg.map((r) => r.map(([x, y]) => (v.snu ? [ox + (y - y0), oy + (x1 - x)] : [ox + (x - x0), oy + (y - y0)]) as Pt)));
      pl.push({ del: d.id, kopi: kopi++, vinkel: v.snu ? -90 : 0, dx: 0, dy: 0, geo });
    }
    const kol = Math.ceil(m / v.ny), rader = Math.min(m, v.ny);
    const ux = Math.min(Lp, kol * v.a), uy = Math.min(Bp, rader * v.c);
    // klipp paa tvers foerst (hele bredden), saa paa langs over den brukte lengden
    const tvers = ux < Lp - tol ? kol : kol - 1, langs = uy < Bp - tol ? rader : rader - 1;
    kutt += tvers + langs * kol; kuttM += (tvers * Bp + langs * ux) / 1000;
    const p: PlateUtlegg = { plasseringer: pl, merker: [], brukt: [ux, uy] };
    if (Bp - uy >= FRES_GEO.restBrukMm) p.kappL = { y: uy, x0: 0, x1: ux };
    plater.push(p);
    igjen -= m;
  }
  return { ...j, plater, klipp: { kutt, kuttM } };
}

/** Velger vei for et plateskilt og lager jobben. Fres gaar gjennom fresemotoren som foer. */
export async function planleggSkilt(b: FresBestilling): Promise<FresJobb> {
  return { ...(await planleggSkiltIndre(b)), plateskilt: true };
}

async function planleggSkiltIndre(b: FresBestilling): Promise<FresJobb> {
  const plateKode = b.plate.kode, km = KNIV[plateKode];
  // bukk bare paa aluminium (Eirik 27.11.2026)
  if (b.skiltForm?.bukk && plateKode !== "851100") throw new Error("Bukking går bare på aluminium. Velg aluminium eller ta bort bukkingen.");
  // uten hull: paa Summa bores hullene for haand ved borremerkene, saa de skal ikke paavirke valget av vei
  const L = await lesFor(b, false);
  const d = L.deler.length === 1 ? L.deler[0] : null;
  const antall = Math.max(1, b.antall ?? 1);
  const [x0, y0, x1, y1] = d ? bbox(d.geo) : [0, 0, 0, 0];
  const w = x1 - x0, h = y1 - y0;
  const tol = SKILT_GEO.helPlateTolMm, Lp = b.plate.lengde, Bp = b.plate.bredde;
  // rektangelet uten avrunding: artboardet er skiltet
  const raa = d ? await lesDeler(b.pdf, b.breddeMm) : null;
  const r0 = raa && raa.deler.length === 1 ? raa.deler[0] : null;
  const rekt = !!r0 && r0.geo.length === 1 && r0.geo[0].length === 1 && arealMp(r0.geo) >= 0.999 * w * h;
  // stoerre enn platen: delt skilt (Eirik 27.11.2026)
  if (d && rekt && !km?.magnet) { const plan = delPlan(w, h, Lp, Bp); if (plan) return planleggDelt(b, L, w, h, plan); }
  const helPlate = !km?.magnet && rekt && ((Math.abs(w - Lp) <= tol && Math.abs(h - Bp) <= tol) || (Math.abs(w - Bp) <= tol && Math.abs(h - Lp) <= tol));
  // for stort til fres og Summa, men faar plass: platen klippes (ingen avrunding, delen gaar ikke innom fresen)
  const klipp = !helPlate && !km?.magnet && rekt && !fresPasser(w, h, Lp, Bp);
  // hel plate og klipp: hjørnene rundes for hånd (Eirik 28.11.2026), SignHub-operasjonen Avrunding hjørner
  const haand = (helPlate || klipp) && b.skiltForm?.radius ? (b.skiltForm.hjorner ?? [true, true, true, true]).filter(Boolean).length : 0;
  const bf = b, Lr = L, dr = d;
  const borr = dr && bf.skiltForm?.hull ? formSkilt(dr, bf.skiltForm, false).hull : [];
  const medForm = (j: FresJobb): FresJobb => ({ ...j, skiltForm: bf.skiltForm, borr: j.vei === "fres" ? undefined : (borr.length ? borr : undefined), avrundHaand: haand || undefined });
  if (dr && helPlate) return medForm(lagJobb(bf, Lr, dr, "helplate", `Skiltet har platens format (${Lp} x ${Bp} mm): ingen fres og ingen kniv. Folien printes, legges på og renskjæres.`, antall));
  if (dr && klipp) return medForm(lagKlipp(bf, Lr, dr, antall, `Skiltet er for stort til ${km ? "Summa" : "fres"} med regmerker, men deler mål med platen (${Lp} x ${Bp} mm): platen ${km ? "kappes med kniv" : "klippes"} til ${Math.round(w)} x ${Math.round(h)} mm. Folien printes, legges på og renskjæres.`));
  if (km) {
    if (!d) {
      if (km.magnet) throw new Error("Magnetskilt må være én flate (artboardet) for å skjæres på kniv.");
    } else {
      const k = km.magnet ? { ok: true } : kniv(d, km.tykkelse);
      if (k.ok) return medForm(lagJobb(b, L, d, "summa", `Skjæres på Summa med kniv (${b.plate.navn}), ett og ett.${borr.length ? ` Hullene bores for hånd ved borremerkene.` : ""}`, antall));
      if (km.magnet) return medForm(lagJobb(b, L, d, "summa", `Magnet skjæres alltid på kniv.`, antall));
      const j = await planleggFres(b);
      return medForm({ ...j, vei: "fres", veiTekst: `Freses: ${k.grunn}.` });
    }
  }
  if (b.plate.kode === "850100") throw new Error("Magnet kan bare skjæres med kniv.");
  const j = await planleggFres(b);
  return medForm({ ...j, vei: "fres" });
}

function lagJobb(b: FresBestilling, L: Awaited<ReturnType<typeof lesDeler>>, d: Del, vei: Vei, tekst: string, antall: number): FresJobb {
  d.print = true;
  const rm = regmerker(d.geo, false), sentre = rm.sentre;
  const helplate = vei === "helplate";
  // hel plate: Summa skjærer folien langs utfallende (2 mm utenfor platen), så printet trenger ikke mer i høyden.
  // Regmerkene står i endene. 1000 mm høyt skilt = 1004 mm print, som går på 1050-rullen (Eirik 28.11.2026).
  const [, by0, , by1] = bbox(d.geo);
  const thru: [number, number, number, number] = helplate ? [rm.thru[0], by0 - FRES_GEO.bleed, rm.thru[2], by1 + FRES_GEO.bleed] : rm.thru;
  // fotavtrykket paa platen: printflaten med regmerker (Summa), eller hele platen (hel plate)
  const fw = thru[2] - thru[0], fh = thru[3] - thru[1];
  const plater: PlateUtlegg[] = [];
  if (helplate) {
    for (let i = 0; i < antall; i++) plater.push({ plasseringer: [{ del: d.id, kopi: i, vinkel: 0, dx: 0, dy: 0, geo: d.geo }], merker: [], brukt: [b.plate.lengde, b.plate.bredde] });
  } else {
    const { kant, gap } = SKILT_GEO;
    const Lp = b.plate.lengde, Bp = b.plate.bredde;
    const prov = (a: number, c: number) => { const nx = Math.floor((Lp - 2 * kant + gap) / (a + gap)), ny = Math.floor((Bp - 2 * kant + gap) / (c + gap)); return { nx, ny, per: nx * ny }; };
    const v0 = prov(fw, fh), v1 = prov(fh, fw);
    const snu = v1.per > v0.per;
    const v = snu ? v1 : v0;
    if (v.per < 1) throw new Error(`Skiltet får ikke plass på platen (${b.plate.lengde} x ${b.plate.bredde} mm) med regmerker.`);
    const [a, c] = snu ? [fh, fw] : [fw, fh];
    let igjen = antall, kopi = 0;
    while (igjen > 0) {
      const n = Math.min(igjen, v.per), pl: Plassering[] = [];
      for (let i = 0; i < n; i++) {
        const ix = Math.floor(i / v.ny), iy = i % v.ny;
        const ox = kant + ix * (a + gap), oy = kant + iy * (c + gap);
        const geo: MultiPoly = d.geo.map((pg) => pg.map((r) => r.map(([x, y]) => (snu ? [ox + (y - thru[1]), oy + (thru[2] - x)] : [ox + (x - thru[0]), oy + (y - thru[1])]) as Pt)));
        pl.push({ del: d.id, kopi: kopi++, vinkel: snu ? -90 : 0, dx: 0, dy: 0, geo });
      }
      const kol = Math.ceil(n / v.ny), rader = Math.min(n, v.ny);
      plater.push({ plasseringer: pl, merker: [], brukt: [Math.min(Lp, kant + kol * (a + gap)), Math.min(Bp, kant + rader * (c + gap) + kant)] });
      igjen -= n;
    }
  }
  return {
    modus: "gruppe", k: L.k, X0: L.X0, Y0: L.Y0, deler: L.deler, gruppe: d.geo, merkerLokalt: sentre, thru,
    plater, advarsler: Math.min(fw, fh) > 1300 ? [`Printet er ${Math.round(Math.min(fw, fh))} mm på den korteste siden, bredere enn 1300 mm: det må skjøtes i to baner.`] : [], maal: { breddeMm: L.deler.length ? x1(d) : 0, hoydeMm: L.hoyde }, vei, veiTekst: tekst,
  } as FresJobb;
}
const x1 = (d: Del) => { const [a, , c] = bbox(d.geo); return c - a; };
void buffer;
