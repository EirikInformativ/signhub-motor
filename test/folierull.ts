// Rullbredden for innfarget folie leses fra komponentvaren (Eirik 21.12.2026: «den bør jo greie å lese av
// foliebredden fra komponentvaren»). Helfolieringsfoliene er 1520 brede, skjærefoliene 1260. Uten bredde: 1260 som før.
// Kjøres fra test/: npx tsx folierull.ts
import { readFileSync } from "fs";
import { prisSkilt } from "../src/skilt.ts";
(async () => {
  let feil = 0;
  const sjekk = (ok: boolean, t: string) => { console.log(`${ok ? "ok  " : "FEIL"} ${t}`); if (!ok) feil++; };
  const kilder = JSON.parse(readFileSync("skiltkilder.json", "utf8"));
  const pdf = new Uint8Array(readFileSync("310562.pdf"));
  const pl = { varenr: "850500", navn_velger: "PVC Hvit 19 mm", bredde: 2.44, lengde: 1.22, pris_per_m2: 625.92, fres_pass: 3, fres_mm_per_s: 60, fres_fals_mm_per_s: 80 };
  const base: any = { type: "utfrest", pdf, breddeMm: 2000, laast: true, antall: 1, plate: pl, print: true, kilder, ordrenr: "999999" };
  const med = (bredde?: number) => ({ ...base, farger: { "#FFFFFF": { valg: "folie", folie: { varenr: "840200", kode: "5909", prisM2: 236.6, ...(bredde ? { bredde } : {}) } } } });
  const linje = (r: any) => r.linjer.find((l: any) => /Folie over platen 5909/.test(l.navn));
  const uten: any = await prisSkilt(med()), m1260: any = await prisSkilt(med(1.26)), m1520: any = await prisSkilt(med(1.52)), mm: any = await prisSkilt(med(1520));
  const lu = linje(uten), l1 = linje(m1260), l5 = linje(m1520), lm = linje(mm);
  sjekk(!!lu && !!l1 && !!l5 && !!lm, "folielinja finnes i alle fire");
  sjekk(lu?.mengde === l1?.mengde && lu?.inn === l1?.inn, `uten bredde er som 1260 (${lu?.mengde})`);
  sjekk(/1260-rullen/.test(lu?.detalj ?? "") && /1520-rullen/.test(l5?.detalj ?? ""), `detaljen nevner riktig rull (${l5?.detalj})`);
  sjekk(l5?.mengde === lm?.mengde, "bredde i meter (1,52) og mm (1520) gir det samme");
  const m5 = parseFloat(l5?.mengde), m0 = parseFloat(lu?.mengde);
  sjekk(m5 >= m0, `1520-rullen gir minst like mye folie som 1260 (${m5} mot ${m0} m²)`);
  sjekk(Math.abs(l5.inn - m5 * 236.6) < 0.5, `prisen er m² x 236,60 (${l5?.inn?.toFixed(0)} kr)`);
  console.log(feil ? `${feil} feil` : "alt ok"); process.exit(feil ? 1 : 0);
})();
