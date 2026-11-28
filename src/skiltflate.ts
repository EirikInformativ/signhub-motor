import { PDFDocument, rgb } from "pdf-lib";
import { somPlateskilt as somSkilt } from "./fresskilt.ts";
/** Plateskilt uten fil (Eirik 28.11.2026): innholdet i printet spiller ingen rolle for prisen, så skiltet er en flate på B x H mm. */
export async function tomtSkilt(breddeMm: number, hoydeMm: number): Promise<Uint8Array> {
  const pt = 72 / 25.4, d = await PDFDocument.create(), p = d.addPage([breddeMm * pt, hoydeMm * pt]);
  p.drawRectangle({ x: 0, y: 0, width: breddeMm * pt, height: hoydeMm * pt, color: rgb(0.85, 0.85, 0.85) });
  return somSkilt(await d.save());
}
