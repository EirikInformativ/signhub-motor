import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { planleggFres } from "../src/fres.ts";
import { byggFresFiler } from "../src/frespdf.ts";
import { prisFres } from "../src/frespris.ts";
async function main(){
const fk = process.argv[2] ?? "3165-XXX";
const plate = { kode: "850500", navn: "PVC hvit 19mm", lengde: 1560, bredde: 1220, pass: 3, mmPerS: 60 };
const b = { pdf: new Uint8Array(readFileSync("310562.pdf")), breddeMm: 6200, plate, ordrenr: "310562", produkt: "Logo", foliekode: fk };
const t0=Date.now(); const j = await planleggFres(b);
console.log("utlegg ms", Date.now()-t0, "deler", j.deler.length, "print", j.deler.filter(d=>d.print).length, "plater", j.plater.length, "modus", j.modus);
console.log("advarsler", j.advarsler);
if (j.thru) { const [a,c,d,e]=j.thru; console.log("thru", (d-a).toFixed(1), "x", (e-c).toFixed(1)); }
j.plater.forEach((p,i)=>console.log("plate",i+1, p.plasseringer.map(x=>j.deler[x.del]?.navn).join(",")));
const filer = await byggFresFiler(b, j);
mkdirSync("/home/claude/f310562/ut",{recursive:true});
for (const f of filer){ writeFileSync("/home/claude/f310562/ut/"+f.navn, f.data); console.log(f.navn); }
const pris = prisFres(j, plate, { antall: 1, fals: false });
console.log(`maskin ${pris.maskinMin.toFixed(1)} min, inn ${pris.innpris.toFixed(0)}, ut ${pris.utpris.toFixed(0)}, DG ${(pris.dg*100).toFixed(1)} %`);
}
main();
