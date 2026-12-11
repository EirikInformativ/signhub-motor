// Innfarget folie per farge på utfreste skilt (Eirik 04.12.2026): valget farge for farge, komponentvarens pris,
// og folien regnet på 1260-rullen som platekapp. Kjøres fra test/: npx tsx foliefarge.ts
import { readFileSync } from "fs";
import { inflateSync } from "zlib";
import { lesDeler } from "../src/fres.ts";
import { prisSkilt, lagSkiltFiler, skiltFarger, produksjonskode } from "../src/skilt.ts";
(async () => {
  let feil = 0;
  const sjekk = (ok: boolean, t: string) => { console.log(`${ok ? "ok  " : "FEIL"} ${t}`); if (!ok) feil++; };
  const kilder = JSON.parse(readFileSync("skiltkilder.json", "utf8"));
  const pdf = new Uint8Array(readFileSync("310562.pdf"));
  const f = await skiltFarger(pdf);
  sjekk(f.length === 2 && f.some((x) => x.hex === "#FFFFFF"), `farger ${f.map((x) => x.hex).join(", ")}`);
  const pl = { varenr: "850500", navn_velger: "PVC Hvit 19 mm", bredde: 2.44, lengde: 1.22, pris_per_m2: 625.92, fres_pass: 3, fres_mm_per_s: 60, fres_fals_mm_per_s: 80 };
  const base: any = { type: "utfrest", pdf, breddeMm: 2000, laast: true, antall: 1, plate: pl, print: true, kilder, ordrenr: "999999" };
  const farger = { "#FFFFFF": { valg: "folie", folie: { varenr: "820200", kode: "751-070", prisM2: 72.78 } } };
  const a: any = await prisSkilt(base), b: any = await prisSkilt({ ...base, farger });
  const fl = b.linjer.find((l: any) => /Folie over platen 751-070/.test(l.navn));
  sjekk(a.ok && b.ok && !!fl, "folielinje 751-070 i prisen");
  sjekk(!!fl && Math.abs(fl.inn - parseFloat(fl.mengde) * 72.78) < 0.5 && Math.abs(fl.ut - fl.inn * 2.5) < 0.5, `komponentvarens pris og 150 % påslag (${fl?.mengde}, inn ${fl?.inn?.toFixed(0)}, ut ${fl?.ut?.toFixed(0)})`);
  const r: any = await lagSkiltFiler({ ...base, farger });
  sjekk(r.filer.some((x: any) => /Fres .*\+ folie 751-070/.test(x.navn)), "fresefila nevner folien");
  // standardvalget gjelder alle farger som ikke er platens farge og ikke har eget valg
  const sd: any = await prisSkilt({ ...base, standard: { valg: "folie", folie: { kode: "751-070", prisM2: 72.78 } } });
  sjekk(sd.ok && sd.linjer.some((l: any) => /Folie (over platen|med regmerker) 751-070/.test(l.navn)), `standard folie gir folie på ikonet (${sd.linjer.map((l: any) => l.navn).join(", ")})`);
  const sb: any = await prisSkilt({ ...base, print: false, standard: { valg: "print" } });
  sjekk(sb.ok && sb.linjer.some((l: any) => /^Print 3165/.test(l.navn)), "standard print går foran print-bryteren");
  const uk: any = await prisSkilt({ ...base, farger: { "#FFFFFF": { valg: "folie" } } });
  sjekk(uk.ok && uk.advarsler.some((m: string) => /mangler fargekode/.test(m)), "folie uten fargekode meldes");
  // artikkelnummeret fra komponentvare_farger blir verkstedets fargekode
  sjekk(produksjonskode("E751C070") === "751-070" && produksjonskode("E951010") === "951-010" && produksjonskode("E8505") === "E8505", "E751C070 blir 751-070");
  const ak: any = await prisSkilt({ ...base, farger: { "#FFFFFF": { valg: "folie", folie: { varenr: "820200", kode: "E751C070", prisM2: 72.78 } } } });
  sjekk(ak.ok && ak.linjer.some((l: any) => /Folie over platen 751-070/.test(l.navn)), "artikkelnummer gir 751-070 i linja");
  // samme folie paa samme plate (Eirik 04.12.2026, 400422: roedt laa paa alle tre platene)
  {
    const bp = new Uint8Array(readFileSync("byggoppdrag.pdf"));
    const Fo = (k: string) => ({ valg: "folie", folie: { varenr: "820200", kode: k, prisM2: 72.78 } });
    const fb = { "#D1D0CE": Fo("751-010G"), "#2A5135": Fo("751-068G"), "#101820": Fo("751-070G"), "#E1261C": Fo("751-027G") };
    const rb: any = await lagSkiltFiler({ ...base, pdf: bp, breddeMm: 6200, print: false, farger: fb, ordrenr: "400422" });
    const fres = rb.filer.filter((x: any) => / Fres /.test(x.navn));
    sjekk(fres.filter((x: any) => /751-027G/.test(x.navn)).length === 1, `rødt på én plate (${fres.map((x: any) => x.navn.replace(/^.*folie /, "")).join(" | ")})`);
    // feltene kant i kant fra origo: første felt i hjørnet, de neste rett oppå, alle fra hoyre kant
    // B-soeylen (Eirik 04.12.2026): sort i bunn som felt, groent og hvit B oppå som lagfiler
    const fa = await skiltFarger(bp);
    sjekk(fa.some((x) => x.hex === "#000000"), `den sorte kanten er en egen farge (${fa.map((x) => x.hex).join(", ")})`);
    const r2: any = await lagSkiltFiler({ ...base, pdf: bp, breddeMm: 6200, print: false, farger: { ...fb, "#000000": Fo("751-070G") }, ordrenr: "400422" });
    const lagN = r2.filer.map((x: any) => x.navn).filter((n: string) => /Kiss/.test(n));
    // fra 11.12.2026: folie med regmerker også på flere plater: sort bunnfolie, grønt og hvit B oppå, lagt på før fresing
    sjekk(lagN.some((n: string) => /Kiss\+thru 751-070G/.test(n)) && lagN.some((n: string) => /751-068G/.test(n)) && lagN.some((n: string) => /751-010G/.test(n)), `sort bunnfolie, grønt og hvit B oppå (${lagN.join(" | ")})`);
    sjekk(r2.pris.linjer.some((l: any) => /Folie med regmerker 751-068G/.test(l.navn) && l.inn > 0), "foliefilene er priset med komponentvarens pris");
  }
  // Hardanger Målarmeister (Eirik 10.12.2026): HM og penselstrøket nærmere enn klaringen er ett element, og
  // oransje folie med HM negativt ut gir en lagfil, ikke bare sort plate
  {
    const hp = new Uint8Array(readFileSync("hardanger.pdf"));
    const Lh: any = await lesDeler(hp.slice(), 1500);
    sjekk(Lh.deler.some((d: any) => d.flerfarget && d.farger.length === 2), "HM og penselstrøket er ett element i 1500 mm");
    const fh = { "#F98E2B": { valg: "folie", folie: { varenr: "820200", kode: "751-034G", prisM2: 72.78 } }, "#253746": { valg: "ingen" } };
    const plS = { ...base.plate, navn_velger: "PVC Sort 10 mm" };
    const rh: any = await lagSkiltFiler({ ...base, pdf: hp, breddeMm: 1500, plate: plS, print: false, farger: fh, ordrenr: "400428" });
    sjekk(rh.filer.some((x: any) => /Kiss\+thru 751-034G/.test(x.navn)), `oransje som folie (${rh.filer.map((x: any) => x.navn).join(" | ")})`);
    // folie med regmerker (Eirik 10.12.2026): ingen print, folien har negative regmerker paa samme sted som fresefila
    sjekk(!rh.filer.some((x: any) => /Print/.test(x.navn)), "ingen printfil når alt er folie");
    const kf = rh.filer.find((x: any) => /Kiss\+thru 751-034G/.test(x.navn));
    const ks = new TextDecoder("latin1").decode(inflateSync(Buffer.from(kf.data.slice(kf.data.indexOf(0x78, new TextDecoder("latin1").decode(kf.data).indexOf("stream"))))));
    sjekk(/\/CSc CS/.test(ks) && /\/CSt CS/.test(ks), "foliefila har CutContour og Through");
    // Eirik 11.12.2026: ingen nullbrede ringer langs skaftet, og hullet i skaftet skjæres ut med HM
    const kissDel = ks.slice(ks.indexOf("/CSc CS"), ks.indexOf("/CSt CS"));
    const nKiss = (kissDel.match(/ m\n/g) ?? []).length;
    sjekk(nKiss < 100, `få kisslinjer (HM, Målarmeister og flekkene) i foliefila (${nKiss})`);
    sjekk(/Regmark/.test(new TextDecoder("latin1").decode(kf.data)), "foliefila har Summa-regmarks");
    sjekk(/negativt ut/.test(kf.beskrivelse), "bunnfolien har regmerkene skåret negativt ut");
    const ph: any = await prisSkilt({ ...base, pdf: hp, breddeMm: 1500, plate: plS, print: false, farger: fh, ordrenr: "400428" });
    const lin = JSON.stringify(ph);
    sjekk(/Folie med regmerker 751-034G/.test(lin) && !/Print 3165/.test(lin), "prisen har folie med regmerker, ikke print");
    // flere stk (11.12.2026): ett folieoppsett med regmerker per plate, ikke lagvis etter fresing
    const r2: any = await lagSkiltFiler({ ...base, pdf: hp, breddeMm: 1500, plate: plS, print: false, farger: fh, ordrenr: "400428", antall: 2 });
    const k2 = r2.filer.filter((x: any) => /Kiss\+thru 751-034G/.test(x.navn));
    sjekk(k2.length >= 1 && k2.every((x: any) => /negativt ut/.test(x.beskrivelse)) && !(r2.advarsler ?? []).some((a: string) => /lagvis/.test(a)), `2 stk: folie med regmerker (${r2.filer.map((x: any) => x.navn).join(" | ")})`);
    // alt i en farge i samme fil (Eirik 11.12.2026): Målarmeister i samme foliefil som HM, ikke et eget felt
    sjekk(!/Folie over platen 751-034G/.test(lin) && rh.filer.filter((x: any) => /751-034G/.test(x.navn) && !/ Fres /.test(x.navn)).length === 1, "oransje i én fil, ingen egne felt");
  }
  console.log(feil ? `${feil} feil` : "alt ok"); process.exit(feil ? 1 : 0);
})();
