/**
 * Kurvetilpasning for skjære- og fresebaner (Eirik 02.12.2026: «antall punkter bør
 * holdes til et minimum»). Geometrien i motoren er polygoner (utflatede bezierkurver
 * etter klipping), og skrevet rett ut fikk en avrundet O-kant et punkt for hver par
 * millimeter. Her blir hver lukket ring delt i hjørner, rette strekk blir én linje,
 * og buer tilpasses kubiske bezierkurver (Schneider) innenfor toleransen.
 *
 * Alt i samme enhet som punktene (mm i fresemotoren).
 */
export type P = [number, number];
export type Seg = { l: P } | { c: [P, P, P] };

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
const mul = (a: P, k: number): P => [a[0] * k, a[1] * k];
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1];
const len = (a: P) => Math.hypot(a[0], a[1]);
const norm = (a: P): P => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };

function bez(q: [P, P, P, P], t: number): P {
  const u = 1 - t;
  return [
    u * u * u * q[0][0] + 3 * u * u * t * q[1][0] + 3 * u * t * t * q[2][0] + t * t * t * q[3][0],
    u * u * u * q[0][1] + 3 * u * u * t * q[1][1] + 3 * u * t * t * q[2][1] + t * t * t * q[3][1],
  ];
}
function bezD(q: [P, P, P, P], t: number): P {
  const u = 1 - t;
  return [
    3 * u * u * (q[1][0] - q[0][0]) + 6 * u * t * (q[2][0] - q[1][0]) + 3 * t * t * (q[3][0] - q[2][0]),
    3 * u * u * (q[1][1] - q[0][1]) + 6 * u * t * (q[2][1] - q[1][1]) + 3 * t * t * (q[3][1] - q[2][1]),
  ];
}
function bezDD(q: [P, P, P, P], t: number): P {
  const u = 1 - t;
  return [
    6 * u * (q[2][0] - 2 * q[1][0] + q[0][0]) + 6 * t * (q[3][0] - 2 * q[2][0] + q[1][0]),
    6 * u * (q[2][1] - 2 * q[1][1] + q[0][1]) + 6 * t * (q[3][1] - 2 * q[2][1] + q[1][1]),
  ];
}

/** avstand fra p til linjestykket a-b */
function avstand(p: P, a: P, b: P): number {
  const d = sub(b, a), l2 = dot(d, d);
  if (l2 === 0) return len(sub(p, a));
  const t = Math.max(0, Math.min(1, dot(sub(p, a), d) / l2));
  return len(sub(p, add(a, mul(d, t))));
}

function lagBez(pts: P[], u: number[], t1: P, t2: P): [P, P, P, P] {
  const p0 = pts[0], p3 = pts[pts.length - 1];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < pts.length; i++) {
    const t = u[i], b0 = (1 - t) ** 3, b1 = 3 * t * (1 - t) ** 2, b2 = 3 * t * t * (1 - t), b3 = t ** 3;
    const a1 = mul(t1, b1), a2 = mul(t2, b2);
    c00 += dot(a1, a1); c01 += dot(a1, a2); c11 += dot(a2, a2);
    const tmp = sub(pts[i], add(mul(p0, b0 + b1), mul(p3, b2 + b3)));
    x0 += dot(a1, tmp); x1 += dot(a2, tmp);
  }
  const det = c00 * c11 - c01 * c01;
  let al = det === 0 ? 0 : (x0 * c11 - x1 * c01) / det;
  let ar = det === 0 ? 0 : (c00 * x1 - c01 * x0) / det;
  const seg = len(sub(p3, p0)), eps = 1e-6 * seg;
  if (al < eps || ar < eps) { al = ar = seg / 3; }
  return [p0, add(p0, mul(t1, al)), add(p3, mul(t2, ar)), p3];
}

