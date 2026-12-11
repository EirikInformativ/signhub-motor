/**
 * Geometri for fresemotoren: buffer, avstand, rotasjon, rastrering og FFT.
 * Alt er i millimeter med y oppover.
 */
import * as clipperModul from "clipper-lib";
import * as pcModul from "polygon-clipping";
import type { MultiPoly, Poly, Ring } from "./pdfbaner.ts";
const ClipperLib: any = (clipperModul as any).default ?? clipperModul;
const pc: any = (pcModul as any).default ?? pcModul;

export type Pt = [number, number];
const S = 1000;

export function bbox(mp: MultiPoly): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of mp) for (const r of p) for (const [x, y] of r) {
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

export function ringAreal(r: Ring): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
export function arealMp(mp: MultiPoly): number {
  let s = 0;
  for (const p of mp) p.forEach((r, i) => { s += (i === 0 ? 1 : -1) * Math.abs(ringAreal(r)); });
  return s;
}
export function omkretsMp(mp: MultiPoly): number {
  let s = 0;
  for (const p of mp) for (const r of p) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length]; s += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return s;
}

export function punktInni(p: Pt, r: Ring): boolean {
  let inne = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inne = !inne;
  }
  return inne;
}
export function inniMp(p: Pt, mp: MultiPoly): boolean {
  for (const poly of mp) {
    if (!punktInni(p, poly[0])) continue;
    let iHull = false;
    for (let k = 1; k < poly.length; k++) if (punktInni(p, poly[k])) { iHull = true; break; }
    if (!iHull) return true;
  }
  return false;
}

function rens(mp: any): MultiPoly {
  return (mp as MultiPoly).filter((p) => p.length && p[0].length > 2);
}
/**
 * polygon-clipping kan miste tellingen paa hakkete geometri («Unable to find segment ... in SweepLine
 * tree»). Ingen biblioteksfeil skal naa brukeren: faar den ikke til, gjoeres samme operasjon med
 * clipper-lib (heltall, robust), med ytterkant og hull orientert slik at NonZero gir riktig svar.
 */
