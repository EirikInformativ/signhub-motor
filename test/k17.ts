import { readFileSync } from "fs";
import { lesDeler } from "../src/fres.ts";
async function main() { for (const w of [1000, 6200]) { const L: any = await lesDeler(new Uint8Array(readFileSync("310562.pdf")), w);
  console.log(w, L.deler.map((d: any) => d.id + ":" + d.geo.length + "/" + d.geo.map((p: any) => p.map((r: any) => r.length).join("+")).join(",")).join(" ")); } }
main();