function maksFeil(pts: P[], q: [P, P, P, P], u: number[]): [number, number] {
  let m = 0, i0 = Math.floor(pts.length / 2);
  for (let i = 1; i < pts.length - 1; i++) {
    const d = len(sub(bez(q, u[i]), pts[i]));
    if (d > m) { m = d; i0 = i; }
  }
  // mellom punktene: polygonet er selv en utflating av en kurve, så kordene ligger litt
  // innenfor den ekte buen. Der tillates dobbel toleranse.
  for (let i = 0; i < pts.length - 1; i++) {
    const um = (u[i] + u[i + 1]) / 2, d = avstand(bez(q, um), pts[i], pts[i + 1]) / 2;
    if (d > m) { m = d; i0 = Math.max(1, Math.min(pts.length - 2, i + 1)); }
  }
  return [m, i0];
}

function tilpass(pts: P[], t1: P, t2: P, tol: number, ut: Seg[], dybde = 0) {
  if (pts.length === 2) { ut.push({ l: pts[1] }); return; }
  // rett nok: én linje
  if (pts.every((p) => avstand(p, pts[0], pts[pts.length - 1]) <= tol)) { ut.push({ l: pts[pts.length - 1] }); return; }
  const d: number[] = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + len(sub(pts[i], pts[i - 1])));
  let u = d.map((v) => v / d[d.length - 1]);
  let q = lagBez(pts, u, t1, t2), [feil, i0] = maksFeil(pts, q, u);
  for (let k = 0; k < 6 && feil > tol && feil < tol * 8; k++) {
    u = u.map((t, i) => {
      const r = sub(bez(q, t), pts[i]), d1 = bezD(q, t), d2 = bezDD(q, t);
      const n = dot(r, d1), dn = dot(d1, d1) + dot(r, d2);
      return dn === 0 ? t : Math.max(0, Math.min(1, t - n / dn));
    });
    q = lagBez(pts, u, t1, t2); [feil, i0] = maksFeil(pts, q, u);
  }
  if (feil <= tol || dybde > 12) { ut.push({ c: [q[1], q[2], q[3]] }); return; }
  const tm = norm(sub(pts[i0 - 1], pts[i0 + 1]));
  tilpass(pts.slice(0, i0 + 1), t1, tm, tol, ut, dybde + 1);
  tilpass(pts.slice(i0), mul(tm, -1), t2, tol, ut, dybde + 1);
}

/** Fjerner punkter som ligger nesten oppå hverandre eller på linje (under tol/10). */
function rens(r: P[]): P[] {
  let ut: P[] = [];
  for (const p of r) if (!ut.length || len(sub(p, ut[ut.length - 1])) > 1e-4) ut.push(p);
  if (ut.length > 1 && len(sub(ut[0], ut[ut.length - 1])) <= 1e-4) ut.pop();
  // pigger (bane som går ut og rett tilbake) fjernes, de har ingen flate
  for (let k = 0; k < 4 && ut.length > 3; k++) {
    const n = ut.length, beh: P[] = [];
    for (let i = 0; i < n; i++) {
      const a = ut[(i - 1 + n) % n], b = ut[i], c = ut[(i + 1) % n];
      const v1 = norm(sub(b, a)), v2 = norm(sub(c, b));
      if (dot(v1, v2) < -0.9999) continue;
      beh.push(b);
    }
    if (beh.length === ut.length) break;
    ut = beh;
  }
  return ut;
}

/** Retningsendring i grader i punkt i (lukket ring), målt over naboer minst `span` unna. */
function knekk(r: P[], i: number, span: number): number {
  const n = r.length;
  let a = (i - 1 + n) % n, b = (i + 1) % n, la = len(sub(r[i], r[a])), lb = len(sub(r[b], r[i]));
  for (let k = 0; k < 6 && la < span; k++) { const a2 = (a - 1 + n) % n; if (a2 === i) break; a = a2; la = len(sub(r[i], r[a])); }
  for (let k = 0; k < 6 && lb < span; k++) { const b2 = (b + 1) % n; if (b2 === i) break; b = b2; lb = len(sub(r[b], r[i])); }
  const v1 = norm(sub(r[i], r[a])), v2 = norm(sub(r[b], r[i]));
  return (Math.acos(Math.max(-1, Math.min(1, dot(v1, v2)))) * 180) / Math.PI;
}

