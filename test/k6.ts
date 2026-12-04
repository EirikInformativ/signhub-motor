import { readFileSync } from "fs";
import { planleggFres, lesFor } from "../src/fres.ts";
import { snitt, rekt } from "../src/fresgeo.ts";
async function main(){
const plate = { kode: "850500", navn: "PVC hvit 19mm", lengde: 1560, bredde: 1220, pass: 3, mmPerS: 60 };
const b:any = { pdf: new Uint8Array(readFileSync("innovex.pdf")), breddeMm: 1000, plate, ordrenr: "999999", produkt: "Logo", foliekode: "3165-215", antall: 3 };
const L:any = await lesFor(b);
b.delValg = Object.fromEntries(L.deler.map((d:any)=>[d.id, d.print?"print":"ingen"]));
const j:any = await planleggFres(b);
console.log("modus", j.modus, "plater", j.plater.length, j.advarsler);
for (const [i,p] of j.plater.entries()) { if(!p.thru) continue; const inne = p.plasseringer.filter((q:any)=>q.del>=0 && !j.deler.find((d:any)=>d.id===q.del)?.print && snitt(q.geo, rekt(...p.thru)).length).length; console.log("plate",i+1,"hvite i printflaten",inne,"felt",!!p.felt?.length,"tekst",p.tekstStr?.toFixed(1)); }
const s:any = await planleggFres({ ...b, pdf: new Uint8Array(readFileSync("310562.pdf")), breddeMm: 6200, antall: 1, delValg: Object.fromEntries((await lesFor({ ...b, pdf: new Uint8Array(readFileSync("310562.pdf")), breddeMm: 6200 })).deler.map((d:any)=>[d.id,"print"])) });
console.log("310562 advarsler:", s.advarsler);
}
main();
