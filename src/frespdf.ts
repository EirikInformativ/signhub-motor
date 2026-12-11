/**
 * Filene fra fresemotoren: printfila (Colorado + Summa) og fresefilene
 * (MultiCam). Reglene staar i skillen fresefil-print.
 *
 * Printfila bygges av originalens eget innhold, slik at gradienter, blanding
 * og farger staar som designeren lagde dem. Form XObjects legges inn i
 * strommen (ingen skjulte BBox-klipp), og det utfallende lages som en kopi av
 * innholdet under originalen der hver fylt bane og hver klippebane er utvidet
 * 2 mm. Hver flate faar da sin egen farge ut over kanten, ogsaa gradientene.
 */
import * as clipperModul from "clipper-lib";
import { ringKurveOps } from "./kurvetilpass";
const KURVE_TOL_MM = 0.1;
import {
  PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFString, decodePDFRawStream,
} from "pdf-lib";
import { separasjon } from "./skjaereform.ts";
import { STD_GEO } from "./produksjonsfil.ts";
import { byggKorrektur, byggProduksjonsskisse, feltTekst } from "./fresskisse.ts";
import { FRES_GEO, lesDeler, plateSignatur, type FresBestilling, type FresJobb } from "./fres.ts";
import { arealMp, bbox, buffer, diff, flytt, rekt, roter, sirkel, snitt, union, type Pt } from "./fresgeo.ts";
import type { MultiPoly } from "./pdfbaner.ts";
const ClipperLib: any = (clipperModul as any).default ?? clipperModul;

const PT = 72 / 25.4;
const f = (n: number) => (Math.abs(n) < 5e-5 ? "0" : n.toFixed(4).replace(/\.?0+$/, ""));

function tekst(obj: any): string {
  try {
    if (obj instanceof PDFRawStream) return new TextDecoder("latin1").decode(decodePDFRawStream(obj).decode());
    if (obj?.getContents) return new TextDecoder("latin1").decode(obj.getContents());
  } catch { /* */ }
  return "";
}
const latin1 = (s: string) => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* ------------------------------------------------------------------ */
/* Form XObjects inn i strommen                                         */
/* ------------------------------------------------------------------ */

const KAT = ["ExtGState", "ColorSpace", "Pattern", "Shading", "Font", "XObject", "Properties"];

function flatut(doc: PDFDocument, innhold: string, res: PDFDict | undefined, pre: string,
                ut: Map<string, PDFDict>, dybde: number): string {
  if (!res) return innhold;
  let s = innhold;
  for (const kat of KAT) {
    const d = res.lookup(PDFName.of(kat));
    if (!(d instanceof PDFDict)) continue;
    for (const key of d.keys()) {
      const navn = key.asString().slice(1);
      const raa = d.get(key)!;
      const verdi: any = d.lookup(key);
      const re = new RegExp(`/${esc(navn)}(?=[\\s/\\[\\]<>()]|$)`, "g");
      if (kat === "XObject" && String(verdi?.dict?.lookup(PDFName.of("Subtype"))) === "/Form" && dybde < 8) {
        const fd: PDFDict = verdi.dict;
        const m = fd.lookup(PDFName.of("Matrix"));
        const mat = m instanceof PDFArray ? m.asArray().map((x: any) => (x as PDFNumber).asNumber()) : [1, 0, 0, 1, 0, 0];
        const r2 = fd.lookup(PDFName.of("Resources"));
        let inn = flatut(doc, tekst(verdi), r2 instanceof PDFDict ? r2 : res, `${pre}f${dybde}${navn}_`, ut, dybde + 1);
        inn = inn.replace(/\/[^\s/\[\]<>()]+\s+gs\b/g, " ");   // ytre gs gjelder
        s = s.replace(new RegExp(`/${esc(navn)}\\s+Do\\b`, "g"), ` q ${mat.map(f).join(" ")} cm\n${inn}\n Q `);
        continue;
      }
      const nytt = `${pre}${navn}`;
      if (!ut.has(kat)) ut.set(kat, doc.context.obj({}));
      ut.get(kat)!.set(PDFName.of(nytt), raa);
      if (nytt !== navn) s = s.replace(re, `/${nytt}`);
    }
  }
  return s;
}

/* ------------------------------------------------------------------ */
/* Utfallende: innholdet med hver flate utvidet                         */
/* ------------------------------------------------------------------ */

const TOK = /\s*(%[^\r\n]*|\/[^\s/\[\]<>(){}%]*|\((?:\\.|[^\\()]|\((?:\\.|[^\\()]|\((?:\\.|[^\\()])*\))*\))*\)|<<|>>|<[0-9A-Fa-f\s]*>|\[|\]|\{|\}|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z'"*][A-Za-z0-9'"*]*)/y;
const S = 1000;

function flatKurve(a: Pt, b: Pt, c: Pt, d: Pt, ut: Pt[]) {
  for (let i = 1; i <= 12; i++) {
    const t = i / 12, u = 1 - t;
    ut.push([u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
             u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]]);
  }
}

function utvid(ringer: Pt[][], evenodd: boolean, d: number): string {
  const c = new ClipperLib.Clipper();
  const paths = ringer.filter((r) => r.length > 2).map((r) => r.map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) })));
  if (!paths.length) return "";
  c.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
  const fl: any[] = [];
  const ft = evenodd ? ClipperLib.PolyFillType.pftEvenOdd : ClipperLib.PolyFillType.pftNonZero;
  c.Execute(ClipperLib.ClipType.ctUnion, fl, ft, ft);
  const co = new ClipperLib.ClipperOffset(2, 0.02 * S);
  co.AddPaths(fl, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const res: any[] = [];
  co.Execute(res, d * S);
  return res.map((p: any[]) => p.map((q, i) => `${f(q.X / S)} ${f(q.Y / S)} ${i ? "l" : "m"}`).join("\n") + "\nh").join("\n");
}

