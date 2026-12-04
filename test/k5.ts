import { readFileSync } from "fs";
import { harStrek } from "../src/fres.ts";
async function main(){ for (const f of ["310562.pdf","innovex.pdf","310562-uten-strek.pdf", ...process.argv.slice(2)]) { try { console.log(f, await harStrek(new Uint8Array(readFileSync(f)))); } catch(e){ console.log(f,"feil",String(e)); } } }
main();