/**
 * Lukket ring til segmenter: startpunkt og en liste linjer/kurver tilbake til start.
 * hjorneGrad: knekk større enn dette er hjørner (skarpe, ingen glatting over dem).
 */
export function tilpassRing(ring: P[], tol = 0.1, hjorneGrad = 30): { start: P; seg: Seg[] } {
  const r = rens(ring);
  if (r.length < 3) return { start: r[0] ?? [0, 0], seg: r.slice(1).map((p) => ({ l: p })) };
  const n = r.length;
  // hjørner: skarp knekk lokalt (mellom nabopunktene)
  const hj: number[] = [];
  for (let i = 0; i < n; i++) if (knekk(r, i, 0) > hjorneGrad) hj.push(i);
  // ingen hjørner (sirkel, oval): del ved punktet lengst fra tyngdepunktet og motsatt
  if (hj.length === 0) { hj.push(0, Math.floor(n / 2)); }
  const seg: Seg[] = [];
  for (let k = 0; k < hj.length; k++) {
    const a = hj[k], b = hj[(k + 1) % hj.length];
    const pts: P[] = [];
    for (let i = a; ; i = (i + 1) % n) { pts.push(r[i]); if (i === b && pts.length > 1) break; if (pts.length > n + 1) break; }
    if (hj.length === 1) pts.push(r[a]);
    // tangenter fra endene (glatte ender der det ikke er hjørne)
    const glatt = (i: number) => knekk(r, i, 0) <= hjorneGrad;
    const t1 = glatt(a) ? norm(sub(r[(a + 1) % n], r[(a - 1 + n) % n])) : norm(sub(pts[Math.min(1, pts.length - 1)], pts[0]));
    const t2 = glatt(b) ? norm(sub(r[(b - 1 + n) % n], r[(b + 1) % n])) : norm(sub(pts[Math.max(0, pts.length - 2)], pts[pts.length - 1]));
    tilpass(pts, t1, t2, tol, seg);
  }
  return { start: r[hj[0]], seg };
}

/** PDF-operatorer for en ring (m, l, c, h). fmt formaterer et tall. */
export function ringKurveOps(ring: P[], fmt: (v: number) => string, tol = 0.1): string {
  const { start, seg } = tilpassRing(ring, tol);
  let s = `${fmt(start[0])} ${fmt(start[1])} m\n`;
  for (const g of seg) {
    if ("l" in g) s += `${fmt(g.l[0])} ${fmt(g.l[1])} l\n`;
    else s += `${fmt(g.c[0][0])} ${fmt(g.c[0][1])} ${fmt(g.c[1][0])} ${fmt(g.c[1][1])} ${fmt(g.c[2][0])} ${fmt(g.c[2][1])} c\n`;
  }
  return s + "h\n";
}

/** Antall punkter (ankerpunkter) etter tilpasning, til kontroll. */
export function antallPunkter(ring: P[], tol = 0.1): number { return tilpassRing(ring, tol).seg.length; }

/** Største avvik (mm) mellom ringen og de tilpassede segmentene, til test. */
export function maksAvvik(ring: P[], tol = 0.1): number {
  const { start, seg } = tilpassRing(ring, tol);
  const prøver: P[] = [];
  let cur = start;
  for (const g of seg) {
    if ("l" in g) { for (let k = 0; k <= 8; k++) prøver.push(add(cur, mul(sub(g.l, cur), k / 8))); cur = g.l; }
    else { const q: [P, P, P, P] = [cur, g.c[0], g.c[1], g.c[2]]; for (let k = 0; k <= 16; k++) prøver.push(bez(q, k / 16)); cur = g.c[2]; }
  }
  const r = rens(ring);
  let m = 0;
  for (const p of prøver) {
    let d = Infinity;
    for (let i = 0; i < r.length; i++) d = Math.min(d, avstand(p, r[i], r[(i + 1) % r.length]));
    m = Math.max(m, d);
  }
  return m;
}