/** dMm: utfallende i mm; kPt: mm per enhet i innholdets ytre koordinater. Gir null hvis innholdet ikke lar seg lese. */
export function utfallende(innhold: string, dMm: number, kPt: number): string | null {
  const ut: string[] = [];
  let ops: string[] = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stakk: number[][] = [];
  let bane: Pt[][] = [], cur: Pt | null = null, start: Pt | null = null, baneTekst = "", klipp: "" | "W" | "W*" = "";
  let iTekst = false;
  TOK.lastIndex = 0;
  while (TOK.lastIndex < innhold.length) {
    const pos = TOK.lastIndex;
    const m = TOK.exec(innhold);
    if (!m) { if (/^\s*$/.test(innhold.slice(pos))) break; (globalThis as any).__utfFeil = innhold.slice(pos, pos + 40); return null; }
    const t = m[1];
    if (t[0] === "%") continue;
    if (/^[A-Za-z'"*]/.test(t) && t !== "true" && t !== "false" && t !== "null") {
      const n = ops.map(Number);
      const linje = ops.join(" ") + (ops.length ? " " : "") + t;
      ops = [];
      if (t === "BI") return null;
      if (iTekst) { ut.push(linje); if (t === "ET") iTekst = false; continue; }
      switch (t) {
        case "BT": iTekst = true; ut.push(linje); break;
        case "q": stakk.push([...ctm]); ut.push(linje); break;
        case "Q": ctm = stakk.pop() ?? [1, 0, 0, 1, 0, 0]; ut.push(linje); break;
        case "cm": {
          const [a, b, c, d, e, g] = n, [A, Bb, C, D, E, F] = ctm;
          ctm = [a * A + b * C, a * Bb + b * D, c * A + d * C, c * Bb + d * D, e * A + g * C + E, e * Bb + g * D + F];
          ut.push(linje); break;
        }
        case "m": cur = start = [n[0], n[1]]; bane.push([cur]); baneTekst += linje + "\n"; break;
        case "l": cur = [n[0], n[1]]; bane[bane.length - 1]?.push(cur); baneTekst += linje + "\n"; break;
        case "c": case "v": case "y": {
          if (!cur) return null;
          const p = t === "c" ? [[n[0], n[1]], [n[2], n[3]], [n[4], n[5]]] : t === "v" ? [cur, [n[0], n[1]], [n[2], n[3]]] : [[n[0], n[1]], [n[2], n[3]], [n[2], n[3]]];
          flatKurve(cur, p[0] as Pt, p[1] as Pt, p[2] as Pt, bane[bane.length - 1]);
          cur = p[2] as Pt; baneTekst += linje + "\n"; break;
        }
        case "re": {
          const [x, y, w, h] = n; bane.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]); cur = start = [x, y];
          baneTekst += linje + "\n"; break;
        }
        case "h": if (start) cur = start; baneTekst += linje + "\n"; break;
        case "W": case "W*": klipp = t; break;
        case "n": case "f": case "F": case "f*": case "B": case "B*": case "b": case "b*": case "S": case "s": {
          const skala = Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2])) || 1;
          const d = dMm / (kPt * skala);
          const fyll = t !== "n" && t !== "S" && t !== "s";
          if (klipp) ut.push(utvid(bane, klipp === "W*", d) + "\nW n");
          if (fyll) ut.push(utvid(bane, t.endsWith("*"), d) + "\nf");
          else if (t === "S" || t === "s") ut.push(baneTekst + t);
          bane = []; baneTekst = ""; klipp = ""; cur = start = null;
          break;
        }
        default: ut.push(linje);
      }
      continue;
    }
    ops.push(t);
  }
  return ut.join("\n");
}

/* ------------------------------------------------------------------ */
/* Felles                                                               */
/* ------------------------------------------------------------------ */

function ocg(doc: PDFDocument, navn: string): PDFRef {
  return doc.context.register(doc.context.obj({ Type: "OCG", Name: PDFString.of(navn) }));
}
function ringOps(mp: MultiPoly, kunYtre?: boolean, kunHull?: boolean, kurver = false): string {
  let s = "";
  for (const p of mp) p.forEach((r, i) => {
    if ((kunYtre && i > 0) || (kunHull && i === 0)) return;
    // fresebaner: rette strekk som linjer og buer som bezierkurver, faerrest mulig punkter (Eirik 02.12.2026)
    if (kurver) { s += ringKurveOps(r as [number, number][], f, KURVE_TOL_MM); return; }
    s += r.map(([x, y], j) => `${f(x)} ${f(y)} ${j ? "l" : "m"}`).join("\n") + "\nh\n";
  });
  return s;
}
function sirkelOps(x: number, y: number, r: number): string {
  const k = 0.5523 * r;
  return `${f(x + r)} ${f(y)} m ${f(x + r)} ${f(y + k)} ${f(x + k)} ${f(y + r)} ${f(x)} ${f(y + r)} c ` +
    `${f(x - k)} ${f(y + r)} ${f(x - r)} ${f(y + k)} ${f(x - r)} ${f(y)} c ` +
    `${f(x - r)} ${f(y - k)} ${f(x - k)} ${f(y - r)} ${f(x)} ${f(y - r)} c ` +
    `${f(x + k)} ${f(y - r)} ${f(x + r)} ${f(y - k)} ${f(x + r)} ${f(y)} c h\n`;
}
function settOCProperties(doc: PDFDocument, oc: PDFRef[]) {
  doc.catalog.set(PDFName.of("OCProperties"), doc.context.obj({
    OCGs: oc, D: doc.context.obj({ Order: oc, ON: oc, OFF: [], BaseState: PDFName.of("ON") }),
  }));
}
/** Dreier sideinnholdet en hel kvart omgang mot klokka (90, 180, 270) rundt siden, og gir ny sidestoerrelse. */
export function dreiSide(s: string, W: number, H: number, grader: number): { s: string; W: number; H: number } {
  const v = ((Math.round(grader / 90) * 90) % 360 + 360) % 360;
  if (v === 0) return { s, W, H };
  const m = v === 90 ? `0 1 -1 0 ${f(H)} 0` : v === 180 ? `-1 0 0 -1 ${f(W)} ${f(H)}` : `0 -1 1 0 0 ${f(W)}`;
  return { s: `q ${m} cm\n${s}Q\n`, W: v === 180 ? W : H, H: v === 180 ? H : W };
}

