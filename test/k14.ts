import { readFileSync } from "fs";
import { lesDeler } from "../src/fres.ts";
import { tilpassRing, maksAvvik } from "../src/kurvetilpass.ts";
async function main() {
  const L: any = await lesDeler(new Uint8Array(readFileSync("310562.pdf")), 6200);
  for (const d of L.deler.slice(0, 12)) {
    for (const pg of d.geo) for (const r of pg) {
      const t = tilpassRing(r as any, 0.1);
      const ang: number[] = []; const n = r.length;
      for (let i = 0; i < n; i++) { const a = r[(i - 1 + n) % n], b = r[i], c = r[(i + 1) % n];
        const v1 = [b[0]-a[0], b[1]-a[1]], v2 = [c[0]-b[0], c[1]-b[1]];
        const g = Math.acos(Math.max(-1, Math.min(1, (v1[0]*v2[0]+v1[1]*v2[1]) / (Math.hypot(...v1)*Math.hypot(...v2) || 1)))) * 180 / Math.PI; ang.push(Math.round(g)); }
      console.log(d.id, "pkt", n, "->", t.seg.length, "c", t.seg.filter((s: any) => "c" in s).length, "avvik", maksAvvik(r as any).toFixed(3), "vinkler", ang.slice(0, 40).join(","));
    }
  }
}
main();
