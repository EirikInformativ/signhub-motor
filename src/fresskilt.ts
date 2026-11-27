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
import { lesDeler, lesFor, formSkilt, regmerker, planleggFres, type FresBestilling, type FresJobb, type Del, type Plassering, type PlateUtlegg } from "./fres.ts";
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

/** Velger vei for et plateskilt og lager jobben. Fres gaar gjennom fresemotoren som foer. */
export async function planleggSkilt(b: FresBestilling): Promise<FresJobb> {
  const plateKode = b.plate.kode, km = KNIV[plateKode];
  // bukk bare paa aluminium (Eirik 27.11.2026)
  if (b.skiltForm?.bukk && plateKode !== "851100") throw new Error("Bukking går bare på aluminium. Velg aluminium eller ta bort bukkingen.");
  // uten hull: paa Summa bores hullene for haand ved borremerkene, saa de skal ikke paavirke valget av vei
  const L = await lesFor(b, false);
  const d = L.deler.length === 1 ? L.deler[0] : null;
  const borr = d && b.skiltForm?.hull ? formSkilt(d, b.skiltForm, false).hull : [];
  const medForm = (j: FresJobb): FresJobb => ({ ...j, skiltForm: b.skiltForm, borr: j.vei === "fres" ? undefined : (borr.length ? borr : undefined) });
  const antall = Math.max(1, b.antall ?? 1);
  const [x0, y0, x1, y1] = d ? bbox(d.geo) : [0, 0, 0, 0];
  const w = x1 - x0, h = y1 - y0;
  const tol = SKILT_GEO.helPlateTolMm;
  const rekt = d && d.geo[0].length === 1 && arealMp(d.geo) >= 0.999 * w * h;
  const helPlate = !km?.magnet && rekt && ((Math.abs(w - b.plate.lengde) <= tol && Math.abs(h - b.plate.bredde) <= tol) || (Math.abs(w - b.plate.bredde) <= tol && Math.abs(h - b.plate.lengde) <= tol));
  if (d && helPlate) return medForm(lagJobb(b, L, d, "helplate", `Skiltet har platens format (${b.plate.lengde} x ${b.plate.bredde} mm): ingen fres og ingen kniv. Folien printes, legges på og renskjæres.`, antall));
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
  const { sentre, thru } = regmerker(d.geo);
  const helplate = vei === "helplate";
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