export function filnavnDel(s: string) {
  return s.replace(/[æÆ]/g, (c) => (c === "æ" ? "ae" : "Ae")).replace(/[øØ]/g, (c) => (c === "ø" ? "o" : "O"))
    .replace(/[åÅ]/g, (c) => (c === "å" ? "a" : "A")).replace(/[\\/:*?"<>|]/g, "-").trim();
}

/* ------------------------------------------------------------------ */
/* Printfila                                                            */
/* ------------------------------------------------------------------ */

export interface FresFil { navn: string; data: Uint8Array; beskrivelse: string; }

export async function byggPrintfil(b: FresBestilling, j: FresJobb, plateNr: number, thruGeo?: MultiPoly, staaende = true): Promise<Uint8Array> {
  const p = j.plater[plateNr];
  const plateprint = j.modus === "plateprint";
  const [tx0, ty0, tx1, ty1] = plateprint ? p.thru! : j.thru!;
  const h = 0.125;
  const W = (tx1 - tx0) * PT + 2 * h, H = (ty1 - ty0) * PT + 2 * h;
  const doc = await PDFDocument.load(b.pdf, { ignoreEncryption: true, updateMetadata: false });
  while (doc.getPageCount() > 1) doc.removePage(1);
  const page: any = doc.getPage(0).node;
  let raa = "";
  const c = page.Contents();
  if (c instanceof PDFArray) for (const r of c.asArray()) raa += tekst(doc.context.lookup(r)) + "\n";
  else if (c) raa += tekst(c);
  const nyeRes = new Map<string, PDFDict>();
  let innhold = flatut(doc, raa, page.Resources(), "", nyeRes, 0);
  // valgfritt innhold og tegneflatens klipp ut
  innhold = innhold.replace(/\/OC\s*\/[^\s/\[\]<>()]+\s*BDC/g, "/P BMC");
  const mb = page.lookup(PDFName.of("MediaBox"));
  if (mb instanceof PDFArray) {
    const v = mb.asArray().map((x: any) => x.asNumber());
    const re = new RegExp(`${v[0]}\\s+${v[1]}\\s+${v[2] - v[0]}\\.?0*\\s+${v[3] - v[1]}\\.?0*\\s+re\\s+W\\*?\\s+n`);
    innhold = innhold.replace(re, "");
  }
  const kPt = j.k;
  // omriss (bare strek) er fresebanen, ikke trykk: streken tas ut av printet, og fargene som slutter en halv
  // strek innenfor fresebanen trekkes ut tilsvarende lenger, så utfallende blir 2 mm fra fresebanen
  const halv = (j as any).halvStrekMm ?? 0;
  if (halv > 0) innhold = innhold.replace(/(^|[\s\]\)>])(S|s)(?=[\s\[\(\/<]|$)/g, "$1n");
  // offset (Eirik 04.12.2026): paa hvit plate trengs ikke utfallende, paa sort plate er utfallende true black
  // (75/67/68/90), ikke forlengede farger (gradienter gir ingen god kant). Andre plater som foer. Gjelder fres;
  // Summa og hel plate (folien renskjaeres langs platekanten) har utfallende som foer.
  const fres = j.vei !== "summa" && j.vei !== "helplate";
  const pf = (b.plateFarge ?? "#FFFFFF").toLowerCase();
  const rgbv = /^#[0-9a-f]{6}$/.test(pf) ? [1, 3, 5].map((i) => parseInt(pf.slice(i, i + 2), 16)) : null;
  const hvitPlate = fres && !!rgbv && Math.min(...rgbv) >= 235;
  const sortPlate = fres && !!rgbv && Math.max(...rgbv) <= 60;
  const ut = hvitPlate || sortPlate ? null : utfallende(innhold, FRES_GEO.bleed + halv, kPt);
  const SORT = "0.75 0.67 0.68 0.9 k";

  const cm = `${f(kPt * PT)} 0 0 ${f(kPt * PT)} ${f((-j.X0 * kPt - tx0) * PT + h)} ${f((-j.Y0 * kPt - ty0) * PT + h)} cm`;
  const mmCm = `${f(PT)} 0 0 ${f(PT)} ${f(-tx0 * PT + h)} ${f(-ty0 * PT + h)} cm`;
  const lw = (pt: number) => f(pt / PT);
  const [ocReg, ocKiss, ocThru, ocPrint] = ["Regmarks", "Kiss-cut", "Thru-cut", "Print"].map((n) => ocg(doc, n));
  let s = `/OC /Lprint BDC\n`;
  if (plateprint) {
    // hvert element tegnes for seg der det ligger paa platen, klippet til elementet + utfallende
    const logoCm = `${f(kPt)} 0 0 ${f(kPt)} ${f(-j.X0 * kPt)} ${f(-j.Y0 * kPt)} cm`;
    for (const q of p.plasseringer.filter((q2) => q2.del >= 0 && j.deler.find((d) => d.id === q2.del)?.print)) {
      const a = (q.vinkel * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
      const klipp = ringOps(buffer(q.geo, FRES_GEO.bleed + 0.2));
      s += `q ${mmCm}\n${klipp}W n\n`;
      if (sortPlate) s += `${SORT}\n${ringOps(diff(buffer(q.geo, FRES_GEO.bleed), q.geo))}f*\n`;
      s += `${f(c)} ${f(sn)} ${f(-sn)} ${f(c)} ${f(q.dx)} ${f(q.dy)} cm\n${logoCm}\n`;
      if (ut) s += `q\n${ut}\nQ\n`;
      s += `q\n${innhold}\nQ\nQ\n`;
    }
  } else {
    if (sortPlate && j.gruppe) s += `q ${mmCm}\n${SORT}\n${ringOps(diff(buffer(j.gruppe, FRES_GEO.bleed), j.gruppe))}f*\nQ\n`;
    if (ut) s += `q ${cm}\n${ut}\nQ\n`;
    s += `q ${cm}\n${innhold}\nQ\n`;
  }
  // borremerker (Eirik 27.11.2026): trådkors der hullene bores for hånd
  if (j.borr?.length) { s += `q ${mmCm}\n0 0 0 1 K ${lw(0.25)} w\n`; for (const [x, y] of j.borr) s += `${f(x - 3)} ${f(y)} m ${f(x + 3)} ${f(y)} l ${f(x)} ${f(y - 3)} m ${f(x)} ${f(y + 3)} l S\n`; s += `Q\n`; }
  if (p.felt?.length) s += `q ${mmCm}\n0 0 1 0 k\n${ringOps(p.felt)}f*\nQ\n`;
  if (p.tekst) s += `q ${mmCm}\n0 0 0 1 k\n${p.tekst}f\nQ\n`;
  s += `EMC\n/OC /Lreg BDC\nq ${mmCm}\n0 0 0 1 k\n${(plateprint ? p.merker : j.merkerLokalt).map(([x, y]) => sirkelOps(x, y, FRES_GEO.regR)).join("")}f\nQ\nEMC\n`;
  if (p.kiss?.length) {
    s += `/OC /Lkiss BDC\nq ${mmCm}\n/CSc CS 1 SCN ${lw(0.25)} w 1 j 1 J\n`;
    for (const l of p.kiss) s += l.map(([x, y], i) => `${f(x)} ${f(y)} ${i ? "l" : "m"}`).join("\n") + "\nS\n";
    s += `Q\nEMC\n`;
  }
  // plateskilt paa Summa: thru-cut langs skiltets form (kniven gaar gjennom folie og plate)
  s += `/OC /Lthru BDC\nq ${mmCm}\n/CSt CS 1 SCN ${lw(0.25)} w 0 j\n${thruGeo ? ringOps(thruGeo) + "S" : `${f(tx0)} ${f(ty0)} ${f(tx1 - tx0)} ${f(ty1 - ty0)} re S`}\nQ\nEMC\n`;

  // staaende (Eirik 04.12.2026): fresen tenker vertikalt, printet vises slik det ligger paa den staaende platen
  let PW = W, PH = H;
  if (staaende) {
    const g = plateprint ? undefined : p.plasseringer.find((q) => q.del < 0);
    const r = dreiSide(s, W, H, 90 + (g?.vinkel ?? 0));
    s = r.s; PW = r.W; PH = r.H;
  }
  const res = doc.context.obj({});
  for (const [kat, d] of nyeRes) res.set(PDFName.of(kat), d);
  let cs = res.lookup(PDFName.of("ColorSpace")) as PDFDict | undefined;
  if (!(cs instanceof PDFDict)) { cs = doc.context.obj({}); res.set(PDFName.of("ColorSpace"), cs); }
  cs.set(PDFName.of("CSt"), separasjon(doc, "Through", [1, 0, 0, 0]));
  cs.set(PDFName.of("CSc"), separasjon(doc, "CutContour", [0, 1, 0, 0]));
  let pr = res.lookup(PDFName.of("Properties")) as PDFDict | undefined;
  if (!(pr instanceof PDFDict)) { pr = doc.context.obj({}); res.set(PDFName.of("Properties"), pr); }
  pr.set(PDFName.of("Lprint"), ocPrint); pr.set(PDFName.of("Lreg"), ocReg);
  pr.set(PDFName.of("Lkiss"), ocKiss); pr.set(PDFName.of("Lthru"), ocThru);
  page.set(PDFName.of("Resources"), res);
  const str = doc.context.flateStream(latin1(s));
  page.set(PDFName.of("Contents"), doc.context.register(str));
  for (const k of ["MediaBox", "CropBox", "TrimBox", "ArtBox", "BleedBox"]) page.set(PDFName.of(k), doc.context.obj([0, 0, PW, PH]));
  for (const k of ["PieceInfo", "Metadata", "Thumb", "Annots"]) page.delete(PDFName.of(k));
  for (const k of ["PieceInfo", "Metadata", "OCProperties"]) doc.catalog.delete(PDFName.of(k));
  settOCProperties(doc, [ocReg, ocKiss, ocThru, ocPrint]);
  const navn = `${b.ordrenr} ${b.produkt ?? "Logo"}`;
  doc.setTitle(`${navn} | ${p.felt?.length ? "Print+kiss+thru" : "Print+thru"} | ${b.foliekode ?? "3165-215"}`);
  doc.setProducer("SignHub fresemotor");
  // ubrukte objekter (Illustrators private data) ut
  return ryddOgLagre(doc);
}

/**
 * Folie med regmerker (Eirik 10.12.2026): printgruppen skjæres i innfarget folie i stedet for aa printes. Én
 * skjærefil per foliekode, alle med feltet (thru-rektangelet) i Through. Bunnfolien dekker hele feltet, med
 * regmerkene skåret negativt ut (fresen leser bare 6 mm sorte merker: paa sort plate synes platen, paa hvit
 * plate legges sorte merker i hullene), og med fargene som skal vaere platens farge skåret ut. Fargene oppå
 * skjæres som sine former og legges paa bunnfolien med regmerkehullene over hverandre. Farge som gaar ut over
 * fresebanen er utfallende; grensene inne i elementene er eksakte. Folien legges paa foer fresing.
 */
/** fjerner ringer under 1 mm² (nullbrede rester fra clipping); polygon uten ytterring faller bort */
function rensRinger(mp: Pt[][][]): Pt[][][] {
  const a = (r: Pt[]) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  return mp.filter((pg) => pg.length && a(pg[0]) >= 1).map((pg) => [pg[0], ...pg.slice(1).filter((r) => a(r) >= 1)]);
}

/** hull i et element i én farge som er mindre enn dette, dekkes av folien (de freses ut uansett) */
export const SMAA_HULL_MM2 = 100;

/** folie rundt regmerkehullet, så fresen ser et sort merke i folien */
export const REG_LAPP_MM = 7;

/** folie smalere enn dette mellom to flater i platens farge skjæres ikke (Eirik 11.12.2026) */
export const TYNN_FOLIE_MM = 1;

export async function byggFolieReg(b: FresBestilling, j: FresJobb, plateNr: number, samlet = false): Promise<{ kode: string; data: Uint8Array; m2: number }[]> {
  const fr = j.folieReg!, p = j.plater[plateNr];
  // én logo: printgruppens lokale ramme. Flere stk (plateprint, 11.12.2026): platens ramme, med fargene flyttet
  // dit hvert element ligger, og regmerkene og feltet til platen
  const plateprint = j.modus === "plateprint";
  const [tx0, ty0, tx1, ty1] = plateprint ? p.thru! : j.thru!;
  const merker = plateprint ? p.merker : j.merkerLokalt;
  const L = await lesDeler(b.pdf, b.breddeMm);
  const nokkel = (l: { hex: string; hvit: boolean }) => (l.hvit ? "#FFFFFF" : String(l.hex).toUpperCase());
  let E: MultiPoly, iE: { hex: string; flate: MultiPoly }[];
  // elementene med flere farger: bunnfolien dekker dem hele. Elementer i én farge som er tatt inn i oppsettet
  // (Byggoppdrag: de grå bokstavene i 010) dekkes bare av sin egen folie, aldri av bunnfolien under
  const erFler = (id: number) => { const d = j.deler.find((x) => x.id === id); return !fr.fler || fr.fler.includes(id) || (d?.opphav != null && fr.fler.includes(d.opphav)); };
  let Efler: MultiPoly;
  const enFarge: { kode: string; geo: MultiPoly }[] = [];
  if (!plateprint) {
    E = j.gruppe!;
    Efler = union(...j.deler.filter((d) => d.print && erFler(d.id)).map((d) => d.geo));
    for (const d of j.deler.filter((x) => x.print && !erFler(x.id))) enFarge.push({ kode: fr.kart[d.farge.toUpperCase()], geo: d.geo });
    iE = L.lag.map((l: any) => ({ hex: nokkel(l), flate: snitt(l.flate, E) })).filter((l: any) => l.flate.length);
  } else {
    const pq = p.plasseringer.filter((q) => q.del >= 0 && j.deler.find((d) => d.id === q.del)?.print);
    E = union(...pq.map((q) => q.geo));
    Efler = union(...pq.filter((q) => erFler(q.del)).map((q) => q.geo));
    for (const q of pq.filter((x) => !erFler(x.del))) { const d = j.deler.find((x) => x.id === q.del)!; enFarge.push({ kode: fr.kart[d.farge.toUpperCase()], geo: q.geo }); }
    const paa = (mp: MultiPoly, q: (typeof pq)[number]) => flytt(roter(mp, q.vinkel), q.dx, q.dy);
    iE = L.lag.map((l: any) => ({ hex: nokkel(l), flate: union(...pq.map((q) => {
      const d = j.deler.find((x) => x.id === q.del)!; const del = snitt(l.flate, d.geo);
      return del.length ? paa(del, q) : [];
    })) })).filter((l: any) => l.flate.length);
  }
  // utfallende bare ut over fresebanen. Fresebanen er forenklet og lukket, saa den ligger ikke eksakt paa
  // fargegrensene: det som stikker ut mellom dem er tynne flak, og de tas bort med en aapning paa 0,3 mm
  const aapne = (X: any) => { try { return X.length ? buffer(buffer(X, -0.3), 0.3) : X; } catch { return X; } };
  const ut = (X: any) => (X.length ? union(X, aapne(diff(buffer(X, FRES_GEO.bleed), E))) : X);
  // platens farge lukkes 0,5 mm (Eirik 11.12.2026, 400428: «hva er alle disse jævla tynne elementene»): folie
  // smalere enn 1 mm mellom to flater i platens farge er tegnefeil (oransje glipper rundt skaftet), og ingen
  // kniv kan luke den. Bare innenfor fresebanen; grensen er absolutt, aldri relativ til størrelsen.
  const N0 = union(...iE.filter((l: any) => fr.kart[l.hex] === "negativt").map((l: any) => l.flate));
  // det som ligger innenfor fresebanen uten farge er platens farge (innmaten i a-en i «Målarmeister», 11.12.2026:
  // fresen lukker hull smalere enn 8 mm, så elementet har ikke hullet, men fargen har det). Biter tynnere enn
  // 1 mm er bare avstanden mellom fresebanen og fargens kant og teller ikke
  let tom: MultiPoly = [];
  // Bare det som ligger helt inne i elementet teller: det som når fresebanen (en ring langs kanten, kilene i
  // hjørnene av et utfrest hull) er avstanden mellom fresebanen og fargen, og folien går over det.
  try {
    const t = diff(E, union(...iE.map((l) => l.flate)));
    const utenfor = diff(buffer(E, 1), E);
    tom = t.filter((pg) => arealMp([pg]) > 1 && arealMp(snitt(buffer([pg], 0.3), utenfor)) < 0.01);
  } catch { /* som tegnet */ }
  let N = tom.length ? union(N0, snitt(tom, E)) : N0;
  try { if (N.length) N = union(N, snitt(buffer(buffer(N, TYNN_FOLIE_MM / 2), -TYNN_FOLIE_MM / 2), E)); } catch { /* som tegnet */ }
  // hull i elementet freses ut, saa folien der er kapp. Ligger hullet i platens farge (hullet i penselskaftet),
  // skjæres det ut sammen med den, ellers ble det en ring og en skive som bare er ekstra luking
  try {
    const hullE = E.flatMap((pg) => pg.slice(1).map((r) => [r] as Pt[][]));
    const inn = hullE.filter((H) => { const band = diff(buffer([H], 2), [H]); const a = arealMp(band); return a > 0 && arealMp(snitt(band, N)) > 0.5 * a; });
    if (inn.length) N = union(N, ...inn);
  } catch { /* som tegnet */ }
  const felt = rekt(tx0, ty0, tx1, ty1);
  const hull = union(...merker.map(([x, y]) => sirkel(x, y, FRES_GEO.regR)));
  // bunnfolien dekker bare elementene (med utfallende) og en lapp rundt hvert regmerke, ikke hele feltet
  // (Eirik 11.12.2026: «feltet trenger jo ikke dekke mer enn det dette gjør»). Lappen trengs: uten folie rundt
  // hullet ser fresen bare platen, og da finnes ikke merket.
  // hullene i elementet freses ut og er kapp: folien går over dem, så de ikke må lukes
  const hel = (mp: MultiPoly) => union(...mp.map((pg) => [pg[0]] as Pt[][]));
  const Ehel = hel(Efler);
  // elementer i én farge: folien i sin egen kode over hele elementet, hullene (punsene) fylt, de freses ut
  // Hullene i bokstavene (innmaten) skjæres ut, så folien ser ut som logoen (Eirik 11.12.2026: «innmaten i
  // bokstavene er borte»), selv om de freses ut. Bare småhull under SMAA_HULL_MM2 dekkes.
  const enHel = (kode: string) => {
    const g = enFarge.filter((x) => x.kode === kode).map((x) => x.geo.map((pg) => [pg[0], ...pg.slice(1).filter((r) => arealMp([[r]]) >= SMAA_HULL_MM2)]) as MultiPoly);
    return g.length ? buffer(union(...g), FRES_GEO.bleed) : [];
  };
  const lapp = FRES_GEO.regR + REG_LAPP_MM;
  const lapper = union(...merker.map(([x, y]) => rekt(x - lapp, y - lapp, x + lapp, y + lapp)));
  const hexAv = (kode: string) => Object.keys(fr.kart).find((h) => fr.kart[h] === kode) ?? "#808080";
  const ut2: { kode: string; data: Uint8Array; m2: number }[] = [];
  let alle = "";   // samlet: hele feltet slik det blir, til produksjonsskissen
  for (const kode of fr.koder) {
    const bunn = kode === fr.bunn;
    const form0 = bunn
      ? diff(snitt(union(buffer(Ehel, FRES_GEO.bleed), ut(union(...iE.filter((l: any) => fr.kart[l.hex] === kode).map((l: any) => l.flate))), enHel(kode), lapper), felt), ut(N), hull, p.felt ?? [])
      : diff(snitt(union(ut(union(...iE.filter((l: any) => fr.kart[l.hex] === kode).map((l: any) => l.flate))), enHel(kode)), felt), ut(N));
    // nullbrede ringer fra unionen (langs skaftet paa 400428) skjæres ellers som tynne streker
    const form = rensRinger(form0);
    if (!form.length || arealMp(form) < 1) continue;
    /**
     * Arket er som en vanlig utskåret logo (Eirik 11.12.2026: «det må jo være thru cut og reg marks utenfor
     * som en vanlig utskjært logo også»): feltet er elementet og skjæres med kiss (bunnfolien langs kanten og
     * hullene, fargene oppå langs formen), thru-cut går STD_GEO.bleed utenfor feltet med kiss-boks rundt, og
     * Summa-regmarks står i en kolonne på hver side av rullen, med samme mål som i produksjonsfil.ts.
     */
    const G = STD_GEO, tvers = (tx1 - tx0) > (ty1 - ty0) ? "y" : "x";   // aksen paa tvers av rullen (lokalt)
    const [rx0, ry0, rx1, ry1] = [tx0 - G.bleed, ty0 - G.bleed, tx1 + G.bleed, ty1 + G.bleed];
    const kolAvst = G.regClear + G.regmarkKiss + G.regmarkD / 2;          // fra thru til regmark-senter
    const kant = G.kissInset + G.regClear + (G.regmarkD + 2 * G.regmarkKiss) + G.regClear;   // thru til arkkant, paa tvers
    const ende = G.kissInset + G.regClear + G.regmarkKiss + G.regmarkD / 2; // thru til arkkant, paa langs
    const [ax0, ay0, ax1, ay1] = tvers === "x" ? [rx0 - kant, ry0 - ende, rx1 + kant, ry1 + ende] : [rx0 - ende, ry0 - kant, rx1 + ende, ry1 + kant];
    const h = 0.125, W = (ax1 - ax0) * PT + 2 * h, H = (ay1 - ay0) * PT + 2 * h;
    const mmCm = `${f(PT)} 0 0 ${f(PT)} ${f(-ax0 * PT + h)} ${f(-ay0 * PT + h)} cm`;
    // regmarks langs rullen, hver regTarget, i to kolonner (som pakk.ts)
    const [l0, l1] = tvers === "x" ? [ry0, ry1] : [rx0, rx1];
    const n = Math.max(1, Math.round((l1 - l0) / G.regTarget));
    const langs = Array.from({ length: n + 1 }, (_, i) => l0 + (i * (l1 - l0)) / n);
    const kol = tvers === "x" ? [rx0 - kolAvst, rx1 + kolAvst] : [ry0 - kolAvst, ry1 + kolAvst];
    const reg: [number, number][] = kol.flatMap((k) => langs.map((v) => (tvers === "x" ? [k, v] : [v, k]) as [number, number]));
    const bw = G.regmarkD / 2 + G.regmarkKiss;
    const regBoks = kol.map((k) => (tvers === "x" ? [k - bw, l0 - bw, k + bw, l1 + bw] : [l0 - bw, k - bw, l1 + bw, k + bw]));
    const re = ([a, b2, c, d]: number[]) => `${f(a)} ${f(b2)} ${f(c - a)} ${f(d - b2)} re S\n`;
    const hx = hexAv(kode), rgb = [1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16) / 255);
    const lw = f(0.25 / PT);
    let s = `/OC /Lprint BDC\nq ${mmCm}\n${rgb.map(f).join(" ")} rg\n${ringOps(form)}f*\nQ\nEMC\n`;
    alle += `q ${f(PT)} 0 0 ${f(PT)} ${f(-tx0 * PT + h)} ${f(-ty0 * PT + h)} cm\n${rgb.map(f).join(" ")} rg\n${ringOps(form)}f*\nQ\n`;
    if (samlet) continue;
    // kiss: bunnfolien langs feltet og hullene; fargene oppå langs formen og regmerkene (til innpassing)
    s += `/OC /Lkiss BDC\nq ${mmCm}\n/CSc CS 1 SCN ${lw} w 1 j 1 J\n${ringOps(form)}S\n`;
    if (!bunn) s += merker.map(([x, y]) => sirkelOps(x, y, FRES_GEO.regR)).join("") + "S\n";
    s += re([rx0 - G.boksKiss, ry0 - G.boksKiss, rx1 + G.boksKiss, ry1 + G.boksKiss]);
    for (const r of regBoks) s += re(r);
    s += `Q\nEMC\n/OC /Lthru BDC\nq ${mmCm}\n/CSt CS 1 SCN ${lw} w 0 j\n${re([rx0, ry0, rx1, ry1])}Q\nEMC\n`;
    s += `/OC /Lreg BDC\nq ${mmCm}\n0 0 0 1 k\n${reg.map(([x, y]) => sirkelOps(x, y, G.regmarkD / 2)).join("")}f\nQ\nEMC\n`;
    // paa rullen: korteste side paa tvers
    let PW = W, PH = H;
    if (W > H) { const r = dreiSide(s, W, H, 90); s = r.s; PW = r.W; PH = r.H; }
    const doc = await PDFDocument.create();
    const page = doc.addPage([PW, PH]).node;
    const [ocKiss, ocThru, ocPrint, ocReg] = ["Kiss-cut", "Thru-cut", "Design", "Regmark"].map((n) => ocg(doc, n));
    const res = doc.context.obj({});
    res.set(PDFName.of("ColorSpace"), doc.context.obj({}));
    const cs = res.lookup(PDFName.of("ColorSpace")) as PDFDict;
    cs.set(PDFName.of("CSt"), separasjon(doc, "Through", [1, 0, 0, 0]));
    cs.set(PDFName.of("CSc"), separasjon(doc, "CutContour", [0, 1, 0, 0]));
    const pr = doc.context.obj({}) as PDFDict;
    pr.set(PDFName.of("Lprint"), ocPrint); pr.set(PDFName.of("Lkiss"), ocKiss); pr.set(PDFName.of("Lthru"), ocThru); pr.set(PDFName.of("Lreg"), ocReg);
    res.set(PDFName.of("Properties"), pr);
    page.set(PDFName.of("Resources"), res);
    page.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(latin1(s))));
    settOCProperties(doc, [ocReg, ocKiss, ocThru, ocPrint]);
    doc.setTitle(`${b.ordrenr} ${b.produkt ?? "Logo"} | Kiss+thru | ${kode}`);
    doc.setProducer("SignHub fresemotor");
    ut2.push({ kode, data: await doc.save({ useObjectStreams: false }), m2: ((tx1 - tx0) * (ty1 - ty0)) / 1e6 });
  }
  if (samlet) {
    const h = 0.125, doc = await PDFDocument.create();
    const page = doc.addPage([(tx1 - tx0) * PT + 2 * h, (ty1 - ty0) * PT + 2 * h]).node;
    page.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(latin1(alle))));
    return [{ kode: "samlet", data: await doc.save({ useObjectStreams: false }), m2: 0 }];
  }
  return ut2;
}

