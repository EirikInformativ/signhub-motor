// Fresebanene skal ha færrest mulig punkter (Eirik 02.12.2026, Innovex 310562: «antall punkter bør
// holdes til et minimum»). Buer blir bezierkurver, rette strekk én linje, hjørner står skarpe.
import { readFileSync } from "fs";
import { tilpassRing, maksAvvik } from "../src/kurvetilpass.ts";
import { lesDeler } from "../src/fres.ts";
import { prisSkilt } from "../src/skilt.ts";

let feil = 0;
const sjekk = (b: boolean, t: string) => { console.log(`${b ? "ok  " : "FEIL"} ${t}`); if (!b) feil++; };

async function main() {
  // rektangel: fire linjer
  const rekt: [number, number][] = [[0, 0], [100, 0], [100, 50], [0, 50]];
  sjekk(tilpassRing(rekt).seg.length === 4, "rektangel gir 4 linjer");
  // sirkel r 100 flatet til 256 punkter: noen få kurver
  const sirkel: [number, number][] = Array.from({ length: 256 }, (_, i) => [100 * Math.cos((2 * Math.PI * i) / 256), 100 * Math.sin((2 * Math.PI * i) / 256)]);
  const s = tilpassRing(sirkel);
  sjekk(s.seg.length <= 12 && s.seg.every((g: any) => "c" in g), `sirkel 256 punkter gir ${s.seg.length} kurver`);
  sjekk(maksAvvik(sirkel) < 0.15, `sirkelen avviker ${maksAvvik(sirkel).toFixed(3)} mm`);
  // Innovex ved 6200 mm: O-en og ikonet
  const L: any = await lesDeler(new Uint8Array(readFileSync("310562.pdf")), 6200);
  let foer = 0, etter = 0, verst = 0;
  for (const d of L.deler) for (const p of d.geo) for (const r of p) { foer += r.length; etter += tilpassRing(r).seg.length; verst = Math.max(verst, maksAvvik(r)); }
  sjekk(etter * 3 < foer, `Innovex 6200: ${foer} punkter blir ${etter}`);
  sjekk(verst < 0.3, `største avvik ${verst.toFixed(3)} mm`);
  // hel plate når elementene ikke får plass på den kappede (hvit 19 mm: 2440 x 1220 kappet til 1220 x 1220)
  const kilder = JSON.parse(readFileSync("skiltkilder.json", "utf8"));
  const pl = { varenr: "850500", navn_velger: "PVC Hvit 19 mm", bredde: 2.44, lengde: 1.22, levert_bredde: 1.22, levert_lengde: 1.22, pris_per_m2: 625.92, fres_pass: 3, fres_mm_per_s: 60, fres_fals_mm_per_s: 80 };
  const r6 = await prisSkilt({ type: "utfrest", pdf: new Uint8Array(readFileSync("310562.pdf")), breddeMm: 6200, laast: true, antall: 1, plate: pl as any, print: true, kilder });
  sjekk(r6.ok && r6.plater === 2, `6200 mm på hvit 19: ${r6.plater} hele plater (kappet får ikke plass)`);
  const r1 = await prisSkilt({ type: "utfrest", pdf: new Uint8Array(readFileSync("310562.pdf")), breddeMm: 1000, laast: true, antall: 1, plate: pl as any, print: true, kilder });
  sjekk(r1.ok && r1.plater === 1, "1000 mm på hvit 19: én kappet plate");
  // fila har tegneflate langt større enn det som synes: meldes som usynlige baner (Innovex 02.12.2026)
  const { writeFileSync } = await import("fs");
  const { PDFDocument } = await import("pdf-lib");
  const d = await PDFDocument.load(readFileSync("310562.pdf")); const pg = d.getPage(0); const { width, height } = pg.getMediaBox();
  pg.setMediaBox(0, 0, width * 4, height); pg.setCropBox(0, 0, width * 4, height);
  const ru = await prisSkilt({ type: "utfrest", pdf: await d.save(), breddeMm: 1000, laast: true, antall: 1, plate: pl as any, print: true, kilder });
  sjekk(ru.advarsler.some((a: string) => /tegneflaten/.test(a)), "liten del av tegneflaten synes: advarsel om baner uten fyll eller strek");
  sjekk(!r1.advarsler.some((a: string) => /tegneflaten/.test(a)), "vanlig fil: ingen slik advarsel");
  if (feil) { console.log(`${feil} feil`); process.exit(1); }
  console.log("alt ok");
}
main();
