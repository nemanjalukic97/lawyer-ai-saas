const fs=require("fs"),path=require("path"),crypto=require("crypto");
const ROOT="C:/Users/neco9/OneDrive/Desktop/CursorModel/my-app";
const dirs=[path.join(ROOT,"scripts/out")];
for(const w of fs.readdirSync(path.join(ROOT,".claude/worktrees"))) dirs.push(path.join(ROOT,".claude/worktrees",w,"scripts/out"));
const SKIP=/embedd|insert|article-file|predelete|dryrun|backup|source|articles|rubric|vectors|partial|cut|plan|strips|census|slices|pages|snapshot|ids|consumed|size-arm|stored-chars|summary|prefix|rescrape|logical|merged|measure|print/i;
const JUR=["serbia","croatia","slovenia","montenegro","bih_rs","bih_fbih","bih_brcko"];
const PFX={HRV:"croatia",SRB:"serbia",SR:"serbia",RS:"bih_rs",HR:"croatia",CRO:"croatia",SI:"slovenia",SLO:"slovenia",ME:"montenegro",MNE:"montenegro",FBIH:"bih_fbih",BRC:"bih_brcko",BD:"bih_brcko"};
const seen=new Map(); const files=new Map();
function jurOf(o,parent){
  for(const x of [o,parent]){ if(!x) continue;
    if(typeof x.jurisdiction==="string"&&JUR.includes(x.jurisdiction)) return x.jurisdiction;
    const s=x.rag&&x.rag.sources; if(Array.isArray(s)&&s[0]&&JUR.includes(s[0].jurisdiction)) return s[0].jurisdiction;
    if(x.case&&JUR.includes(x.case.jurisdiction)) return x.case.jurisdiction;
  }
  return null;
}
function walk(o,parent,file,idmap){
  if(Array.isArray(o)){for(const x of o) walk(x,parent,file,idmap);return}
  if(!o||typeof o!=="object") return;
  for(const k of ["content","answer","body","response","text","full_analysis"]){
    const v=o[k];
    if(typeof v==="string"&&v.length>300&&!/^RANK \d/.test(v)&&/run|prediction-audit|results/.test(path.basename(file))){
      let j=jurOf(o,parent);
      const id=o.id||o.caseId||o.key||null;
      if(!j&&typeof id==="string"){const p=id.split(/[-_]/)[0].toUpperCase(); j=PFX[p]||(idmap&&idmap[id])||null}
      const h=crypto.createHash("sha1").update(v).digest("hex");
      if(!seen.has(h)) seen.set(h,{jur:j,id,file:path.basename(file),field:k,text:v});
      else if(!seen.get(h).jur&&j) seen.get(h).jur=j;
    }
  }
  for(const k of Object.keys(o)) if(o[k]&&typeof o[k]==="object") walk(o[k],o,file,idmap);
}
for(const d of dirs){ if(!fs.existsSync(d)) continue;
  for(const f of fs.readdirSync(d)){ if(!/\.(json|jsonl)$/.test(f)||SKIP.test(f)) continue;
    const p=path.join(d,f); const st=fs.statSync(p); if(st.size>30e6) continue;
    if(files.has(f)&&files.get(f)===st.size) continue; files.set(f,st.size);
    let txt=fs.readFileSync(p,"utf8"); let docs=[];
    try{docs=[JSON.parse(txt)]}catch{ docs=txt.split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean)}
    for(const x of docs) walk(x,null,p);
  }
}
const out=[...seen.values()];
fs.writeFileSync(path.join(__dirname,"answers-local-all.json"),JSON.stringify(out));
const by={}; for(const a of out){const k=(a.jur||"?")+"";by[k]=(by[k]||0)+1}
console.log("answers",out.length,by);
const ff={}; for(const a of out){const k=a.file.replace(/-?\d{4}-\d{2}-\d{2}.*/,"");ff[k]=(ff[k]||0)+1} console.log(ff);
console.log(out.filter(a=>!a.jur).slice(0,8).map(a=>a.file+" "+a.id+" "+a.field));