function tilStier(mp: MultiPoly): any[] {
  const ut: any[] = [];
  for (const poly of mp) poly.forEach((r, i) => {
    const p = r.slice(0, r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? -1 : undefined)
      .map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) }));
    if (p.length < 3) return;
    if (ClipperLib.Clipper.Orientation(p) !== (i === 0)) p.reverse();
    ut.push(p);
  });
  return ut;
}
export function clipperOp(type: number, subj: MultiPoly[], clip: MultiPoly[]): MultiPoly {
  const c = new ClipperLib.Clipper();
  for (const m of subj) c.AddPaths(tilStier(m), ClipperLib.PolyType.ptSubject, true);
  for (const m of clip) c.AddPaths(tilStier(m), ClipperLib.PolyType.ptClip, true);
  const sol = new ClipperLib.Paths();
  c.Execute(type, sol, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return fraStier(sol);
}
export const CLIP = { union: ClipperLib.ClipType.ctUnion, diff: ClipperLib.ClipType.ctDifference, snitt: ClipperLib.ClipType.ctIntersection };
function sikker(pcKall: () => any, type: number, subj: MultiPoly[], clip: MultiPoly[]): MultiPoly {
  try { return rens(pcKall()); }
  catch (e) {
    if ((globalThis as any).console) console.warn("fresgeo: polygon-clipping feilet, bruker clipper-lib:", String((e as any)?.message ?? e).slice(0, 120));
    return clipperOp(type, subj, clip);
  }
}
/**
 * polygon-clipping med clipper-lib som reserve, med samme grensesnitt (Byggoppdrag i 6200 mm, 11.12.2026:
 * «Unable to find segment ... in SweepLine tree» to ganger på rad i den lagvise oppbyggingen, og jobben
 * stoppet). Svaret er polygon-clippings eget så lenge det går; bare når det kaster brukes clipper-lib.
 */
const somMulti = (g: any): MultiPoly => (g && g.length && typeof g[0]?.[0]?.[0] === "number" ? [g] : g ?? []);
function reserve(navn: string, e: any, fn: () => MultiPoly): MultiPoly {
  if ((globalThis as any).console) console.warn(`polygon-clipping ${navn} feilet, bruker clipper-lib:`, String(e?.message ?? e).slice(0, 120));
  return fn();
}
export const pcRobust = {
  union(...g: any[]): any {
    try { return pc.union(...g); } catch (e) { return reserve("union", e, () => clipperOp(CLIP.union, g.map(somMulti), [])); }
  },
  intersection(a: any, ...b: any[]): any {
    try { return pc.intersection(a, ...b); } catch (e) {
      return reserve("intersection", e, () => b.reduce((acc: MultiPoly, x: any) => clipperOp(CLIP.snitt, [acc], [somMulti(x)]), somMulti(a)));
    }
  },
  difference(a: any, ...b: any[]): any {
    try { return pc.difference(a, ...b); } catch (e) { return reserve("difference", e, () => clipperOp(CLIP.diff, [somMulti(a)], b.map(somMulti))); }
  },
  xor(...g: any[]): any { return pc.xor(...g); },
};
export function union(...mps: MultiPoly[]): MultiPoly {
  const ikkeTom = mps.filter((m) => m && m.length);
  if (!ikkeTom.length) return [];
  return sikker(() => ikkeTom.length === 1 ? pc.union(ikkeTom[0] as any) : pc.union(...(ikkeTom as any)), ClipperLib.ClipType.ctUnion, ikkeTom, []);
}
export function diff(a: MultiPoly, ...b: MultiPoly[]): MultiPoly {
  const bb = b.filter((m) => m && m.length);
  if (!a.length) return [];
  if (!bb.length) return a;
  return sikker(() => pc.difference(a as any, ...(bb as any)), ClipperLib.ClipType.ctDifference, [a], bb);
}
export function snitt(a: MultiPoly, b: MultiPoly): MultiPoly {
  if (!a.length || !b.length) return [];
  return sikker(() => pc.intersection(a as any, b as any), ClipperLib.ClipType.ctIntersection, [a], [b]);
}

/** Clipper-stier til MultiPoly med hull nestet etter retning. */
function fraStier(paths: any[]): MultiPoly {
  const ytre: Ring[] = [], hull: Ring[] = [];
  for (const p of paths) {
    if (p.length < 3) continue;
    const r: Ring = p.map((q: any) => [q.X / S, q.Y / S] as Pt);
    r.push(r[0]);
    (ClipperLib.Clipper.Orientation(p) ? ytre : hull).push(r);
  }
  const ut: Poly[] = ytre.map((r) => [r]);
  for (const h of hull) {
    let best = -1, bestA = Infinity;
    ut.forEach((p, i) => {
      if (punktInni(h[0], p[0])) { const a = Math.abs(ringAreal(p[0])); if (a < bestA) { bestA = a; best = i; } }
    });
    if (best >= 0) ut[best].push(h);
  }
  return ut;
}

/** Utvidelse (d > 0) eller krymping (d < 0). rund = avrundede hjoerner. */
export function buffer(mp: MultiPoly, d: number, rund = true): MultiPoly {
  if (!mp.length) return [];
  const co = new ClipperLib.ClipperOffset(2, 0.05 * S);
  for (const poly of mp) for (const r of poly) {
    const path = r.slice(0, r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? -1 : undefined)
      .map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) }));
    co.AddPath(path, rund ? ClipperLib.JoinType.jtRound : ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  }
  const res: any[] = [];
  co.Execute(res, d * S);
  return fraStier(res);
}

/** Bane (aapen linje) blaast opp til en stripe med bredde b. */
export function stripe(linje: Pt[], b: number): MultiPoly {
  const co = new ClipperLib.ClipperOffset(2, 0.05 * S);
  co.AddPath(linje.map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) })),
    ClipperLib.JoinType.jtRound, ClipperLib.EndType.etOpenButt);
  const res: any[] = [];
  co.Execute(res, (b / 2) * S);
  return fraStier(res);
}

