// READ-ONLY: reads dup-law-corpus rows file, prints per-jurisdiction column differences between copies.
const fs=require("fs");const o=require("../out/dup-law-corpus-2026-12-01.json");
const rows=fs.readFileSync("dup-law-corpus-2026-12-01-rows.jsonl","utf8").split("\n").map(l=>JSON.parse(l));
const gk=new Map();for(const g of o.groups)for(const n of g.names)gk.set(g.jurisdiction+"\0"+n.name,g.key);
const cells=new Map();
for(const r of rows){if(r.jurisdiction==="serbia")continue;const k=r.jurisdiction+"\0"+gk.get(r.jurisdiction+"\0"+r.law_name_local)+"\0"+r.article_num;(cells.get(k)||cells.set(k,[]).get(k)).push(r)}
const dom=u=>{try{return new URL(u).hostname}catch{return u==null?"null":"bad"}};
const stat={};
for(const [k,rs] of cells){const names=new Set(rs.map(r=>r.law_name_local));if(names.size<2)continue;const j=k.split("\0")[0];const s=stat[j]??={pairs:0};s.pairs++;
 const per=[...names].map(n=>rs.filter(r=>r.law_name_local===n));
 const firstOf=f=>per.map(p=>String(f(p[0])));
 for(const [col,f] of Object.entries({is_excerpt:r=>r.is_excerpt,law_category:r=>r.law_category,source_domain:r=>dom(r.source_url),source_url:r=>r.source_url,effective_date:r=>r.effective_date,created:r=>r.created,amending_act:r=>r.amending_act,law_name_en:r=>r.law_name,para_null:r=>r.paragraph_num==null}))
   if(new Set(firstOf(f)).size>1)s["differs_"+col]=(s["differs_"+col]||0)+1;
 if(per.some(p=>p.length>1))s.some_copy_has_multiple_rows=(s.some_copy_has_multiple_rows||0)+1;
}
console.log(JSON.stringify(stat,null,1));
// distinct values per name-kind for FBiH/RS
const kinds={};for(const g of o.groups){if(g.jurisdiction==="serbia")continue;for(const n of g.names){const kind=g.jurisdiction==="slovenia"?(/UPB\d+\)\s*$/.test(n.name)?"UPB":"base"):(/neslužbeni prečišćeni tekst/i.test(n.name)?"neslužbeni":"other");const rs=rows.filter(r=>r.jurisdiction===g.jurisdiction&&r.law_name_local===n.name);const key=g.jurisdiction+"/"+kind;const K=kinds[key]??={names:0,rows:0,excerpt_true:0,excerpt_null:0,domains:{},eff:{},created:{}};K.names++;for(const r of rs){K.rows++;if(r.is_excerpt===true)K.excerpt_true++;if(r.is_excerpt==null)K.excerpt_null++;const d=dom(r.source_url);K.domains[d]=(K.domains[d]||0)+1;K.eff[r.effective_date]=(K.eff[r.effective_date]||0)+1;K.created[r.created]=(K.created[r.created]||0)+1}}}
for(const [k,K] of Object.entries(kinds)){const top=o=>Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,5);console.log(k,K.names,"names",K.rows,"rows excerpt_true",K.excerpt_true,"null",K.excerpt_null,"\n  domains",top(K.domains),"\n  eff",top(K.eff),"\n  created",top(K.created))}
