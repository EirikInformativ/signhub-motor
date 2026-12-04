import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { lesFor, planleggEtSett, grupper, lagFelt, kissLinjer, plasserTekst, FRES_GEO } from "../src/fres.ts";
import { byggFresFiler } from "../src/frespdf.ts";
import { prisFres } from "../src/frespris.ts";
import { bbox, arealMp, omkretsMp, buffer, union, diff, snitt, inniMp, forenkle, avstand } from "../src/fresgeo.ts";
async function main(){
const plate = { kode: "850500", navn: "PVC hvit 19mm", lengde: 1560, bredde: 1220, pass: 3, mmPerS: 60 };
const b:any = { pdf: new Uint8Array(readFileSync("310562.pdf")), breddeMm: 6200, plate, ordrenr: "310562", produkt: "Logo", foliekode: "3165-215M", plateFarge: "#FFFFFF" };
const L:any = await lesFor(b);
const w = 1.159 * L.k;
const strek = L.lag.find((l:any)=>l.hex==="#00FFFF").flate;
// sentrallinjen: ytterkanten av hver strek-ring trukket inn en halv strekbredde
const C = strek.map((p:any)=>buffer([[p[0]]], -w/2, false)).filter((m:any)=>m.length);
const inni = (a:any, c:any) => a!==c && inniMp(a[0][0][0], c) && arealMp(a) < arealMp(c);
const dybde = C.map((a:any)=>C.filter((c:any)=>inni(a,c)).length);
const former:any[] = [];
C.forEach((a:any,i:number)=>{ if (dybde[i]%2) return; const hull = C.filter((c:any,j:number)=>dybde[j]===dybde[i]+1 && inni(c,a)); former.push(hull.length? diff(a,...hull): a); });
const ikon = former.filter((f:any)=>bbox(f)[0] < 1700)[0];
const bokst = former.filter((f:any)=>bbox(f)[0] >= 1700).sort((x:any,y:any)=>bbox(x)[0]-bbox(y)[0]);
console.log("w", w.toFixed(2), "former", former.length, "ikon", bbox(ikon).map(Math.round), "bokstaver", bokst.length);
const band = ["#81BC00","#1226AA","#00A1E0"].map(h=>L.lag.find((l:any)=>l.hex===h).flate);
const alleBand = union(...band);
// loddrett skjoet midt paa ikonet (Eirik 01.12.2026)
const [ix0,iy0,ix1,iy1] = bbox(ikon), xm = (ix0+ix1)/2;
const R = (x0:number,x1:number)=>[[[[x0,iy0-5],[x1,iy0-5],[x1,iy1+5],[x0,iy1+5],[x0,iy0-5]]]] as any;
const stk:any[] = [snitt(ikon, R(ix0-5,xm)), snitt(ikon, R(xm,ix1+5))];
console.log("skjoet x", xm.toFixed(1));
console.log("stykker", stk.map((s:any)=>[s.length, bbox(s).map(Math.round), Math.round(arealMp(s))]), "ikon", Math.round(arealMp(ikon)));
const navn = ["Ikon venstre","Ikon høyre"];
const deler:any[] = [];
stk.forEach((s:any,i:number)=>{ const g=forenkle(s,0.03); deler.push({ id:i, navn:navn[i], geo:g, print:true, farge:"#1226AA", farget:true, flerfarget:true, bunn:"#1226AA", farger:[], areal:arealMp(g), omkrets:omkretsMp(g), objekter:g.length, hull:g.reduce((a:number,p:any)=>a+p.length-1,0) }); });
bokst.forEach((s:any,i:number)=>{ const g=forenkle(s,0.03); deler.push({ id:2+i, navn:"INNOVEX"[i], geo:g, print:false, farge:"#FFFFFF", farget:false, flerfarget:false, bunn:"#FFFFFF", farger:[], areal:arealMp(g), omkrets:omkretsMp(g), objekter:g.length, hull:g.reduce((a:number,p:any)=>a+p.length-1,0) }); });
deler.forEach((d:any)=>console.log(d.id,d.navn,bbox(d.geo).map(Math.round),Math.round(d.areal),"hull",d.hull));
L.deler = deler; L.grupper = grupper(deler);
const delValg:any = {}; deler.forEach((d:any)=>delValg[d.id]= d.print?"print":"ingen");
b.delValg = delValg;
writeFileSync("/home/claude/f310562/scr/deler.json", JSON.stringify(deler.map((d:any)=>({navn:d.navn,geo:d.geo}))));
// ikonhalvdelene paa egne plater (regmerkene legges etter utlegget og kan ikke dele plate med hvite elementer), bokstavene for seg
const Li = { ...L, deler: deler.filter((d:any)=>d.print) }; Li.grupper = grupper(Li.deler);
const Lb = { ...L, deler: deler.filter((d:any)=>!d.print) }; Lb.grupper = grupper(Lb.deler);
const t0=Date.now();
const ji:any = await planleggEtSett(b, Li);
ji.plater.forEach((p:any)=>{ const [a,c,e,f]=p.thru; console.log("thru", Math.round(e-a), "x", Math.round(f-c), "vinkel", p.plasseringer.map((x:any)=>x.vinkel)); });
const jb:any = await planleggEtSett({ ...b, delValg: Object.fromEntries(Lb.deler.map((d:any)=>[d.id,"ingen"])) }, Lb);
console.log("ikon", ji.modus, ji.plater.length, ji.advarsler, "bokstaver", jb.modus, jb.plater.length, jb.advarsler);
const j:any = { ...ji, deler, plater: [...ji.plater, ...jb.plater], advarsler: [...ji.advarsler, ...jb.advarsler] };
console.log("utlegg ms", Date.now()-t0, "modus", j.modus, "plater", j.plater.length, "adv", j.advarsler);
j.plater.forEach((p:any,i:number)=>console.log("plate",i+1, p.plasseringer.map((x:any)=>j.deler[x.del]?.navn ?? x.del).join(",")));
for (const [i,p] of j.plater.entries()) { const g=p.plasseringer.map((x:any)=>x.geo); let m=1e9; for(let a=0;a<g.length;a++)for(let c=a+1;c<g.length;c++) m=Math.min(m, avstand(g[a],g[c])); const bb=bbox(union(...g)); console.log("plate",i+1,"min avstand",m.toFixed(1),"bbox",bb.map(Math.round)); }
for (const [i,p] of j.plater.entries()) { if(!p.thru) continue; const [a,c,d,e]=p.thru; const R=[[[[a,c],[d,c],[d,e],[a,e],[a,c]]]] as any; const inne=p.plasseringer.filter((x:any)=>!j.deler[x.del]?.print && arealMp(snitt(x.geo,R))>0).map((x:any)=>j.deler[x.del].navn); const min=Math.min(...p.plasseringer.filter((x:any)=>!j.deler[x.del]?.print).map((x:any)=>avstand(x.geo,R))); console.log("plate",i+1,"thru",p.thru.map(Math.round),"hvite inni:",inne.join(",")||"ingen","min avstand hvitt-thru",min.toFixed(1), "felt", !!p.felt); }
// plateprint lager ikke FJERN MEG-felt: hvite elementer innenfor thru paa en printet plate faar det her
for (const [i,p] of j.plater.entries()) { if(!p.thru) continue; const R=[[[[p.thru[0],p.thru[1]],[p.thru[2],p.thru[1]],[p.thru[2],p.thru[3]],[p.thru[0],p.thru[3]],[p.thru[0],p.thru[1]]]]] as any;
  const inni = p.plasseringer.filter((x:any)=>!j.deler[x.del]?.print && snitt(x.geo,R).length).map((x:any)=>x.geo);
  if (!inni.length) continue;
  const gruppe = union(...p.plasseringer.filter((x:any)=>j.deler[x.del]?.print).map((x:any)=>x.geo));
  const adv:string[] = [];
  p.felt = lagFelt(inni, gruppe, p.merker, p.thru, adv); p.kiss = kissLinjer(p.felt, p.thru);
  const t = plasserTekst(p.felt); if (t) { p.tekst = t.ops; p.tekstStr = t.size; }
  console.log("plate",i+1,"FJERN MEG-felt", p.felt.length, "stykker, tekst", t? t.size.toFixed(1):"MANGLER", adv);
}
const filer = await byggFresFiler(b, j);
mkdirSync("/home/claude/f310562/ut2",{recursive:true});
const bl0 = FRES_GEO.bleed; (FRES_GEO as any).bleed = bl0 + 2.06;  // fyllene slutter en halv strek innenfor fresebanen
const rene = await byggFresFiler({ ...b, pdf: new Uint8Array(readFileSync("310562-uten-strek.pdf")) }, j);
for (const f of filer){ if (/Print/.test(f.navn)) continue; writeFileSync("/home/claude/f310562/ut2/"+f.navn, f.data); console.log(f.navn); }
(FRES_GEO as any).bleed = bl0;
for (const f of rene) if (/Print/.test(f.navn)) { writeFileSync("/home/claude/f310562/ut2/"+f.navn, f.data); console.log(f.navn); }
const pris = prisFres(j, plate, { antall: 1, fals: false });
console.log(JSON.stringify(pris,(k,v)=>typeof v==="number"?Math.round(v*10)/10:(k==="plater"||k==="geo"?undefined:v),1).slice(0,4000));
console.log(`maskin ${pris.maskinMin.toFixed(1)} min, inn ${pris.innpris.toFixed(0)}, ut ${pris.utpris.toFixed(0)}, DG ${(pris.dg*100).toFixed(1)} %`);
}
main();