export function forenkle(mp: MultiPoly, tol: number): MultiPoly {
  return mp.map((poly) => poly.map((r) => dp(r, tol))).filter((p) => p[0].length > 3);
}
function dp(r: Ring, tol: number): Ring {
  if (r.length < 4) return r;
  const keep = new Uint8Array(r.length); keep[0] = keep[r.length - 1] = 1;
  const st: [number, number][] = [[0, r.length - 1]];
  while (st.length) {
    const [a, b] = st.pop()!;
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) { const d = segDist(r[i], r[a], r[b]); if (d > md) { md = d; mi = i; } }
    if (md > tol && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return r.filter((_, i) => keep[i]);
}

export function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  let t = L > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Minste avstand mellom to flater (0 ved overlapp). */
/**
 * Minste avstand mellom to flater. Med `grense`: er avstanden sikkert minst grense (ut fra rammene),
 * returneres en nedre grense uten eksakt regning (Naerbutikken 20 stk brukte 73 s her).
 */
export function avstand(a: MultiPoly, b: MultiPoly, grense = Infinity): number {
  const [ax0, ay0, ax1, ay1] = bbox(a), [bx0, by0, bx1, by1] = bbox(b);
  const lb = Math.hypot(Math.max(0, bx0 - ax1, ax0 - bx1), Math.max(0, by0 - ay1, ay0 - by1));
  if (lb >= grense) return lb;
  if (!(ax1 < bx0 || bx1 < ax0 || ay1 < by0 || by1 < ay0) && snitt(a, b).length) return 0;
  const seg = (mp: MultiPoly) => { const ut: [Pt, Pt, number, number, number, number][] = [];
    for (const p of mp) for (const r of p) for (let i = 0; i + 1 < r.length; i++) { const u = r[i], v = r[i + 1];
      ut.push([u, v, Math.min(u[0], v[0]), Math.min(u[1], v[1]), Math.max(u[0], v[0]), Math.max(u[1], v[1])]); }
    return ut.sort((x, y) => x[2] - y[2]); };
  const sa = seg(a), sb = seg(b);
  let m = Infinity;
  for (const [p, q, x0, y0, x1, y1] of sa) for (const [u, v, u0, v0, u1, v1] of sb) {
    if (u0 - x1 >= m) break;           // sb er sortert paa venstre kant: resten ligger enda lenger til hoeyre
    const dx = Math.max(0, u0 - x1, x0 - u1), dy = Math.max(0, v0 - y1, y0 - v1);
    if (dx >= m || dy >= m || dx * dx + dy * dy >= m * m) continue;
    const d = Math.min(segDist(p, u, v), segDist(q, u, v), segDist(u, p, q), segDist(v, p, q));
    if (d < m) m = d;
  }
  return m;
}

export function roter(mp: MultiPoly, grader: number): MultiPoly {
  const a = (grader * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return mp.map((p) => p.map((r) => r.map(([x, y]) => [x * c - y * s, x * s + y * c] as Pt)));
}
export function flytt(mp: MultiPoly, dx: number, dy: number): MultiPoly {
  return mp.map((p) => p.map((r) => r.map(([x, y]) => [x + dx, y + dy] as Pt)));
}
export function rekt(x0: number, y0: number, x1: number, y1: number): MultiPoly {
  return [[[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]];
}
export function sirkel(cx: number, cy: number, r: number, n = 64): MultiPoly {
  const ring: Ring = [];
  for (let i = 0; i <= n; i++) { const a = (2 * Math.PI * i) / n; ring.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return [[ring]];
}

/** Rastrerer en flate: celle (i,j) er 1 naar cellesenteret ligger inni. Rad 0 = laveste y. */
export function rastrer(mp: MultiPoly, w: number, h: number, x0: number, y0: number, res: number): Uint8Array {
  const g = new Uint8Array(w * h);
  const kanter: [number, number, number, number][] = [];
  for (const p of mp) for (const r of p) for (let i = 0; i + 1 < r.length; i++) kanter.push([r[i][0], r[i][1], r[i + 1][0], r[i + 1][1]]);
  const xs: number[] = [];
  for (let j = 0; j < h; j++) {
    const y = y0 + (j + 0.5) * res;
    xs.length = 0;
    for (const [ax, ay, bx, by] of kanter) {
      if ((ay > y) !== (by > y)) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      let i0 = Math.ceil((xs[k] - x0) / res - 0.5), i1 = Math.floor((xs[k + 1] - x0) / res - 0.5);
      i0 = Math.max(0, i0); i1 = Math.min(w - 1, i1);
      for (let i = i0; i <= i1; i++) g[j * w + i] = 1;
    }
  }
  return g;
}

// ---------- FFT ----------
function fft1(re: Float64Array, im: Float64Array, inv: boolean) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inv ? 2 : -2) * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k], ai = im[i + k];
        const br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br; im[i + k] = ai + bi;
        re[i + k + len / 2] = ar - br; im[i + k + len / 2] = ai - bi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
export function fft2(re: Float64Array, im: Float64Array, W: number, H: number, inv: boolean) {
  const r = new Float64Array(W), i2 = new Float64Array(W);
  for (let y = 0; y < H; y++) {
    r.set(re.subarray(y * W, y * W + W)); i2.set(im.subarray(y * W, y * W + W));
    fft1(r, i2, inv); re.set(r, y * W); im.set(i2, y * W);
  }
  const c = new Float64Array(H), ci = new Float64Array(H);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) { c[y] = re[y * W + x]; ci[y] = im[y * W + x]; }
    fft1(c, ci, inv);
    for (let y = 0; y < H; y++) { re[y * W + x] = c[y]; im[y * W + x] = ci[y]; }
  }
}
export function nesteTo(n: number) { let p = 1; while (p < n) p <<= 1; return p; }
