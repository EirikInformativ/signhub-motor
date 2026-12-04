import { readFileSync } from "fs";
import { lesFor } from "../src/fres.ts";
import { arealMp, buffer, diff, union } from "../src/fresgeo.ts";
async function main(){
const b:any = { pdf: new Uint8Array(readFileSync("310562.pdf")), breddeMm: 6200, plate:{ kode: "850500", navn: "PVC hvit 19mm", lengde: 1560, bredde: 1220, pass: 3, mmPerS: 60 } };
const L:any = await lesFor(b);
const band = ["#81BC00","#1226AA","#00A1E0"].map(h=>L.lag.find((l:any)=>l.hex===h).flate);
const alle = union(...band);
const d = JSON.parse(readFileSync("/home/claude/f310562/scr/deler.json","utf8")).slice(0,2);
for (const [i,x] of d.entries()) { const g=x.geo; const mangler = arealMp(diff(buffer(g,2), buffer(alle,4.1))); const mangler19 = arealMp(diff(buffer(g,1.9), buffer(alle,4.1))); console.log(x.navn, "udekket i 2 mm utfallende:", mangler.toFixed(1),"mm², i 1,9 mm:", mangler19.toFixed(2)); }
}
main();
