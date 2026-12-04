import { readFileSync } from "fs";
import { lesDeler } from "../src/fres.ts";
async function main() {
  const L: any = await lesDeler(new Uint8Array(readFileSync("310562.pdf")), 6200);
  const r = L.deler[0].geo[0][0];
  console.log(JSON.stringify(r.map((p: any) => [+p[0].toFixed(2), +p[1].toFixed(2)])));
}
main();
