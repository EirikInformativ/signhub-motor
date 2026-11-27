/**
 * Plateskilt i fresekalkulatoren (Eirik 27.11.2026): prosjektlederen legger inn en PDF der
 * artboardet er skiltet. Alt paa artboardet produseres: platen freses langs artboardet, og
 * innholdet printes. Her gjoeres fila om til en «logo» motoren allerede forstaar: et fylt
 * rektangel paa artboardet nederst, og innholdet klippet til artboardet oppaa. Klippet utvides
 * 2 mm i det utfallende, saa innhold designeren har trukket ut over kanten blir med der.
 */
import { PDFArray, PDFDocument, PDFName, PDFRef } from "pdf-lib";

export interface Artboard { x: number; y: number; b: number; h: number; breddeMm: number; hoydeMm: number }

/** artboardet: TrimBox, ellers ArtBox, ellers CropBox, ellers MediaBox (pdf-lib faller tilbake selv) */
export async function artboard(pdf: Uint8Array): Promise<Artboard> {
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
  const p = doc.getPage(0);
  const a = p.node.get(PDFName.of("TrimBox")) ? p.getTrimBox() : p.node.get(PDFName.of("ArtBox")) ? p.getArtBox() : p.getCropBox();
  const k = 25.4 / 72;
  return { x: a.x, y: a.y, b: a.width, h: a.height, breddeMm: a.width * k, hoydeMm: a.height * k };
}

export async function somPlateskilt(pdf: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
  const p = doc.getPage(0);
  const { x, y, b, h } = await artboard(pdf);
  const f = (n: number) => +n.toFixed(4);
  const re = `${f(x)} ${f(y)} ${f(b)} ${f(h)} re`;
  const ctx = doc.context;
  const foer = ctx.register(ctx.flateStream(`q 1 1 1 rg ${re} f Q\nq ${re} W n\n`));
  const etter = ctx.register(ctx.flateStream(`\nQ\n`));
  const c = p.node.get(PDFName.of("Contents"));
  const liste: PDFRef[] = [];
  if (c instanceof PDFRef) {
    const v = ctx.lookup(c);
    if (v instanceof PDFArray) for (let i = 0; i < v.size(); i++) liste.push(v.get(i) as PDFRef); else liste.push(c);
  } else if (c instanceof PDFArray) for (let i = 0; i < c.size(); i++) liste.push(c.get(i) as PDFRef);
  p.node.set(PDFName.of("Contents"), ctx.obj([foer, ...liste, etter]));
  // siden er artboardet, saa ingenting utenfor teller med i maalene
  p.setMediaBox(x, y, b, h);
  return await doc.save({ useObjectStreams: false });
}

/**
 * Ulåste proporsjoner (Eirik 27.11.2026): bredde og høyde settes hver for seg. Innholdet strekkes
 * loddrett med faktoren fy, og boksene (MediaBox, TrimBox, ArtBox, CropBox, BleedBox) følger med.
 * Bredden skaleres som før av motoren, saa bare forholdet endres her.
 */
export async function strekk(pdf: Uint8Array, fy: number): Promise<Uint8Array> {
  if (!(fy > 0) || Math.abs(fy - 1) < 1e-4) return pdf;
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
  const p = doc.getPage(0);
  const ctx = doc.context;
  const foer = ctx.register(ctx.flateStream(`q 1 0 0 ${+fy.toFixed(6)} 0 0 cm\n`));
  const etter = ctx.register(ctx.flateStream(`\nQ\n`));
  const c = p.node.get(PDFName.of("Contents"));
  const liste: PDFRef[] = [];
  if (c instanceof PDFRef) {
    const v = ctx.lookup(c);
    if (v instanceof PDFArray) for (let i = 0; i < v.size(); i++) liste.push(v.get(i) as PDFRef); else liste.push(c);
  } else if (c instanceof PDFArray) for (let i = 0; i < c.size(); i++) liste.push(c.get(i) as PDFRef);
  p.node.set(PDFName.of("Contents"), ctx.obj([foer, ...liste, etter]));
  const boks = (navn: string, set: (x: number, y: number, b: number, h: number) => void, get: () => { x: number; y: number; width: number; height: number }) => {
    if (navn !== "MediaBox" && !p.node.get(PDFName.of(navn))) return;
    const a = get(); set(a.x, a.y * fy, a.width, a.height * fy);
  };
  boks("MediaBox", (x, y, b, h) => p.setMediaBox(x, y, b, h), () => p.getMediaBox());
  boks("CropBox", (x, y, b, h) => p.setCropBox(x, y, b, h), () => p.getCropBox());
  boks("TrimBox", (x, y, b, h) => p.setTrimBox(x, y, b, h), () => p.getTrimBox());
  boks("ArtBox", (x, y, b, h) => p.setArtBox(x, y, b, h), () => p.getArtBox());
  boks("BleedBox", (x, y, b, h) => p.setBleedBox(x, y, b, h), () => p.getBleedBox());
  return await doc.save({ useObjectStreams: false });
}
