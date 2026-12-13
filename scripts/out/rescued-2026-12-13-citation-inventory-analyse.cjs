const o=require("./occ.json");
const lang=j=>j==="slovenia"?"sl":j==="croatia"?"hr":j==="serbia"?"sr":j==="?"?"?(db analyses)":"bs/me";
const nums=x=>(x||"").match(/\d+(?:\.\d+)*(?:\s?\p{L}(?!\p{L}))?/gu)||[];
const norm=s=>s.replace(/\s/g,"").replace(/\.$/,"").toLowerCase();
const g={},L={};
for(const x of o){
  const exp=[...nums(x.numsBefore),...nums(x.numsAfter)].map(norm);
  if(!exp.length) continue; // word without a number: not a citation of a number
  if(x.form.startsWith("N. član N")||x.form.startsWith("N. član N.")) {} // list numbering, kept but marked below
  const got=x.reader.map(norm);
  const seen=exp.filter(e=>got.includes(e)).length;
  const wrong=got.filter(r=>!exp.includes(r));
  const cls=seen===exp.length&&!wrong.length?"full":seen>0?"partial":wrong.length?"wrong":"none";
  const k=lang(x.jur)+" | "+x.form;
  const r=(g[k]??={n:0,cls:{},expN:0,seenN:0,ex:x.ctx,read:{}}); r.n++; r.cls[cls]=(r.cls[cls]||0)+1; r.expN+=exp.length; r.seenN+=seen;
  const rk=JSON.stringify(x.span.replace(/\s+/g," "))+" -> "+JSON.stringify(x.reader); r.read[rk]=(r.read[rk]||0)+1;
  const l=(L[lang(x.jur)]??={occ:0,exp:0,seen:0,occFull:0,occNone:0,occPartial:0,occWrong:0}); l.occ++; l.exp+=exp.length; l.seen+=seen; l["occ"+cls[0].toUpperCase()+cls.slice(1)]++;
}
for(const [k,v] of Object.entries(g).sort((a,b)=>b[1].n-a[1].n)) {
  const sample=Object.entries(v.read).sort((a,b)=>b[1]-a[1]).slice(0,2).map(e=>e[0]).join("  ;  ");
  console.log(`${v.n}\t${k}\tnums ${v.seenN}/${v.expN}\t${JSON.stringify(v.cls)}\t${sample}`);
}
console.log(L);