async function ryddOgLagre(doc: PDFDocument): Promise<Uint8Array> {
  const ny = await PDFDocument.create();
  const [side] = await ny.copyPages(doc, [0]);
  ny.addPage(side);
  const oc = doc.catalog.lookup(PDFName.of("OCProperties"));
  if (oc) {
    // OCG-ene er allerede kopiert med siden (via Properties); finn dem igjen
    const res: any = side.node.Resources();
    const pr: any = res?.lookup(PDFName.of("Properties"));
    const refs = ["Lreg", "Lkiss", "Lthru", "Lprint"].map((n) => pr?.get(PDFName.of(n))).filter(Boolean);
    settOCProperties(ny, refs);
  }
  ny.setTitle(doc.getTitle() ?? ""); ny.setProducer("SignHub fresemotor");
  return ny.save({ useObjectStreams: false });
}

/* ------------------------------------------------------------------ */
/* Fresefilene                                                          */
/* ------------------------------------------------------------------ */

export const FALS_OFFSET_MM = 1;   // Eirik 27.11.2026: falsbanen ligger 1 mm utenfor ordinaer fresebane

export async function byggFresefil(j: FresJobb, plateNr: number, platenavn: string, fals = false): Promise<Uint8Array> {
  const p = j.plater[plateNr];
  // staaende plate (Eirik 04.12.2026): fresen tenker vertikalt, origo nede til hoyre.
  // Liggende (x langs platen, y paa tvers) blir staaende (X, Y) = (-y, x): lengden opp, utlegget fra hoyre kant.
  const st = (mp: MultiPoly) => roter(mp, 90);
  const sp = ([x, y]: Pt): Pt => [-y, x];
  const alle: MultiPoly = st(p.plasseringer.flatMap((q) => q.geo));
  // fals: ytterkanten av hver plassering forskjoevet 1 mm utover (hull faar ikke fals)
  const falsGeo: MultiPoly = fals ? st(p.plasseringer.flatMap((q) => buffer(q.geo.map((pg) => [pg[0]]), FALS_OFFSET_MM).map((pg) => [pg[0]]))) : [];
  const merker = p.merker.map(sp);
  const kappLinjer: [Pt, Pt][] = [];
  if (p.kapp) kappLinjer.push([sp([p.kapp.x, p.kapp.y0]), sp([p.kapp.x, p.kapp.y1])]);
  if (p.kappL) kappLinjer.push([sp([p.kappL.x0, p.kappL.y]), sp([p.kappL.x1, p.kappL.y])]);
  let [x0, y0, x1, y1] = bbox(falsGeo.length ? [...alle, ...falsGeo] : alle);
  for (const [a, c] of kappLinjer) for (const [x, y] of [a, c]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  for (const [x, y] of merker) { x0 = Math.min(x0, x - 3); y0 = Math.min(y0, y - 3); x1 = Math.max(x1, x + 3); y1 = Math.max(y1, y + 3); }
  const h = 0.25 / PT;
  x0 -= h; y0 -= h; x1 += h; y1 += h;
  const doc = await PDFDocument.create();
  const page = doc.addPage([(x1 - x0) * PT, (y1 - y0) * PT]);
  const lag: [string, string][] = [];
  if (merker.length) lag.push(["Regmarks", `0 0 0 1 k\n${merker.map(([x, y]) => sirkelOps(x, y, FRES_GEO.regR)).join("")}f\n`]);
  const strek = `${f(0.5 / PT)} w 1 j 1 0 1 0 K\n`;
  lag.push(["Fres utvendig", strek + ringOps(alle, true, false, true) + "S\n"]);
  const hull = ringOps(alle, false, true, true);
  if (hull) lag.push(["Fres innvendig", strek + hull + "S\n"]);
  if (falsGeo.length) lag.push(["Fals", strek + ringOps(falsGeo, true, false, true) + "S\n"]);
  // rett kapp paa tvers, saa resten av platen blir en ren plate
  if (kappLinjer.length) lag.push(["Fres kapp", strek + kappLinjer.map(([[a, c], [d, e]]) => `${f(a)} ${f(c)} m ${f(d)} ${f(e)} l S\n`).join("")]);
  const refs = lag.map(([n]) => ocg(doc, n));
  let s = "";
  lag.forEach(([, ops], i) => { s += `/OC /L${i} BDC\nq ${f(PT)} 0 0 ${f(PT)} ${f(-x0 * PT)} ${f(-y0 * PT)} cm\n${ops}Q\nEMC\n`; });
  const pr = doc.context.obj({}); refs.forEach((r, i) => pr.set(PDFName.of(`L${i}`), r));
  page.node.set(PDFName.of("Resources"), doc.context.obj({ Properties: pr }));
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(latin1(s))));
  settOCProperties(doc, refs);
  doc.setTitle(`Fres ${platenavn} | ${(x1 - x0).toFixed(0)} x ${(y1 - y0).toFixed(0)} mm | ${p.plasseringer.length} elementer`);
  doc.setProducer("SignHub fresemotor");
  return doc.save({ useObjectStreams: false });
}

