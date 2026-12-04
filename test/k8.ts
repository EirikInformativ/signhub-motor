import { readFileSync, writeFileSync } from "fs";
import { planleggFres, lesFor } from "../src/fres.ts";
import { byggFresFiler } from "../src/frespdf.ts";
async function main(){
const plate = { kode: "850500", navn: "PVC Hvit 19 mm", lengde: 1560, bredde: 1220, pass: 3, mmPerS: 60 };
const pdf = new Uint8Array(readFileSync("310562.pdf"));
const L:any = await lesFor({ pdf, breddeMm: 6200, plate } as any);
const b:any = { pdf, breddeMm: 6200, plate, ordrenr: "400417", produkt: "Logo", foliekode: "3165-215", delValg: Object.fromEntries(L.deler.map((d:any)=>[d.id, d.flerfarget?"print":"ingen"])) };
const j:any = await planleggFres(b); console.log("plater", j.plater.length, j.advarsler);
const f = await byggFresFiler(b, j);
for (const x of f) { console.log(x.navn); if (/Produksjonsskisse|Print/.test(x.navn)) writeFileSync("/tmp/"+x.navn.replace(/ /g,"_"), x.data); }
}
main();
