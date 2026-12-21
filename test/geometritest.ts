/**
 * analyserFil gir skjaere- og lukemaal (Eirik 21.12.2026: luking etter O/A og
 * antall elementer). Syntetisk fil med kjente maal: et rektangel 100 x 50 med
 * et kvadratisk hull 20 x 20, og et frittstaaende kvadrat 10 x 10 ved siden av.
 * Bredden paa motivet er 130 (rektangelet + 20 luft + kvadratet).
 */
import { PDFDocument, PDFOperator } from "pdf-lib";
import * as fs from "fs";
import { analyserFil, kjorJobb } from "../src/motor";

let feil = 0;
const sjekk = (navn: string, faktisk: number, venter: number, tol = 0.01) => {
  const ok = Math.abs(faktisk - venter) <= tol * Math.max(1, Math.abs(venter));
  console.log(`${ok ? "ok  " : "FEIL"} ${navn}: ${faktisk.toFixed(4)} (venter ${venter.toFixed(4)})`);
  if (!ok) feil++;
};

(async () => {
  const doc = await PDFDocument.create();
  const side = doc.addPage([200, 100]);
  // rektangel 100x50 med hull 20x20 (partallsregel), og kvadrat 10x10
  const ops = [
    "0 0 0 rg",
    "10 10 m 110 10 l 110 60 l 10 60 l h",
    "50 25 m 70 25 l 70 45 l 50 45 l h",
    "f*",
    "130 10 m 140 10 l 140 20 l 130 20 l h f",
  ].join("\n");
  side.pushOperators(PDFOperator.of(ops as any));
  const pdf = new Uint8Array(await doc.save());

  const a = await analyserFil(pdf);
  const g = a.geometri;
  const bredde = 130;
  sjekk("flater", g.flater, 2);
  sjekk("hull", g.hull, 1);
  sjekk("omkrets per bredde", g.omkretsPerBredde, (300 + 80 + 40) / bredde);
  sjekk("areal per bredde^2", g.arealPerBredde2, (5000 - 400 + 100) / (bredde * bredde));
  sjekk("fargens geometri = summen (en farge)", a.farger[0].geometri.omkretsPerBredde, g.omkretsPerBredde);

  // samme maal som kjorJobb: omkrets i mm = omkretsPerBredde x bredde i mm
  for (const breddeMm of [80, 300, 1200]) {
    const r = await kjorJobb({ jobb: "Geometri", linjer: [
      { navn: "Prove", pdf, breddeMm, antall: 1, folier: [{ kode: "751-070", hex: "#000000", breddeMm: 1260 }] }] });
    sjekk(`omkrets ved ${breddeMm} mm`, r.analyse[0].omkretsMm, g.omkretsPerBredde * breddeMm, 0.02);
  }

  // en ekte logo: maalene finnes og er rimelige
  const mf = await analyserFil(new Uint8Array(fs.readFileSync("mf.pdf")));
  console.log(`mf.pdf: omkrets/bredde ${mf.geometri.omkretsPerBredde.toFixed(2)}, flater ${mf.geometri.flater}, hull ${mf.geometri.hull}`);
  if (!(mf.geometri.omkretsPerBredde > 1 && mf.geometri.flater > 0)) { console.log("FEIL mf.pdf mangler maal"); feil++; }

  console.log(feil ? `${feil} feil` : "alt ok");
  process.exit(feil ? 1 : 0);
})();