/** Alle filene med navn etter filnavnsystemet. Like plater blir én fil med antall. */
export async function byggFresFiler(b: FresBestilling, j: FresJobb): Promise<FresFil[]> {
  const navn = `${b.ordrenr} ${filnavnDel(b.produkt ?? "Logo")}`;
  const folie = b.foliekode ?? "3165-215";
  const filer: FresFil[] = [];
  // delt plateskilt (Eirik 27.11.2026): filene og produksjonsskissen per del, én korrektur for hele skiltet
  if (j.delt) {
    for (const x of j.delt.deler) for (const f of await byggFresFiler(x.b, x.j)) if (!/_Korrektur_/.test(f.navn)) filer.push({ ...f, beskrivelse: `Del ${x.navn}: ${f.beskrivelse}` });
    const obj = filnavnDel(b.produkt ?? "Skilt").replace(/ /g, "");
    try { filer.push({ navn: `${b.ordrenr}_Korrektur_${obj}_rev1.pdf`, data: await byggKorrektur(b, { ...j, vei: "helplate" }), beskrivelse: "Korrektur til kunden, hele skiltet i målestokk med delingen" }); }
    catch (e) { console.error("korrektur:", e); }
    return filer;
  }
  if (j.vei === "summa" || j.vei === "helplate") return byggSkiltFiler(b, j, navn, folie);
  // like plater slaas sammen, ogsaa printfilene (settet kjoeres flere ganger)
  const sign = j.plater.map(plateSignatur);
  const printGr: number[][] = [];
  const printSider = new Map<number, Uint8Array>();
  j.plater.forEach((p, i) => { if (!p.merker.length) return; const g = printGr.find((g2) => sign[g2[0]] === sign[i]); if (g) g.push(i); else printGr.push([i]); });
  for (const [n, g] of printGr.entries()) {
    const i = g[0], p = j.plater[i];
    const prosess = p.felt?.length ? "Print+kiss+thru" : "Print+thru";
    const del = printGr.length > 1 ? ` del ${n + 1} av ${printGr.length}` : "";
    const [tx0, ty0, tx1, ty1] = j.modus === "plateprint" ? p.thru! : j.thru!;
    if (j.folieReg) {
      for (const x of await byggFolieReg(b, j, i))
        filer.push({ navn: `${navn} Kiss+thru ${x.kode}${del} ${g.length} stk 100%.pdf`, data: x.data,
          beskrivelse: `${x.kode === j.folieReg.bunn ? "Bunnfolie over feltet, regmerkene skåret negativt ut" : "Folie oppå bunnfolien, legges med regmerkehullene over hverandre"}, ${(tx1 - tx0).toFixed(0)} x ${(ty1 - ty0).toFixed(0)} mm. Legges på før fresing` });
      try { printSider.set(i, (await byggFolieReg(b, j, i, true))[0].data); } catch { /* skissen viser fresebanene */ }
      continue;
    }
    const pdata = await byggPrintfil(b, j, i); printSider.set(i, await byggPrintfil(b, j, i, undefined, false));
    filer.push({ navn: `${navn} ${prosess} ${folie}${del} ${g.length} stk 100%.pdf`, data: pdata,
      beskrivelse: `Print ${(tx1 - tx0).toFixed(0)} x ${(ty1 - ty0).toFixed(0)} mm` });
  }
  const grupper: number[][] = [];
  sign.forEach((s, i) => { const g = grupper.find((g) => sign[g[0]] === s); if (g) g.push(i); else grupper.push([i]); });
  const plate = filnavnDel(b.plate.navn);
  for (const [n, g] of grupper.entries()) {
    const del = grupper.length > 1 ? ` del ${n + 1} av ${grupper.length}` : "";
    const p = j.plater[g[0]];
    const koder = [...new Set([...(p.soner ?? []).filter((z) => z.farge !== "print").map((z) => b.folieKoder?.[z.farge] ?? (z.farge.toUpperCase() === "#FFFFFF" ? (b.folieKodeSarg ?? "751-010") : z.farge)),
      ...(j.folieReg && p.merker.length ? j.folieReg.koder : [])])];
    const folieTekst = koder.length ? ` + folie ${koder.join(" og ")}` : "";
    filer.push({ navn: `${navn} Fres ${plate}${folieTekst}${del} ${g.length} stk 100%.pdf`, data: await byggFresefil(j, g[0], b.plate.navn, !!b.fals),
      beskrivelse: `${p.plasseringer.length} elementer, ${p.brukt[0].toFixed(0)} x ${p.brukt[1].toFixed(0)} mm av platen` +
        (b.fals ? `. Fals 1 mm utenfor ytterkanten (eget lag)` : "") +
        (p.kapp ? `. Kapp på tvers ved ${p.kapp.x.toFixed(0)} mm, rest ${(b.plate.lengde - p.kapp.x).toFixed(0)} mm` : "") +
        (p.kappL ? `. Kapp på langs ved ${p.kappL.y.toFixed(0)} mm, rest ${(b.plate.bredde - p.kappL.y).toFixed(0)} mm bred til lager` : "") +
        (p.soner?.length ? `. Folie før fresing: ${p.soner.map((z) => feltTekst(z, b.folieKoder?.[z.farge] ?? z.farge)).join("; ")}` : "") });
  }
  for (const f of j.lag?.filer ?? []) filer.push({ navn: f.navn, data: f.data, beskrivelse: "Folie oppå, lagvis: skjæres i utskåret folie-motoren og legges på etter fresingen" } as any);
  // korrektur og produksjonsskisse er en del av filpakken (Eirik 27.11.2026); feiler de, kommer resten likevel
  const obj = filnavnDel(b.produkt ?? "Logo").replace(/ /g, "");
  try { filer.push({ navn: `${b.ordrenr}_Produksjonsskisse_${obj}.pdf`, data: await byggProduksjonsskisse(b, j, filer, printSider), beskrivelse: "Produksjonsskisse: platene, mål og arbeidsrekkefølge" }); }
  catch (e) { console.error("produksjonsskisse:", e); }
  try { filer.push({ navn: `${b.ordrenr}_Korrektur_${obj}_rev1.pdf`, data: await byggKorrektur(b, j), beskrivelse: "Korrektur til kunden, logoen i målestokk" }); }
  catch (e) { console.error("korrektur:", e); }
  return filer;
}

