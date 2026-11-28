// Inngang for fresemotoren i nettleseren (artefakten), og senere i SignHub.
// Ingen biblioteksfeil skal naa brukeren: ukjente feil logges raatt i konsollen og meldes paa norsk.
import { planleggFres as planlegg, fresTall, lesDeler, FRES_GEO, plateSignatur, type FresBestilling, type FresJobb } from "./fres.ts";
import { byggFresFiler as bygg } from "./frespdf.ts";
export { fresTall, lesDeler, FRES_GEO, plateSignatur };
export { prisFres, STD_SATSER } from "./frespris.ts";
export { inniMp, bbox } from "./fresgeo.ts";
export { somPlateskilt, artboard, strekk, kniv, KNIV, SKILT_GEO } from "./fresskilt.ts";

/** Egne meldinger fra motoren er paa norsk; alt annet er en intern feil. */
const egen = (m: string) => /får ikke plass|Printdelen|plate|element|logo|Bukking|aluminium|Magnet|kniv|Skiltet/i.test(m) && !/SweepLine|segment #|undefined|null|TypeError/i.test(m);
function vask(e: unknown): Error {
  const m = String((e as any)?.message ?? e);
  if (egen(m)) return e instanceof Error ? e : new Error(m);
  console.error("Fresemotoren, intern feil:", e);
  return new Error("Motoren klarte ikke å regne ut denne jobben. Prøv en litt annen bredde eller et annet valg. Fortsetter det, send logoen og valgene til Eirik.");
}
import { planleggSkilt } from "./fresskilt.ts";
export async function planleggFres(b: FresBestilling): Promise<FresJobb> { try { return await (b.plateskilt ? planleggSkilt(b) : planlegg(b)); } catch (e) { throw vask(e); } }
export async function byggFresFiler(b: FresBestilling, j: FresJobb) { try { return await bygg(b, j); } catch (e) { throw vask(e); } }

export { tomtSkilt } from "./skiltflate.ts";
