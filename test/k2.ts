import { readFileSync } from "fs";
import { lesFor } from "../src/fres.ts";
import { bbox, arealMp } from "../src/fresgeo.ts";
async function main(){
const plate = { kode: "850500", navn: "PVC hvit 19mm", lengde: 1560, bredde: 1220, pass: 3, mmPerS: 60 };
const b:any = { pdf: new Uint8Array(readFileSync("310562.pdf")), breddeMm: 6200, plate, ordrenr: "310562", produkt: "Logo", foliekode: "3165-215M" };
const L:any = await lesFor(b);
console.log("lag", L.lag.map((l:any)=>[l.hex,l.hvit,l.flate.length, Math.round(arealMp(l.flate)), bbox(l.flate).map(Math.round)]));
for (const d of L.deler) console.log(d.id,d.navn,d.print,d.flerfarget,d.farge,bbox(d.geo).map(Math.round), Math.round(d.areal));
}
main();
