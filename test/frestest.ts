// Fresemotoren mot fasiten Innovex (ordre 310278): 4000 mm, PVC hvit 19 mm,
// plater 1560 x 1220. Kjoeres fra test/: npx tsx frestest.ts
import { readFileSync } from "fs";
import { planleggFres, FRES_GEO, harStrek, lesFor } from "../src/fres.ts";
import { byggFresFiler as byggAlle } from "../src/frespdf.ts";
// produksjonsfilene; korrektur og produksjonsskisse proeves for seg nederst
const byggFresFiler = async (...a: Parameters<typeof byggAlle>) => (await byggAlle(...a)).filter((f) => !/_Korrektur_|_Produksjonsskisse_/.test(f.navn));
import { prisFres, STD_SATSER, printRull, avslutningMin, print110100Ut } from "../src/frespris.ts";
import { somPlateskilt, artboard, strekk, planleggSkilt, delPlan } from "../src/fresskilt.ts";
import { PDFDocument as PD, rgb as RGB } from "pdf-lib";
import { arealMp, buffer, diff, avstand, union, bbox, snitt, rekt } from "../src/fresgeo.ts";

async function main() {
let feil = 0;
const sjekk = (ok: boolean, tekst: string) => { console.log(`${ok ? "ok  " : "FEIL"} ${tekst}`); if (!ok) feil++; };
const plate = { kode: "850500", navn: "PVC hvit 19mm", lengde: 1560, bredde: 1220, pass: 3, mmPerS: 60 };
const b = { pdf: new Uint8Array(readFileSync("innovex.pdf")), breddeMm: 4000, plate, ordrenr: "999999", produkt: "Logo", foliekode: "3165-215" };
const t0 = Date.now();
const j = await planleggFres(b);
console.log(`utlegg ${Date.now() - t0} ms`);
sjekk(j.deler.length === 8, `8 objekter (ikon + INNOVEX), fikk ${j.deler.length}`);
sjekk(j.deler.filter((d) => d.print).length === 1, "bare ikonet har print");
sjekk(j.plater.length === 2, `to plater, fikk ${j.plater.length}`);
const siste = j.plater[j.plater.length - 1].plasseringer;
const nAreal = j.deler.filter((d) => !d.print).map((d) => d.areal).sort((a, c) => a - c);
const erN = siste.length === 1 && j.deler.filter((d) => Math.abs(d.areal - j.deler[siste[0].del]?.areal) < 1).length === 2;
sjekk(erN, `plate 2 har bare en N (${siste.map((p) => j.deler[p.del]?.navn).join(",")})`);
// staaende plate (Eirik 04.12.2026): FJERN MEG kan bli flere biter, det meldes (Eirik valgte det framfor dyrere utlegg)
sjekk(j.advarsler.every((a) => /FJERN MEG-feltene/.test(a)), `ingen andre advarsler: ${j.advarsler.join(" | ")}`);
const [tx0, ty0, tx1, ty1] = j.thru!;
// staaende regmerker: som fasiten 1012,7 x 871,6, pluss dobbeltmerket rett under merket nede til hoyre (12 mm)
sjekk(Math.abs(tx1 - tx0 - 1024.7) < 1 && Math.abs(ty1 - ty0 - 871.6) < 1, `thru ${(tx1 - tx0).toFixed(1)} x ${(ty1 - ty0).toFixed(1)} (staaende 1024,7 x 871,6: fasiten + dobbeltmerket under)`);
for (const [i, p] of j.plater.entries()) {
  if (!p.felt) continue;
  sjekk(p.felt.length >= 1, `plate ${i + 1}: FJERN MEG-felt i ${p.felt.length} bit(er)`);
  const op = buffer(buffer(p.felt, -FRES_GEO.feltMin / 2 + 0.02, false), FRES_GEO.feltMin / 2 - 0.02, false);
  const tynt = arealMp(diff(p.felt, op));
  console.log(`info plate ${i + 1}: smale partier i feltet ${tynt.toFixed(2)} mm² (under 5 mm)`);
  // hvit plate har ingen utfallende (Eirik 04.12.2026): feltet maales mot printet
  const d = avstand(p.felt, j.gruppe!);
  sjekk(d >= FRES_GEO.feltTilBleed - 0.05, `plate ${i + 1}: feltet ${d.toFixed(2)} mm fra printet`);
  sjekk(!!p.tekst, `plate ${i + 1}: FJERN MEG-tekst ${p.tekstStr?.toFixed(1)} mm`);
}
const filer = await byggFresFiler(b, j);
const navn = filer.map((f) => f.navn);
console.log(navn.join("\n"));
sjekk(navn.includes("999999 Logo Print+kiss+thru 3165-215 1 stk 100%.pdf"), "printfil med fasitnavn");
sjekk(navn.includes("999999 Logo Fres PVC hvit 19mm del 2 av 2 1 stk 100%.pdf"), "fresefil del 2 av 2");
for (const f of filer) {
  const s = new TextDecoder("latin1").decode(f.data);
  sjekk(!/\/Subtype\s*\/Form/.test(s), `${f.navn}: ingen Form XObject`);
}
const pris = prisFres(j, plate, { antall: 1, fals: false });
// ingen egen haandtering i fres; betjeningen (50 % av maskintiden) dekker den (Eirik 27.11.2026)
const h = pris.arbeid.find((a) => a.navn.startsWith("Betjening og håndtering"))!;
sjekk(!pris.arbeid.some((a) => a.navn.startsWith("Håndtering")) && Math.abs(h.min - 0.5 * pris.maskinMin) < 0.01, `betjening og håndtering ${h.min.toFixed(1)} min = 50 % av maskintiden`);
console.log(`maskin ${pris.maskinMin.toFixed(1)} min, arbeid ${pris.arbeidMin.toFixed(1)} min, inn ${pris.innpris.toFixed(0)}, ut ${pris.utpris.toFixed(0)}, DG ${(pris.dg * 100).toFixed(1)} %`);
const falt = prisFres(j, plate, { antall: 1, fals: true });
sjekk(falt.utpris > pris.utpris, `fals gir hoeyere pris (${(falt.utpris - pris.utpris).toFixed(0)} kr)`);
// sarg: sort plate under hvite bokstaver, jobben har print -> alt i samme printoppsett per plate
const sort = { kode: "850900", navn: "PVC sort 19mm", lengde: 3050, bredde: 1220, pass: 3, mmPerS: 60 };
const js = await planleggFres({ ...b, plate: sort, plateFarge: "#1d1d1b" });
sjekk(js.modus === "plateprint", `sort plate med print gir plateprint (${js.modus})`);
sjekk(js.plater.every((p) => p.thru && p.merker.length === 5), "hver plate har printflate og 5 regmerker");
const fs2 = await byggFresFiler({ ...b, plate: sort, plateFarge: "#1d1d1b" }, js);
sjekk(fs2.filter((f) => f.navn.includes("Print+thru")).length === js.plater.length, "én printfil per plate, uten kiss");
sjekk(!fs2.some((f) => /\/Subtype\s*\/Form/.test(new TextDecoder("latin1").decode(f.data))), "ingen Form XObject i sarg-filene");
// sarg uten print: hvite flater paa sort plate -> innfarget folie over platen
const { PDFDocument, rgb } = await import("pdf-lib");
const d = await PDFDocument.create(); const pg = d.addPage([300, 100]);
pg.drawRectangle({ x: 10, y: 10, width: 80, height: 80, color: rgb(1, 1, 1) });
pg.drawRectangle({ x: 150, y: 10, width: 120, height: 60, color: rgb(1, 1, 1) });
const hvit = new Uint8Array(await d.save());
const jf = await planleggFres({ pdf: hvit, breddeMm: 600, plate: sort, ordrenr: "999999", plateFarge: "#1d1d1b" });
sjekk(jf.modus === "folie" && jf.folieFarge === "#FFFFFF", `hvitt uten print paa sort plate gir folie (${jf.modus} ${jf.folieFarge})`);
const pf = prisFres(jf, sort, { antall: 1, fals: false }, { ...STD_SATSER, folieInnprisM2: 100 });
sjekk(pf.linjer.some((l) => l.navn.startsWith("Folie over platen") && l.inn > 0), "folien er med i prisen");
const ff = await byggFresFiler({ pdf: hvit, breddeMm: 600, plate: sort, ordrenr: "999999", plateFarge: "#1d1d1b" }, jf);
sjekk(ff.filter((x) => / Fres /.test(x.navn)).length === 1 && ff[0].navn.includes("+ folie 751-010"), `bare fresefil, med folien i navnet (${ff.map((x) => x.navn).join(" | ")})`);
// flate farger (Informativ: sort tekst, rød prikk) paa hvit plate: innfarget folie, én sone per farge
const d2 = await PDFDocument.create(); const p2 = d2.addPage([400, 100]);
for (let i = 0; i < 6; i++) p2.drawRectangle({ x: 10 + i * 45, y: 10, width: 30, height: 60, color: rgb(0, 0, 0) });
p2.drawCircle({ x: 340, y: 80, size: 12, color: rgb(0.89, 0, 0.17) });
const inf = new Uint8Array(await d2.save());
const hvitPl = { kode: "850500", navn: "PVC hvit 19mm", lengde: 1560, bredde: 1220, pass: 3, mmPerS: 60 };
const ji = await planleggFres({ pdf: inf, breddeMm: 1000, plate: hvitPl, ordrenr: "999999", plateFarge: "#FFFFFF", folieKoder: { "#000000": "751-070" } });
sjekk(ji.modus === "folie" && ji.folieFarger?.length === 2, `flate farger gir innfarget folie, to farger (${ji.modus} ${ji.folieFarger})`);
sjekk(ji.deler.every((x) => !x.print), "ingen print");
const soner = ji.plater.flatMap((p) => p.soner ?? []);
sjekk(soner.length === 2 && soner[0].x1 <= soner[1].x0 + 0.01, `to soner etter hverandre langs platen (${soner.map((z) => `${z.farge} ${z.x0.toFixed(0)}-${z.x1.toFixed(0)}`).join(", ")})`);
for (const p of ji.plater) for (const q of p.plasseringer) {
  const z = p.soner!.find((z2) => z2.farge === ji.deler[q.del].farge)!;
  const [x0, , x1] = bbox(q.geo);
  sjekk(x0 >= z.x0 && x1 <= z.x1, `${ji.deler[q.del].farge} ligger i sin sone`);
}
const fi = await byggFresFiler({ pdf: inf, breddeMm: 1000, plate: hvitPl, ordrenr: "999999", plateFarge: "#FFFFFF", folieKoder: { "#000000": "751-070" } }, ji);
sjekk(fi.filter((x) => / Fres /.test(x.navn)).length === 1 && /\+ folie (751-070 og #|#\S+ og 751-070)/.test(fi[0].navn), `fresefil med begge foliene i navnet (${fi[0].navn})`);
// valgt i skjemaet: print paa flate farger, og folie paa gradientlogoen
const jp = await planleggFres({ pdf: inf, breddeMm: 1000, plate: hvitPl, ordrenr: "999999", plateFarge: "#FFFFFF", overflate: "print" });
sjekk(jp.modus === "gruppe" && jp.deler.every((x) => x.print), `print valgt gir print også på flate farger (${jp.modus})`);
const jg = await planleggFres({ ...b, plateFarge: "#FFFFFF", overflate: "folie" });
sjekk(jg.modus === "folie" && jg.deler.every((x) => !x.print) && jg.advarsler.some((a) => a.includes("flere farger")), `folie valgt på ikonet med flere farger: folie, med melding (${jg.modus})`);
// sort printes, rødt skjæres (Eirik 27.11.2026)
const jm = await planleggFres({ pdf: inf, breddeMm: 1000, plate: hvitPl, ordrenr: "999999", plateFarge: "#FFFFFF", fargeValg: { "#000000": "print", "#E3002B": "folie" }, folieKoder: { "#E3002B": "751-031" } });
sjekk(jm.deler.filter((x) => x.farge === "#000000").every((x) => x.print) && jm.deler.filter((x) => x.farge === "#E3002B").every((x) => !x.print), "sort print, rødt ikke print");
const rs = jm.plater.flatMap((p) => p.soner ?? []);
sjekk(rs.length === 1 && rs[0].farge === "#E3002B", `én foliesone for rødt (${rs.map((z) => z.farge)})`);
for (const pp of jm.plater) {
  const gq = pp.plasseringer.find((q) => q.del < 0);
  if (!gq || !pp.soner?.length) continue;
  const mx = Math.max(...pp.merker.map((m) => m[0]));
  sjekk(pp.soner.every((z) => z.x0 >= mx + FRES_GEO.regR), `foliesonen ligger etter printflaten (${pp.soner.map((z) => z.x0.toFixed(0))} etter ${mx.toFixed(0)})`);
}
const fm = await byggFresFiler({ pdf: inf, breddeMm: 1000, plate: hvitPl, ordrenr: "999999", plateFarge: "#FFFFFF", fargeValg: { "#000000": "print", "#E3002B": "folie" }, folieKoder: { "#E3002B": "751-031" } }, jm);
sjekk(fm.some((f) => f.navn.includes("Print")) && fm.some((f) => f.navn.includes("+ folie 751-031")), `printfil og fresefil med rød folie (${fm.map((f) => f.navn).join(" | ")})`);
// valg per element (Eirik 27.11.2026)
const { lesDeler } = await import("../src/fres.ts");
const Li = await lesDeler(b.pdf, 4000);
sjekk(Li.grupper.length === 2 && Li.grupper.some((g) => g.deler.length === 7), `Innovex: to elementer, ikonet og de hvite bokstavene (${Li.grupper.map((g) => g.navn + ":" + g.deler.length)})`);
const ingen = await planleggFres({ ...b, plateFarge: "#FFFFFF", delValg: {} });
sjekk(!ingen.deler.some((x) => x.print) && !ingen.thru && ingen.plater.every((p) => !p.merker.length), "ingen avhuking: hele skiltet i platens farge, ingen print");
const fi0 = await byggFresFiler({ ...b, plateFarge: "#FFFFFF", delValg: {} }, ingen);
sjekk(fi0.every((f) => f.navn.includes("Fres")), "bare fresefiler");
const alt: Record<number, "print"> = {}; for (const x of Li.deler) alt[x.id] = "print";
const allp = await planleggFres({ ...b, plateFarge: "#FFFFFF", delValg: alt });
sjekk(allp.modus === "plateprint" && allp.deler.every((x) => x.print), `print på alt, også hvitt: printet følger utlegget (${allp.modus})`);
sjekk(allp.plater.every((p) => p.thru && p.merker.length === 5), "printflate og regmerker på hver plate");
const fia = await byggFresFiler({ ...b, plateFarge: "#FFFFFF", delValg: alt }, allp);
sjekk(fia.filter((f) => f.navn.includes("Print+thru")).length === allp.plater.length, `én printfil per plate (${fia.map((f) => f.navn).join(" | ")})`);
// Informativ-typen: sort tekst med rød prikk over en i blir to elementer, ett per farge
const d3 = await PDFDocument.create(); const p3 = d3.addPage([300, 100]);
for (let i = 0; i < 5; i++) p3.drawRectangle({ x: 10 + i * 30, y: 10, width: 20, height: 50, color: rgb(0, 0, 0) });
p3.drawCircle({ x: 20, y: 75, size: 8, color: rgb(0.89, 0, 0.17) });
const Lr = await lesDeler(new Uint8Array(await d3.save()), 600);
sjekk(Lr.grupper.length === 2 && Lr.grupper.some((g) => g.deler.length === 5) && Lr.grupper.some((g) => g.deler.length === 1), `sort tekst og rød prikk er to elementer (${Lr.grupper.map((g) => g.navn + ":" + g.deler.length)})`);
// Fasit: Informativ-logoen hvit med rød prikk, 4000 mm på PVC hvit 19 (Eirik 27.11.2026:
// prikken dukket opp både som eget element og i element 2)
const infH = new Uint8Array(readFileSync("informativ_hvit.pdf"));
const Lh = await lesDeler(infH, 4000);
const fargeAv = (id: number) => Lh.deler.find((x) => x.id === id)!.farge;
const rod = Lh.grupper.find((g) => g.deler.every((id) => fargeAv(id) === "#FF0000"));
const hvitG = Lh.grupper.find((g) => g.deler.every((id) => fargeAv(id) === "#FFFFFF"));
sjekk(Lh.grupper.length === 2 && rod?.deler.length === 1 && hvitG?.deler.length === 11, `Informativ: rød prikk og 11 hvite deler, hver for seg (${Lh.grupper.map((g) => g.navn + ":" + g.deler.length)})`);
const bh = { pdf: infH, breddeMm: 4000, plate, ordrenr: "999999", produkt: "Logo", foliekode: "3165-215", plateFarge: "#FFFFFF" };
const hI = await planleggFres({ ...bh, delValg: {} });
const fhI = await byggFresFiler({ ...bh, delValg: {} }, hI);
sjekk(fhI.every((f) => f.navn.includes("Fres")) && hI.plater.reduce((s, p) => s + p.plasseringer.length, 0) === 12, `Informativ uten valg: bare fres, 12 deler (${fhI.map((f) => f.navn).join(" | ")})`);
const altH: Record<number, "print"> = {}; for (const x of Lh.deler) altH[x.id] = "print";
const hP = await planleggFres({ ...bh, delValg: altH });
const nP = hP.plater.reduce((s, p) => s + p.plasseringer.filter((q) => q.del >= 0).length, 0);
sjekk(hP.modus === "plateprint" && nP === 12, `Informativ print på alt: plateprint, prikken én gang (${hP.modus}, ${nP} plasseringer)`);
const folH: Record<number, string> = {}; for (const x of Lh.deler) folH[x.id] = x.farge === "#FF0000" ? "folie" : "ingen";
const hF = await planleggFres({ ...bh, delValg: folH as any, delFolie: Object.fromEntries(rod!.deler.map((id) => [id, "751-031"])) });
const fhF = await byggFresFiler({ ...bh, delValg: folH as any, delFolie: Object.fromEntries(rod!.deler.map((id) => [id, "751-031"])) }, hF);
sjekk(hF.modus === "folie" && fhF.some((f) => f.navn.includes("+ folie 751-031")) && !fhF.some((f) => f.navn.includes("Print")), `Informativ prikk i folie: ingen print, fresefil med folie (${fhF.map((f) => f.navn).join(" | ")})`);
// fals: eget lag 1 mm utenfor ytterkanten (Eirik 27.11.2026)
const { PDFDocument: PD2, PDFName: PN2 } = await import("pdf-lib");
const ffals = await byggFresFiler({ ...bh, delValg: {}, fals: true } as any, hI);
const fd = await PD2.load(ffals.find((f) => f.navn.includes("Fres"))!.data);
const ocgArr = (fd.catalog.lookup(PN2.of("OCProperties")) as any).lookup(PN2.of("OCGs")).asArray();
const ocgNavn: string[] = ocgArr.map((r: any) => { const o: any = fd.context.lookup(r); const n = o.get(PN2.of("Name")); return n.decodeText ? n.decodeText() : String(n); });
sjekk(ocgNavn.some((n: string) => /Fals/.test(n)), `fresefila har eget lag Fals (${ocgNavn.join(", ")})`);
const { buffer: buf2, bbox: bb2 } = await import("../src/fresgeo.ts");
const q0 = hI.plater[0].plasseringer[0];
const b0 = bb2(q0.geo), b1 = bb2(buf2(q0.geo.map((pg) => [pg[0]]), 1));
sjekk(Math.abs((b1[2] - b1[0]) - (b0[2] - b0[0]) - 2) < 0.05, `falsbanen ligger 1 mm utenfor (${((b1[2] - b1[0]) - (b0[2] - b0[0])).toFixed(2)} mm bredere)`);
const prF = prisFres(hI, plate, { antall: 1, fals: true });
const prU = prisFres(hI, plate, { antall: 1, fals: false });
sjekk(prF.maskinMin > prU.maskinMin, `fals gir mer maskintid (${prU.maskinMin.toFixed(1)} til ${prF.maskinMin.toFixed(1)} min)`);
const ned = prU.linjer.find((l) => l.navn === "Maskintid nedsenking");
sjekk(!!ned && Math.abs((prU.tall.baner + prU.tall.kappBaner) * 10 / 60 - parseFloat(ned!.mengde)) < 0.1, `nedsenking 10 s per bane (${ned?.detalj}, ${ned?.mengde})`);
// flere eksemplarer med print: ett printoppsett med fem regmerker per plate, ikke per logo (Eirik 27.11.2026)
{
  const Lk = await lesDeler(b.pdf, 1000);
  const ik = [...Lk.grupper].sort((a, c) => a.deler.length - c.deler.length)[0];
  const dvk: Record<number, "print" | "ingen"> = {}; for (const d of Lk.deler) dvk[d.id] = ik.deler.includes(d.id) ? "print" : "ingen";
  const jk = await planleggFres({ ...b, breddeMm: 1000, antall: 6, plateFarge: "#FFFFFF", delValg: dvk } as any);
  const fk = await byggFresFiler({ ...b, breddeMm: 1000, antall: 6, plateFarge: "#FFFFFF", delValg: dvk } as any, jk);
  const medPrint = jk.plater.filter((p) => p.merker.length);
  const ikoner = jk.plater.reduce((s2, p) => s2 + p.plasseringer.filter((q) => ik.deler.includes(q.del)).length, 0);
  sjekk(jk.modus === "plateprint" && medPrint.every((p) => p.merker.length === 5) && fk.filter((f) => f.navn.includes("Print")).reduce((s2, f) => s2 + +(f.navn.match(/ (\d+) stk/)?.[1] ?? 0), 0) === medPrint.length && ikoner === 6,
    `6 stk med printet ikon: ${medPrint.length} printfil(er) med 5 regmerker hver, ${ikoner} ikoner (${jk.modus})`);
}
// flere stk: et sett kjoeres flere ganger med antall i filnavnet (Eirik 27.11.2026)
{
  const js = await planleggFres({ ...b, antall: 4, plateFarge: "#FFFFFF", delValg: {} } as any);
  const fs2 = await byggFresFiler({ ...b, antall: 4, plateFarge: "#FFFFFF", delValg: {} } as any, js);
  const stk = fs2.reduce((s2, f) => s2 + +(f.navn.match(/ (\d+) stk/)?.[1] ?? 0), 0);
  sjekk(stk === js.plater.length && fs2.length < js.plater.length + 1, `Innovex 4000 x 4 uten print: ${js.plater.length} plater i ${fs2.length} filer (${js.sett ? `sett på ${js.sett.k} x ${js.sett.ganger}` : "samlet"})`);
  sjekk(js.plater.reduce((s2, p) => s2 + p.plasseringer.length, 0) === 4 * js.deler.length, "aldri flere logoer enn bestilt");
}
// lange elementer skjoetes naar det sparer mer enn grensen (Eirik 27.11.2026): Martine Finsaas 2000 mm
{
  const mf = new Uint8Array(readFileSync("mf.pdf"));
  const Lm = await lesDeler(mf, 2000); const dvm: Record<number, "print"> = {}; for (const d of Lm.deler) dvm[d.id] = "print";
  const jm2 = await planleggFres({ ...b, pdf: mf, breddeMm: 2000, plateFarge: "#FFFFFF", delValg: dvm } as any);
  sjekk(!!jm2.skjot?.length && jm2.skjot[0].stykker === 2 && jm2.skjot[0].sparerKr > 300 && jm2.plater.length === 1, `MARTINE skjøtt i 2, sparer ${jm2.skjot?.[0]?.sparerKr} kr, ${jm2.plater.length} plate`);
  sjekk(jm2.plater[0].plasseringer.every((q) => q.vinkel % 90 === 0), `alle stykker ligger rett (${jm2.plater[0].plasseringer.map((q) => q.vinkel)})`);
  const jm3 = await planleggFres({ ...b, pdf: mf, breddeMm: 2000, plateFarge: "#FFFFFF", delValg: dvm, satser: { skjotGrenseKr: 100000 } } as any);
  sjekk(!jm3.skjot, "med høy grense blir elementet stående helt");
  // stykkene slaas opp paa id, ikke plass i lista: bare MARTINE printes, FINSAAS ikke
  const dvx: Record<number, "print" | "ingen"> = { 0: "print", 1: "ingen" };
  const jx = await planleggFres({ ...b, pdf: mf, breddeMm: 2000, plateFarge: "#FFFFFF", delValg: dvx } as any);
  const fin = jx.plater.flatMap((p) => p.plasseringer.filter((q) => q.del === 1).map((q) => ({ p, q })));
  const utenfor = fin.every(({ p, q }) => !p.thru || (() => { const [a0, b0, a1, b1] = bbox(q.geo), [t0, u0, t1, u1] = p.thru!; return a1 <= t0 || a0 >= t1 || b1 <= u0 || b0 >= u1; })());
  sjekk(!!jx.skjot?.length && jx.deler.filter((d) => d.print).length === 2 && utenfor, `bare de skjøtte MARTINE-stykkene printes, FINSÅS ligger utenfor printflaten (${jx.deler.filter((d) => d.print).map((d) => d.id)})`);
}
// rett kapp paa tvers naar resten er over 400 mm (Eirik 27.11.2026)
{
  const jk2 = await planleggFres({ ...b, plateFarge: "#FFFFFF", delValg: {} } as any);
  const p2 = jk2.plater[jk2.plater.length - 1];
  const maxX = Math.max(...p2.plasseringer.map((q) => bbox(q.geo)[2]));
  sjekk(!!p2.kapp && p2.kapp.x >= maxX + FRES_GEO.klaring - 0.01 && b.plate.lengde - p2.kapp.x > 400, `kapp på siste plate ved ${p2.kapp?.x.toFixed(0)} mm, rest ${(b.plate.lengde - (p2.kapp?.x ?? 0)).toFixed(0)} mm`);
  sjekk(!jk2.plater[0].kapp || b.plate.lengde - jk2.plater[0].kapp.x > 400, "ingen kapp når resten er 400 mm eller mindre");
}
// ingen biblioteksfeil (Eirik 27.11.2026: «Unable to find segment ... in SweepLine tree» paa Innovex 1500 x 20, alt print, PVC sort 19)
{
  const { clipperOp, CLIP, diff: df2, union: un2, snitt: sn2, rekt: rk2, sirkel: si2, arealMp: am2 } = await import("../src/fresgeo.ts");
  const h2 = df2(rk2(0, 0, 20, 20), rk2(5, 5, 15, 15)), c2 = si2(10, 10, 7);
  sjekk([[un2(h2, c2), clipperOp(CLIP.union, [h2, c2], [])], [df2(h2, c2), clipperOp(CLIP.diff, [h2], [c2])], [sn2(h2, c2), clipperOp(CLIP.snitt, [h2], [c2])]].every(([x, y]) => Math.abs(am2(x) - am2(y)) < 0.01), "reserven i clipper-lib gir samme areal som polygon-clipping");
  const pls = { ...plate, kode: "850900", navn: "PVC sort 19mm" };
  const Ls = await lesDeler(b.pdf, 1500); const dvs: Record<number, "print"> = {}; for (const d of Ls.deler) dvs[d.id] = "print";
  let ok = true, melding = "";
  try { const js = await planleggFres({ ...b, breddeMm: 1500, plate: pls, antall: 20, plateFarge: "#1d1d1b", delValg: dvs } as any); await byggFresFiler({ ...b, breddeMm: 1500, plate: pls, antall: 20, plateFarge: "#1d1d1b", delValg: dvs } as any, js); }
  catch (e: any) { ok = false; melding = String(e.message).slice(0, 80); }
  sjekk(ok, `Innovex 1500 x 20, alt print, PVC sort 19: filer uten feil ${melding}`);
}
// klippebaner og bilder (Naerbutikken 500 x 20, alt print, Eirik 27.11.2026): gradienttrinn klippet til ellipsen
{
  const pn = new Uint8Array(readFileSync("naerbutikken.pdf"));
  const Ln = await lesDeler(pn, 500);
  const an = Ln.deler.reduce((s, d) => s + arealMp(d.geo), 0), bn = bbox(Ln.deler.flatMap((d) => d.geo));
  sjekk(Ln.deler.length === 1 && Math.abs(an - Math.PI * 250 * 129.8) < 0.01 * an && bn[2] - bn[0] > 499 && bn[3] - bn[1] < 262, `Nærbutikken er én ellipse 500 x ${(bn[3] - bn[1]).toFixed(0)} mm (${Ln.deler.length} deler, ${an.toFixed(0)} mm²)`);
  const dn: Record<number, "print"> = {}; for (const d of Ln.deler) dn[d.id] = "print";
  const bnb = { ...b, pdf: pn, breddeMm: 500, antall: 20, plateFarge: "#FFFFFF", delValg: dn } as any;
  let okn = true, mn = ""; const t0 = Date.now();
  try { const jn = await planleggFres(bnb); await byggFresFiler(bnb, jn); sjekk(jn.plater.length === 2, `Nærbutikken 500 x 20: ${jn.plater.length} plater, ${((Date.now() - t0) / 1000).toFixed(1)} s`); }
  catch (e: any) { okn = false; mn = String(e.message).slice(0, 80); }
  sjekk(okn, `Nærbutikken 500 x 20 gir filer ${mn}`);
}
// element med flere farger (Byggoppdrag, Eirik 27.11.2026): eget element, og innfarget folie lagvis som i folie-motoren
{
  const pb = new Uint8Array(readFileSync("byggoppdrag.pdf"));
  // i 3000 mm: i 1000 mm er glippene mellom rutene under klaringen, og da er de ett element
  const Lb = await lesDeler(pb, 3000);
  const gb = Lb.grupper;
  const fler = Lb.deler.filter((d) => d.flerfarget);
  sjekk(gb.length === 5 && fler.every((d) => gb.some((g) => g.deler.length === 1 && g.deler[0] === d.id)), `Byggoppdrag: ${gb.length} elementer, de tre rutene hver for seg`);
  sjekk(fler.length === 3 && fler.every((d) => d.bunn === "#000000"), `ytterkanten er sort på alle tre rutene (${fler.map((d) => d.bunn)})`);
  const kode: Record<string, string> = { "#000000": "751-070", "#101820": "751-570", "#2A5135": "751-068", "#D1D0CE": "751-072", "#E1261C": "751-031" };
  const dv: Record<number, "folie"> = {}, df: Record<number, string> = {}, dl: Record<number, Record<string, string>> = {};
  for (const d of Lb.deler) { dv[d.id] = "folie"; df[d.id] = kode[d.bunn!]; if (d.flerfarget) { dl[d.id] = {}; for (const f of d.farger!) dl[d.id][f.hex] = kode[f.hex]; } }
  const bb = { ...b, pdf: pb, breddeMm: 3000, antall: 1, plateFarge: "#FFFFFF", delValg: dv, delFolie: df, delLagFolie: dl } as any;
  const jb = await planleggFres(bb);
  const fb = await byggFresFiler(bb, jb);
  const lagNavn = (jb.lag?.filer ?? []).map((f) => f.navn.replace("999999 Logo ", ""));
  sjekk(lagNavn.length >= 3 && lagNavn.some((n) => n.startsWith("Kiss+thru 751-072")) && lagNavn.some((n) => n.startsWith("Kiss 751-068")) && !lagNavn.some((n) => /751-070/.test(n)), `lagvis oppå: ${lagNavn.join(", ")}`);
  sjekk(fb.some((f) => / Fres .*\+ folie .*751-070/.test(f.navn)), `fresefila har sort over platen: ${fb.map((f) => f.navn).join(" | ")}`);
  const pr = prisFres(jb, b.plate, { antall: 1, fals: false }, { ...STD_SATSER, folieInnprisM2: 72.78 });
  sjekk(pr.linjer.some((l) => l.navn.startsWith("Folie oppå, lagvis") && l.inn > 0) && pr.arbeid.some((a) => a.navn.startsWith("Folie oppå")), "folie oppå er priset (folie og arbeid)");
  // 6200 mm (11.12.2026): polygon-clipping mistet tellingen på den skjøtte B-ruta to ganger, og jobben stoppet.
  // Nå tar clipper-lib over når polygon-clipping kaster (pcRobust).
  const L6 = await lesDeler(pb, 6200); const dv6: any = {}, df6: any = {}, dl6: any = {};
  for (const d of L6.deler) { dv6[d.id] = "folie"; df6[d.id] = kode[d.bunn!]; if (d.flerfarget) { dl6[d.id] = {}; for (const f of d.farger!) dl6[d.id][f.hex] = kode[f.hex]; } }
  let ok6 = true, m6 = "";
  try { const j6 = await planleggFres({ ...b, pdf: pb, breddeMm: 6200, antall: 1, plateFarge: "#FFFFFF", delValg: dv6, delFolie: df6, delLagFolie: dl6 } as any); ok6 = (j6.lag?.filer.length ?? 0) >= 2; m6 = (j6.lag?.filer ?? []).map((f) => f.navn.replace("999999 Logo ", "")).join(", "); }
  catch (e: any) { ok6 = false; m6 = String(e.message).slice(0, 100); }
  sjekk(ok6, `Byggoppdrag 6200 mm stopper ikke: ${m6}`);
}
// korrektur og produksjonsskisse i filpakken (Eirik 27.11.2026)
{
  const jk = await planleggFres({ ...b, plateFarge: "#FFFFFF" } as any);
  const fk = await byggAlle({ ...b, plateFarge: "#FFFFFF" } as any, jk);
  const kor = fk.find((f) => f.navn === "999999_Korrektur_Logo_rev1.pdf"), ps = fk.find((f) => f.navn === "999999_Produksjonsskisse_Logo.pdf");
  const { PDFDocument: PD } = await import("pdf-lib");
  const sk = ps ? (await PD.load(ps.data)).getPage(0).getSize() : null, ko = kor ? (await PD.load(kor.data)).getPage(0).getSize() : null;
  sjekk(!!ko && Math.abs(ko.width - 595.3) < 1 && !!sk && Math.abs(sk.width - 2526) < 1, `korrektur A4 og produksjonsskisse 3 x A4 liggende (${ko?.width.toFixed(0)}, ${sk?.width.toFixed(0)})`);
}
// foliefeltet: maal og plassering, ingen bit av feil farge (Eirik 27.11.2026, Informativ 500 x 20 med rød prikk i 751-027)
{
  const pi = new Uint8Array(readFileSync("informativ_hvit.pdf"));
  const Lf = await lesDeler(pi, 500); const dv: Record<number, "folie" | "ingen"> = {}, df: Record<number, string> = {};
  for (const d of Lf.deler) { if (d.farge.toUpperCase() !== "#FFFFFF") { dv[d.id] = "folie"; df[d.id] = "751-027"; } else dv[d.id] = "ingen"; }
  const jf = await planleggFres({ ...b, pdf: pi, breddeMm: 500, antall: 20, plateFarge: "#FFFFFF", delValg: dv, delFolie: df } as any);
  let ok = true, min = Infinity;
  for (const p of jf.plater) for (const z of p.soner ?? []) {
    const r = [[[[z.x0, z.y0], [z.x1, z.y0], [z.x1, z.y1], [z.x0, z.y1], [z.x0, z.y0]]]] as any;
    for (const q of p.plasseringer) {
      const [a0, b0, a1, b1] = bbox(q.geo);
      if (dv[q.del] === "folie") { if (!(a0 >= z.x0 + 4.9 || z.x0 === 0) || !(a1 <= z.x1 - 4.9) || !(b0 >= z.y0 + 4.9 || z.y0 === 0) || !(b1 <= z.y1 - 4.9 || z.y1 === b.plate.bredde)) ok = false; }
      else min = Math.min(min, avstand(q.geo, r, 50));
    }
  }
  sjekk(ok && min >= FRES_GEO.folieSikker - 0.5, `foliefeltet dekker de røde med minst 5 mm, nærmeste hvite er ${min.toFixed(1)} mm unna`);
}
// print som platekapp (Eirik 27.11.2026): ingen minstedebitering, brukt lengde x brukt bredde
{
  const r = printRull([[640, 410]], 1300);
  sjekk(r.some((x) => x.lengde === 410 && x.bredde === 640) && r.some((x) => x.lengde === 640 && x.bredde === 410), `ett skilt: begge retninger proeves (${JSON.stringify(r)})`);
  const r4 = printRull(Array.from({ length: 4 }, () => [640, 410] as [number, number]), 1300);
  sjekk(r4.some((x) => x.bredde <= 1300 && x.lengde === 820), `fire skilt: to og to i bredden, 820 mm lengde (${JSON.stringify(r4)})`);
  sjekk(STD_SATSER.printMinM2 === 0, "ingen minstedebitering paa print");
}
// plateskilt (Eirik 27.11.2026): artboardet er skiltet, alt paa det printes, platen freses langs artboardet
{
  const d = await PD.create(); const mm = 72 / 25.4; const pg = d.addPage([400 * mm, 300 * mm]);
  pg.drawRectangle({ x: -10 * mm, y: 0, width: 420 * mm, height: 60 * mm, color: RGB(0.8, 0.1, 0.1) });
  pg.drawCircle({ x: 200 * mm, y: 180 * mm, size: 60 * mm, color: RGB(0.1, 0.2, 0.7) });
  const org = await d.save();
  const a = await artboard(org);
  sjekk(Math.abs(a.breddeMm - 400) < 0.1 && Math.abs(a.hoydeMm - 300) < 0.1, `artboardet er 400 x 300 mm (${a.breddeMm.toFixed(1)} x ${a.hoydeMm.toFixed(1)})`);
  const pdfS = await somPlateskilt(org);
  const plS = { kode: "851500", navn: "Vikubond hvit 3mm", lengde: 2000, bredde: 1000, pass: 1, mmPerS: 60 };
  const bS = { pdf: pdfS, breddeMm: 400, plate: plS, ordrenr: "999999", produkt: "Skilt", antall: 3, plateFarge: "#FFFFFF", plateskilt: true, delValg: { 0: "print" as const } };
  const jS = await planleggFres(bS);
  const d0 = jS.deler[0];
  const [x0, y0, x1, y1] = bbox(d0.geo);
  sjekk(jS.deler.length === 1 && d0.hull === 0, `plateskiltet er ett element uten hull (${jS.deler.length}, ${d0.hull} hull)`);
  sjekk(Math.abs(x1 - x0 - 400) < 0.5 && Math.abs(y1 - y0 - 300) < 0.5, `fresebanen er artboardet: ${(x1 - x0).toFixed(1)} x ${(y1 - y0).toFixed(1)} mm`);
  sjekk(jS.plater.reduce((n, p) => n + p.plasseringer.length, 0) === 3, "tre skilt lagt ut");
  sjekk(jS.advarsler.every((t) => !/levende tekst/.test(t)), "ingen melding om levende tekst paa plateskilt");
  // ulåste proporsjoner: 400 x 300 strukket til 400 x 150
  const jT = await planleggFres({ ...bS, pdf: await strekk(pdfS, 0.5), antall: 1 });
  const [u0, v0, u1, v1] = bbox(jT.deler[0].geo);
  sjekk(Math.abs(u1 - u0 - 400) < 0.5 && Math.abs(v1 - v0 - 150) < 0.5, `strukket til 400 x 150: ${(u1 - u0).toFixed(1)} x ${(v1 - v0).toFixed(1)} mm`);
  const fS = await byggFresFiler(bS, jS);
  sjekk(fS.some((f) => /Print\+thru/.test(f.navn)) && fS.some((f) => / Fres /.test(f.navn)), `print- og fresefil: ${fS.map((f) => f.navn).join(" | ")}`);
}
// tre veier for plateskilt (Eirik 27.11.2026): hel plate, Summa (kniv) og fres
{
  const mm = 72 / 25.4;
  const lag = async (w: number, h: number, r: number | "pil") => {
    const d = await PD.create(); const p = d.addPage([w * mm, h * mm]); const W = w * mm, H = h * mm;
    if (r === "pil") p.drawSvgPath(`M0,0 L${W},0 L${W},${H} L${W / 2},${H / 2} L0,${H} Z`, { x: 0, y: H, color: RGB(0.8, 0.1, 0.1) });
    else if (r === 0) return somPlateskilt(await (async () => { p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: RGB(0.9, 0.8, 0.1) }); return d.save(); })());
    else { const k = r * mm; p.drawSvgPath(`M${k},0 H${W - k} A${k},${k} 0 0 1 ${W},${k} V${H - k} A${k},${k} 0 0 1 ${W - k},${H} H${k} A${k},${k} 0 0 1 0,${H - k} V${k} A${k},${k} 0 0 1 ${k},0 Z`, { x: 0, y: H, color: RGB(0.2, 0.6, 0.2) }); }
    return d.save();
  };
  const pl = (kode: string, navn: string, L: number, B: number) => ({ kode, navn, lengde: L, bredde: B, pass: 1, mmPerS: 70 });
  const P3 = pl("850200", "PVC hvit 3mm", 2440, 1220), P5 = pl("850300", "PVC hvit 5mm", 2440, 1220), VB = pl("851500", "Vikubond hvit 3mm", 2000, 1000), MG = pl("850100", "Magnet", 10000, 1070);
  const vei = async (pdf: Uint8Array, w: number, plate: any, n = 1) => (await planleggSkilt({ pdf, breddeMm: w, plate, ordrenr: "999999", produkt: "Skilt", antall: n, plateFarge: "#FFFFFF", plateskilt: true, delValg: { 0: "print" } } as any));
  const j1 = await vei(await lag(500, 300, 0), 500, P3, 5);
  sjekk(j1.vei === "summa" && j1.plater.reduce((a, p) => a + p.plasseringer.length, 0) === 5, `rektangel i PVC 3 mm: Summa, 5 stk (${j1.vei})`);
  sjekk((await vei(await lag(500, 300, 10), 500, P3)).vei === "summa", "R10 i PVC 3 mm: Summa");
  sjekk((await vei(await lag(500, 300, 5), 500, P3)).vei === "summa", "R5 i PVC 3 mm: Summa (minste radius)");
  sjekk((await vei(await lag(500, 300, 2), 500, P3)).vei === "fres", "R2 i PVC 3 mm: fres");
  sjekk((await vei(await lag(500, 300, 10), 500, P5)).vei === "fres", "R10 i PVC 5 mm: fres (bare rette linjer på kniv)");
  sjekk((await vei(await lag(500, 300, 0), 500, P5)).vei === "summa", "rektangel i PVC 5 mm: Summa");
  sjekk((await vei(await lag(500, 300, "pil"), 500, P3)).vei === "fres", "konkav form i PVC 3 mm: fres");
  sjekk((await vei(await lag(500, 300, 0), 500, VB)).vei === "fres", "Vikubond: fres");
  sjekk((await vei(await lag(400, 300, "pil"), 400, MG)).vei === "summa", "magnet: alltid kniv");
  const jh = await vei(await lag(2440, 1220, 0), 2440, P3, 2);
  sjekk(jh.vei === "helplate" && jh.plater.length === 2, `2440 x 1220 i PVC 3 mm: hel plate, 2 plater (${jh.vei})`);
  const bh = { pdf: await lag(500, 300, 10), breddeMm: 500, plate: P3, ordrenr: "999999", produkt: "Skilt", antall: 3, plateskilt: true, delValg: { 0: "print" } } as any;
  const fh = await byggAlle(bh, await planleggSkilt(bh));
  sjekk(fh.some((f) => f.navn === "999999 Skilt Print+thru 3165-215 3 stk 100%.pdf") && !fh.some((f) => / Fres /.test(f.navn)), `Summa: én printfil med antall, ingen fresefil (${fh.map((f) => f.navn).join(" | ")})`);
  const pr = prisFres(j1, { pass: 1, mmPerS: 70, bredde: 1220 }, { antall: 5, fals: false });
  sjekk(pr.linjer.some((l) => l.navn === "Maskintid Summa") && !pr.linjer.some((l) => /fres/i.test(l.navn)), "Summa-pris: ingen freselinjer");
}
// avrunding, hull og bukk paa plateskilt (Eirik 27.11.2026)
{
  const mm = 72 / 25.4;
  const d = await PD.create(); const pg = d.addPage([500 * mm, 300 * mm]);
  pg.drawRectangle({ x: 0, y: 0, width: 500 * mm, height: 300 * mm, color: RGB(0.9, 0.8, 0.1) });
  const pdfF = await somPlateskilt(await d.save());
  const pl = (kode: string, navn: string, L: number, B: number) => ({ kode, navn, lengde: L, bredde: B, pass: 1, mmPerS: 60 });
  const kj = (plate: any, f: any) => planleggSkilt({ pdf: pdfF, breddeMm: 500, plate, ordrenr: "999999", produkt: "Skilt", antall: 2, plateskilt: true, delValg: { 0: "print" }, skiltForm: f } as any);
  const P3 = pl("850200", "PVC hvit 3mm", 2440, 1220), P5 = pl("850300", "PVC hvit 5mm", 2440, 1220), AL = pl("851100", "Aluminium hvit 2mm", 2000, 1000);
  sjekk((await kj(P3, { radius: 10 })).vei === "summa", "R10 i PVC 3 mm: Summa");
  sjekk((await kj(P5, { radius: 10 })).vei === "fres", "R10 i PVC 5 mm: fres");
  const jh = await kj(P3, { hull: { antall: 4, type: "skrue" } });
  sjekk(jh.vei === "summa" && jh.borr?.length === 4 && jh.deler[0].geo[0].length === 1, `4 hull i PVC 3 mm: Summa med 4 borremerker, ingen hull i knivlinjen`);
  const ja = await kj(AL, { radius: 10, hull: { antall: 4, type: "avstand" }, bukk: { antall: 2, akse: "topp-bunn", mm: 25 } });
  sjekk(ja.vei === "fres" && ja.deler[0].geo[0].length === 5, `alu med 4 hull og bukk: fres, hullene freses (${ja.deler[0].geo[0].length - 1} hull)`);
  const [ax0, , ax1] = bbox(ja.deler[0].geo);
  sjekk(Math.abs(ax1 - ax0 - 500) < 0.5, "innhukene endrer ikke skiltets mål");
  const prA = prisFres(ja, { pass: 1, mmPerS: 60, bredde: 1000 }, { antall: 2, fals: false });
  sjekk(prA.arbeid.some((a) => /Bukking/.test(a.navn)), "bukking er priset");
  let feilet = false; try { await kj(P3, { bukk: { antall: 1, akse: "topp-bunn", mm: 25 } }); } catch { feilet = true; }
  sjekk(feilet, "bukk på PVC avvises (bare aluminium)");
}
// delt plateskilt og klipp (Eirik 27.11.2026): 3000 x 1000 = 2000 + 1000, 3000 x 300 = 1500 + 1500
{
  const mm = 72 / 25.4;
  const lagR = async (w: number, h: number) => { const d = await PD.create(); const p = d.addPage([w * mm, h * mm]); p.drawRectangle({ x: 0, y: 0, width: w * mm, height: h * mm, color: RGB(0.2, 0.3, 0.8) }); return somPlateskilt(await d.save()); };
  const VB = { kode: "851500", navn: "Vikubond hvit 3mm", lengde: 2000, bredde: 1000, pass: 1, mmPerS: 70 };
  sjekk(JSON.stringify(delPlan(3000, 1000, 2000, 1000)) === JSON.stringify({ xs: [2000, 1000], ys: [1000] }), "delPlan 3000 x 1000: 2000 + 1000");
  sjekk(JSON.stringify(delPlan(3000, 300, 2000, 1000)) === JSON.stringify({ xs: [1500, 1500], ys: [300] }), "delPlan 3000 x 300: 1500 + 1500");
  sjekk(JSON.stringify(delPlan(1000, 3000, 2000, 1000)) === JSON.stringify({ xs: [1000], ys: [2000, 1000] }), `delPlan på høykant deler i høyden (${JSON.stringify(delPlan(1000, 3000, 2000, 1000))})`);
  sjekk(delPlan(2000, 1000, 2000, 1000) === null && delPlan(1500, 300, 2000, 1000) === null, "delPlan: får plass, ingen deling");
  const vei = async (w: number, h: number, n: number, f?: any) => planleggSkilt({ pdf: await lagR(w, h), breddeMm: w, plate: VB, ordrenr: "999999", produkt: "Skilt", antall: n, plateFarge: "#FFFFFF", plateskilt: true, delValg: { 0: "print" }, skiltForm: f } as any);
  const j1 = await vei(3000, 1000, 10);
  sjekk(!!j1.delt && j1.delt.deler.length === 2 && j1.plater.length === 15, `3000 x 1000, 10 stk: 2 deler og 15 plater (${j1.plater.length})`);
  sjekk(j1.delt!.deler[0].j.vei === "helplate" && !j1.delt!.deler[0].j.klipp && !!j1.delt!.deler[1].j.klipp, "del A hel plate, del B klippes");
  const pr1 = prisFres(j1, VB, { antall: 10, fals: false });
  sjekk(pr1.linjer.filter((l) => /Oppstart print/.test(l.navn)).length === 1 && pr1.arbeid.filter((a) => /Avslutning/.test(a.navn)).length === 1, "oppstart print og avslutning bare én gang");
  sjekk(pr1.arbeid.some((a) => /Klipping/.test(a.navn)) && pr1.utpris > 0, "klippingen er priset");
  const f1 = await byggAlle({ pdf: await lagR(3000, 1000), breddeMm: 3000, plate: VB, ordrenr: "999999", produkt: "Skilt", antall: 10, plateskilt: true, delValg: { 0: "print" } } as any, j1);
  sjekk(f1.filter((f) => /Print\+thru/.test(f.navn)).length === 2 && f1.filter((f) => /_Korrektur_/.test(f.navn)).length === 1, `én printfil per del og én korrektur (${f1.map((f) => f.navn).join(" | ")})`);
  const j2 = await vei(3000, 300, 4, { radius: 20 });
  sjekk(j2.delt!.deler.every((x) => x.j.vei === "fres"), "3000 x 300 i Vikubond: begge delene freses");
  const hj = j2.delt!.deler.map((x) => x.b.skiltForm!.hjorner!.join(","));
  sjekk(hj[0] === "false,false,true,true" && hj[1] === "true,true,false,false", `bare ytterhjørnene rundes (${hj.join(" / ")})`);
  const j3 = await vei(1000, 1000, 3);
  sjekk(j3.vei === "helplate" && j3.klipp?.kutt === 2 && j3.plater.length === 2, `1000 x 1000 i Vikubond: klippes, 2 plater (${j3.vei}, ${j3.klipp?.kutt} kutt)`);
  const j4 = await vei(1000, 1000, 1, { radius: 20 });
  sjekk(j4.avrundHaand === 4 && prisFres(j4, VB, { antall: 1, fals: false }).arbeid.some((a) => /Avrunding av hjørner for hånd/.test(a.navn)), "klippet skilt med avrunding: hjørnene rundes for hånd og prises");
  const j5 = await vei(3000, 1000, 2, { radius: 20, hull: { antall: 6, type: "skrue" } });
  const hp = j5.delt!.deler.map((x) => x.b.skiltForm!.hullPos!.length), ah = j5.delt!.deler.map((x) => x.j.avrundHaand);
  sjekk(hp[0] === 4 && hp[1] === 2 && ah[0] === 2 && ah[1] === 2, `3000 x 1000, 6 hull og R20: hullene fordeles på delene (${hp}), ytterhjørnene rundes for hånd (${ah})`);
  const j6 = await vei(3000, 300, 1, { hull: { antall: 2, type: "skrue" } });
  sjekk(j6.advarsler.some((a) => /kan ikke festes alene/.test(a)), "del med færre enn 2 hull meldes");
  let bf = false; try { await planleggSkilt({ pdf: await lagR(3000, 1000), breddeMm: 3000, plate: { ...VB, kode: "851100", navn: "Aluminium hvit 2mm" }, ordrenr: "1", produkt: "Skilt", antall: 1, plateskilt: true, delValg: { 0: "print" }, skiltForm: { bukk: { antall: 1, akse: "topp-bunn", mm: 25 } } } as any); } catch (e: any) { bf = /delte skilt/.test(e.message); }
  sjekk(bf, "bukk på delt skilt avvises med forklaring");
  // DG-trapp for plateskilt (Eirik 28.11.2026): 45 / 35 / 32 % på innpris etter total m²
  const VB3 = { ...VB, lengde: 3000, bredde: 1000 };
  const dgv = async (n: number) => { const jj = await planleggSkilt({ pdf: await lagR(3000, 1000), breddeMm: 3000, plate: VB3, ordrenr: "1", produkt: "Skilt", antall: n, plateskilt: true, delValg: { 0: "print" } } as any); const r = prisFres(jj, VB3, { antall: n, fals: false }); return [Math.round((r.dgMaal?.dg ?? 0) * 1000) / 1000, r.dg >= -1e-9, Math.abs(r.linjer.reduce((a, l) => a + l.ut, 0) - r.utpris) < 0.01]; };
  const d10 = await dgv(10), d50 = await dgv(50), d100 = await dgv(100);
  sjekk(d10[0] === 0.64 && d50[0] === 0.58 && d100[0] === 0.57 && [d10, d50, d100].every((x) => x[1] && x[2]), `DG-trapp 64/58/57 % på innpris ved 30, 150 og 300 m² (${d10[0]}, ${d50[0]}, ${d100[0]})`);
  const gl = prisFres(await planleggSkilt({ pdf: await lagR(3000, 1000), breddeMm: 3000, plate: VB3, ordrenr: "1", produkt: "Skilt", antall: 100, plateskilt: true, delValg: { 0: "print" } } as any), VB3, { antall: 100, fals: false }, { ...STD_SATSER, dgPlate3: 0.2 });
  sjekk(gl.dgMaal!.gulv === true && Math.abs(gl.dg) < 1e-9, "gulvet: DG med overhead blir aldri negativ");
  {
    const a = [1, 10, 20, 100].map(n => avslutningMin(STD_SATSER, n));
    const u = [0.5, 3, 60].map(m => print110100Ut(m, 100, STD_SATSER).kr.toFixed(0));
    sjekk(u.join(",") === "360,482,343", `print-utpris som 110100: trapp 308,2/452,2/287,2 % x materialmultiplikator 0,845 (${u.join(",")})`);
    sjekk(a.join(",") === "5.5,10,15,15", `avslutning 5 min fast + 0,5 per skilt, tak 15 (${a.join(",")})`);
  }
}

// omriss (bare strek) er fresebane, ikke tynn flate: Innovex 310562 har INNOVEX tegnet som cyan omriss (Eirik 01.12.2026)
{
  const pdfS = new Uint8Array(readFileSync("310562.pdf"));
  sjekk(await harStrek(pdfS) && !(await harStrek(new Uint8Array(readFileSync("innovex.pdf")))), "strek: 310562 har strek, innovex.pdf ikke");
  const Ls: any = await lesFor({ pdf: pdfS, breddeMm: 6200, plate } as any);
  const bokst = Ls.deler.filter((d: any) => !d.flerfarget);
  sjekk(Ls.deler.length === 8 && bokst.length === 7, `omriss: ikon + 7 bokstaver (fikk ${Ls.deler.length}, ${bokst.length} bokstaver)`);
  sjekk(bokst.every((d: any) => !d.farget), "omriss: bokstavene har platens farge (ikke print)");
  sjekk(bokst.filter((d: any) => d.hull === 1).length === 1, "omriss: punsen i O er hull, ikke eget objekt");
  sjekk(Math.abs(Ls.halvStrekMm - 2.04) < 0.1, `omriss: halv strek ${Ls.halvStrekMm.toFixed(2)} mm`);
  // printplater med hvite elementer innenfor printflaten faar FJERN MEG-felt (plateprint)
  const dv = Object.fromEntries(Ls.deler.map((d: any) => [d.id, d.flerfarget ? "print" : "ingen"]));
  const js: any = await planleggFres({ pdf: pdfS, breddeMm: 6200, plate, ordrenr: "999999", produkt: "Logo", foliekode: "3165-215M", delValg: dv } as any);
  sjekk(!js.advarsler.some((a: string) => /strek/i.test(a)), "omriss: ingen strek-melding når omrisset er lest");
  for (const [i, p] of js.plater.entries()) {
    if (!p.thru) continue;
    const inne = p.plasseringer.filter((q: any) => q.del >= 0 && !js.deler.find((d: any) => d.id === q.del)?.print && snitt(q.geo, rekt(...p.thru)).length).length;
    sjekk(!inne || !!p.felt?.length, `plateprint plate ${i + 1}: ${inne} hvite i printflaten, FJERN MEG-felt ${p.felt?.length ?? 0}`);
  }
  const fl = await byggAlle({ pdf: pdfS, breddeMm: 6200, plate, ordrenr: "999999", produkt: "Logo", foliekode: "3165-215M", delValg: dv } as any, js);
  const pr = fl.find((f) => /Print/.test(f.navn))!;
  sjekk(!!pr && !/[\s\]](S|s)\s/.test(new TextDecoder("latin1").decode(pr.data).replace(/stream[\s\S]*?endstream/g, (m) => m)), "omriss: streken er tatt ut av printet");
}
if (feil) { console.log(`${feil} feil`); process.exit(1); }
console.log("alt ok");
}
main();