/** Plateskilt paa Summa eller hel plate: én printfil med ett skilt og antall i navnet, som klebemerke levert ett og ett. */
async function byggSkiltFiler(b: FresBestilling, j: FresJobb, navn: string, folie: string): Promise<FresFil[]> {
  const d = j.deler[0], antall = Math.max(1, b.antall ?? 1);
  const summa = j.vei === "summa";
  const thruGeo = summa ? d.geo : buffer(d.geo.map((pg) => [pg[0]]), FRES_GEO.bleed, false);
  const pdata = await byggPrintfil(b, j, 0, thruGeo, false);
  const [x0, y0, x1, y1] = bbox(d.geo);
  const filer: FresFil[] = [{ navn: `${navn} Print+thru ${folie} ${antall} stk 100%.pdf`, data: pdata,
    beskrivelse: summa ? `Skilt ${(x1 - x0).toFixed(0)} x ${(y1 - y0).toFixed(0)} mm. Folien legges på platen, Summa skjærer gjennom folie og plate langs thru-linjen` :
      `${j.klipp ? "Klippet plate" : "Hel plate"} ${(x1 - x0).toFixed(0)} x ${(y1 - y0).toFixed(0)} mm. Folien skjæres ${FRES_GEO.bleed} mm utenfor platen, legges på og renskjæres langs kanten` }];
  const obj = filnavnDel(b.produkt ?? "Skilt").replace(/ /g, "");
  try { filer.push({ navn: `${b.ordrenr}_Produksjonsskisse_${obj}.pdf`, data: await byggProduksjonsskisse(b, j, filer, new Map([[0, pdata]])), beskrivelse: "Produksjonsskisse: platene, mål og arbeidsrekkefølge" }); }
  catch (e) { console.error("produksjonsskisse:", e); }
  try { filer.push({ navn: `${b.ordrenr}_Korrektur_${obj}_rev1.pdf`, data: await byggKorrektur(b, j), beskrivelse: "Korrektur til kunden, skiltet i målestokk" }); }
  catch (e) { console.error("korrektur:", e); }
  return filer;
}
