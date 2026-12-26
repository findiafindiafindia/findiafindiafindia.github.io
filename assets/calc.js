"use strict";
const $=id=>document.getElementById(id);
const DEFAULTS={
  mode:"simple",
  age:40,retAge:55,lifeAge:85,monthlyExp:75000,savings:5000000,sip:50000,sipStep:5,
  epfBal:0,epfMonthly:0,epfRate:8.25,ppfBal:0,ppfYearly:0,ppfRate:7.1,npsBal:0,npsMonthly:0,npsEq:50,npsLump:80,annRate:6.5,
  couple:false,spAge:37,spLife:88,survPct:70,taxSplit:true,legacy:0,outlook:"avg",
  premium:30000,premJump:15,health:15000,healthInfl:9,medEvents:true,evCost:300000,ev60:3,ev70:6,ev80:10,ltcOn:true,ltcCost:360000,ltcAge:80,ltcProb:8,
  lateAge:75,latePct:0,curveType:"flat",curveSd:0,curveFrom:65,curveRate:1,curveFloor:70,e1n:"",e1a:"",e1age:"",e2n:"",e2a:"",e2age:"",e3n:"",e3a:"",e3age:"",dependents:0,termCover:0,loans:0,healthCover:0,
  g1n:"",g1a:"",g1age:"",g1inf:"",g2n:"",g2a:"",g2age:"",g2inf:"",g3n:"",g3a:"",g3age:"",g3inf:"",g4n:"",g4a:"",g4age:"",g4inf:"",
  r1n:"",r1a:"",r1from:"",r1to:"",r1inf:"infl",r2n:"",r2a:"",r2from:"",r2to:"",r2inf:"fixed",
  a1n:"",a1v:"",a1g:"",a1c:"",a1m:"all",a1age:"",a2n:"",a2v:"",a2g:"",a2c:"",a2m:"all",a2age:"",a3n:"",a3v:"",a3g:"",a3c:"",a3m:"all",a3age:"",
  i1n:"",i1a:"",i1from:"",i1to:"",i1grow:"infl",i2n:"",i2a:"",i2from:"",i2to:"",i2grow:"5",
  scss:0,scssRate:8.2,
  eqPre:70,eqRet:60,eqEnd:50,intlShare:0,goldPct:0,eqGainPct:30,band:5,
  strategy:"static",buffer:7,gUp:20,gLow:20,gAdj:10,gFloor:75,
  model:"mc",inflMean:6,inflSD:2,eqMean:12,eqSD:18,debtMean:7,debtSD:2,intlMean:11,intlSD:17,goldMean:9,goldSD:15,
  taxMode:"india",indexTax:true,ltcgHike:false,flatEq:12.5,flatDebt:15,
  target:90,
  /* ---- Expert-only keys (reset to these whenever Expert mode is not active) ---- */
  sims:2000,seed:12345,robustN:4,blockLen:6,
  dfT:5,rhoIntl:0.5,rhoED:0,rhoIE:0,rhoGE:0,
  modalAge:"",gompB:10,
  ltcgRate:12.5,eqExempt:125000,basicExempt:400000,rebateLimit:1200000,cess:4,slabLimits:"400000,800000,1200000,1600000,2000000,2400000",slabRates:"0,5,10,15,20,25,30",
  npsAge:60,npsFee:0.2,npsTaxFree:60,npsExtraTax:"slab",epfGrow:"",npsGrow:"",ppfCap:150000,scssCap:3000000,scssPenalty:1,gCap:150,premBands:"60,65,70,75,80",
  startMixOn:false,mixEq:70,mixIntl:0,mixGold:0,mixDebt:30,gainIntl:"",gainGold:"",gainDebt:0,wdOrder:"prop",lifeInfl:0,lateAge2:85,latePct2:0,
  w1n:"",w1a:"",w1age:"",w2n:"",w2a:"",w2age:"",
  linkDebt:false,stressOn:false,stressFrom:"",stressYears:2,stressEq:-30,stressInfl:""
};
const EXPERT_KEYS=Object.keys(DEFAULTS).slice(Object.keys(DEFAULTS).indexOf("sims"));
const SIMPLE_KEYS=["mode","age","retAge","lifeAge","monthlyExp","savings","sip","sipStep","target","dependents","termCover","loans","healthCover","curveType","curveSd","curveFrom","curveRate","curveFloor","e1n","e1a","e1age","e2n","e2a","e2age","e3n","e3a","e3age"];
const PRESETS={
  findia:{inflMean:6,inflSD:2,eqMean:12,eqSD:18,debtMean:7,debtSD:2,intlMean:11,intlSD:17,goldMean:9,goldSD:15},
  cons:{inflMean:7,inflSD:2,eqMean:10,eqSD:15,debtMean:6,debtSD:2,intlMean:10,intlSD:17,goldMean:8,goldSD:15},
  pess:{inflMean:7.5,inflSD:2.5,eqMean:9,eqSD:20,debtMean:6,debtSD:2,intlMean:9,intlSD:18,goldMean:7,goldSD:16},
  opt:{inflMean:5.5,inflSD:1.5,eqMean:14,eqSD:18,debtMean:7.5,debtSD:1.5,intlMean:12,intlSD:17,goldMean:10,goldSD:15}
};
const DYN=["guardrails","vanguard","endow","hybrid","forego","ratchet"];
const RADIOS=["model","strategy"], CHECKS=["couple","taxSplit","indexTax","ltcgHike","medEvents","ltcOn","startMixOn","stressOn","linkDebt"];
const STRS=new Set(["mode","curveType","e1n","e2n","e3n","outlook","taxMode","r1inf","r2inf","a1n","a2n","a3n","a1m","a2m","a3m","i1grow","i2grow","g1n","g2n","g3n","g4n","r1n","r2n","i1n","i2n","slabLimits","slabRates","premBands","npsExtraTax","wdOrder","w1n","w2n"]);
const STORE_KEY="findia_v6";

/* ---------- form <-> values ---------- */
function setForm(v){
  for(const [k,val] of Object.entries(v)){
    if(k==="mode") continue;                      // the page itself decides the mode (Simple / Detailed / Expert)
    if(RADIOS.includes(k)){const r=document.querySelector(`input[name="${k}"][value="${val}"]`); if(r) r.checked=true; continue;}
    const el=$(k); if(!el) continue;
    if(CHECKS.includes(k)) el.checked=!!val;
    else { el.value=val; if(el.tagName==="SELECT"&&val!==""&&el.value!==String(val)){ const o=document.createElement("option"); o.value=String(val); o.textContent=String(val)+(k==="target"?"%":""); el.appendChild(o); el.value=String(val); } }
  }
  syncAll();
}
function getForm(){
  const v={};
  for(const k of Object.keys(DEFAULTS)){
    if(RADIOS.includes(k)){v[k]=(document.querySelector(`input[name="${k}"]:checked`)||{}).value||DEFAULTS[k];continue;}
    const el=$(k); if(!el) continue;
    if(CHECKS.includes(k)) v[k]=el.checked;
    else if(STRS.has(k)) v[k]=el.value;
    else v[k]=el.value===""?"":parseFloat(el.value);
  }
  return v;
}
function parseList(x){ if(Array.isArray(x)) return x; const a=String(x==null?"":x).split(/[,;\s]+/).filter(z=>z!=="").map(Number); return a.length&&a.every(isFinite)?a:null; }
function toParams(v0){
  const v={...v0};
  if(v.mode==="simple"){ for(const k of Object.keys(DEFAULTS)) if(!SIMPLE_KEYS.includes(k)) v[k]=DEFAULTS[k]; v.premium=0; v.health=0; }
  if(v.mode!=="expert") for(const k of EXPERT_KEYS) v[k]=DEFAULTS[k];       // expert settings only apply in Expert mode
  const p={...v};
  for(const k of Object.keys(DEFAULTS)) if(typeof DEFAULTS[k]==="number"){const x=v[k]; p[k]=(x===""||x==null||isNaN(x))?DEFAULTS[k]:x;}
  const n=x=>{const y=parseFloat(x);return isNaN(y)?null:y;};
  p.age=Math.round(p.age); p.retAge=Math.round(p.retAge); p.lifeAge=Math.round(p.lifeAge);
  p.spAge=Math.round(p.spAge); p.spLife=Math.round(p.spLife);
  if(p.retAge<p.age) p.retAge=p.age;
  p.goals=[1,2,3,4].map(j=>({name:v["g"+j+"n"]||("Goal "+j),amt:n(v["g"+j+"a"]),age:Math.round(n(v["g"+j+"age"])),infl:n(v["g"+j+"inf"])}))
    .filter(g=>g.amt>0&&g.age>=p.age);
  p.recur=[1,2].map(j=>{const from=n(v["r"+j+"from"]), to=n(v["r"+j+"to"]);
      return {name:v["r"+j+"n"]||("Cost "+j),amt:n(v["r"+j+"a"]),from:from==null?p.age:Math.round(from),to:to==null?200:Math.round(to),infl:v["r"+j+"inf"]!=="fixed"};})
    .filter(r=>r.amt>0);
  p.incomes=[1,2].map(j=>{const from=n(v["i"+j+"from"]), to=n(v["i"+j+"to"]), g=v["i"+j+"grow"];
      return {name:v["i"+j+"n"]||("Income "+j),amt:n(v["i"+j+"a"]),from:from==null?null:Math.round(from),to:to==null?null:Math.round(to),grow:g==="infl"?"infl":parseFloat(g)};})
    .filter(I=>I.amt>0);
  for(const j of [1,2]){const a=n(v["w"+j+"a"]), ag=n(v["w"+j+"age"]); if(a>0&&ag!=null&&Math.round(ag)>=p.age) p.goals.push({name:v["w"+j+"n"]||("Windfall "+j),amt:-a,age:Math.round(ag),infl:null});}
  p.slabLim=parseList(v.slabLimits); p.slabRt=parseList(v.slabRates); p.premBandsArr=parseList(v.premBands);
  /* how everyday spending changes with age: a research-based curve and costs that end (children leave home, a parent's care ends) */
  const CURVES={flat:{seg:[],floor:100},gentle:{seg:[[65,1]],floor:70},strong:{seg:[[65,2]],floor:50},phases:{seg:[[65,1],[75,2],[85,1]],floor:50}};
  if(CURVES[v.curveType]){ const C=CURVES[v.curveType]; p.curveSeg=C.seg; p.curveRate=C.seg.length?C.seg[0][1]:0; p.curveFrom=C.seg.length?C.seg[0][0]:65; p.curveFloor=C.floor; }
  else { p.curveRate=Math.max(0,Math.min(10,p.curveRate)); p.curveFrom=Math.round(p.curveFrom); p.curveFloor=Math.max(0,Math.min(100,p.curveFloor)); p.curveSeg=null; }
  p.curveSd=(p.curveRate>0)?Math.max(0,Math.min(6,parseFloat(v.curveSd)||0)):0;
  p.ends=[1,2,3].map(j=>({name:v["e"+j+"n"]||("Cost "+j),amt:n(v["e"+j+"a"]),age:Math.round(n(v["e"+j+"age"]))})).filter(e=>e.amt>0&&isFinite(e.age));
  p.startMix=v.startMixOn?[p.mixEq,p.mixIntl,p.mixGold,p.mixDebt].map(x=>x/100):null;
  p.modalAge=n(v.modalAge); p.gainIntl=n(v.gainIntl); p.gainGold=n(v.gainGold); p.epfGrow=n(v.epfGrow); p.npsGrow=n(v.npsGrow);
  p.stressFrom=n(v.stressFrom)==null?null:Math.round(n(v.stressFrom)); p.stressInfl=n(v.stressInfl);
  p.robustN=Math.min(10,Math.max(0,Math.round(p.robustN))); p.seed=Math.round(p.seed);
  p.sims=Math.min(20000,Math.max(100,Math.round(p.sims)));
  p.target=Math.min(99,Math.max(50,p.target));
  /* non-liquid assets: sold only when investments cannot pay; tax on gain assumed 12.5% + 4% cess */
  p.assets=[1,2,3].map(j=>{ const val=n(v["a"+j+"v"]); if(!(val>0)) return null;
    const g=n(v["a"+j+"g"]), cost=n(v["a"+j+"c"]), at=n(v["a"+j+"age"]);
    return {name:v["a"+j+"n"]||("Asset "+j),val,g:g==null?p.inflMean:g,cost:cost>=0&&cost!=null?Math.min(cost,val):val,tax:13,mode:["all","part","keep"].includes(v["a"+j+"m"])?v["a"+j+"m"]:"all",minAge:at==null?p.retAge:Math.round(at)}; }).filter(Boolean);
  /* optional year-by-year expense sheet (Detailed / Expert only): it feeds the monthly-expense box and the lump-sum costs */
  p.sheet=null;
  if(v.mode!=="simple"&&typeof FSheet!=="undefined"){
    const S=FSheet.load();
    if(S&&S.on&&S.rows.length){ const X=FSheet.expand(S);
      if(X.rows.length){ p.sheet=X; const mm=FSheet.baseMonthly(S,p.age,p.retAge); if(mm>0) p.monthlyExp=mm;
        p.goals=p.goals.filter(g=>g.amt<0); p.recur=[]; } }   // the sheet already holds goals and recurring costs
  }
  if(p.sheet){ p.ends=[]; p.curveRate=0; }                   // the sheet already sets spending year by year
  for(const e of p.ends) e.sh=p.monthlyExp>0?e.amt/p.monthlyExp:0;   // each ending cost as a share of the monthly expense
  return p;
}

/* ---------- formatting ---------- */
function short(x){
  if(x===Infinity) return "∞";
  if(!isFinite(x)) return "—";
  const a=Math.abs(x), sg=x<0?"−":"";
  if(a>=1e7) return sg+"₹"+(a/1e7).toFixed(2)+" Cr";
  if(a>=1e5) return sg+"₹"+(a/1e5).toFixed(2)+" L";
  return sg+"₹"+Math.round(a).toLocaleString("en-IN");
}
const pc=(x,d=1)=>isFinite(x)?(x*100).toFixed(d)+"%":"—";
function words(x){
  if(!x||isNaN(x)) return "";
  if(x>=1e7) return (x/1e7).toLocaleString("en-IN",{maximumFractionDigits:2})+" Crore";
  if(x>=1e5) return (x/1e5).toLocaleString("en-IN",{maximumFractionDigits:2})+" Lakh";
  return Math.round(x).toLocaleString("en-IN");
}
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

/* ---------- expense sheet (built on expenses.html) feeds the monthly-expense box ---------- */
function readRawBoxes(){ const o={}; ["g1a","g1age","g2a","g2age","g3a","g3age","g4a","g4age","r1a","r1from","r1to","r2a","r2from","r2to"].forEach(k=>{ const el=$(k); o[k]=el?el.value:""; }); return o; }
function syncSheet(){
  const box=$("sheetBox"); if(!box||typeof FSheet==="undefined") return;
  const S=FSheet.load(), age=parseFloat($("age").value), ret=parseFloat($("retAge").value), st=$("sheetStat"), exp=$("monthlyExp");
  const back="expenses.html?back="+encodeURIComponent((location.pathname.split("/").pop())||"calculator-detailed.html");
  const live=S&&S.on&&S.rows.length&&$("mode").value!=="simple"&&isFinite(age)&&isFinite(ret);
  exp.classList.toggle("fromsheet",!!live);
  const GB=["g1n","g1a","g1age","g1inf","g2n","g2a","g2age","g2inf","g3n","g3a","g3age","g3inf","g4n","g4a","g4age","g4inf","r1n","r1a","r1from","r1to","r1inf","r2n","r2a","r2from","r2to","r2inf"];
  GB.forEach(id=>{ const el=$(id); if(el){ el.disabled=!!live; el.style.opacity=live?".45":""; } });
  const gn=$("goalsSheetNote"); if(gn) gn.style.display=live?"block":"none";
  const miss=live?FSheet.missingFromSheet(readRawBoxes(),S):[];
  const put=h=>{ if(st.dataset.h!==h){ st.innerHTML=h; st.dataset.h=h; } };   // don't rebuild identical HTML: it would swallow a click in progress
  if(live){
    const m=FSheet.summary(S,age,ret); exp.value=Math.round(m.monthly);
    const bits=[`living <b>${short(m.monthly)}/month</b> in your first retirement year (today's money)`];
    if(m.edu>0) bits.push(`education ${short(m.edu)} in total`);
    if(m.vac>0) bits.push(`vacations ${short(m.vac)} in total`);
    if(m.lumpCount>0) bits.push(`${m.lumpCount} big purchase${m.lumpCount>1?"s":""} (${short(m.lumpTotal)})`);
    if(m.health) bits.push("health insurance & medical");
    put(`<span class="ok">✅ Filled from your expense sheet:</span> ${bits.join(" · ")}.<br>${miss.length?`<span class="warnline">⚠ ${miss.length} goal/recurring cost${miss.length>1?"s":""} typed in box 4 ${miss.length>1?"are":"is"} <b>not in your sheet yet</b> and would be ignored. <a href="${back}&import=1">Bring ${miss.length>1?"them":"it"} into the sheet</a>.</span><br>`:""}<span class="sm">Each category rises with its own inflation. Goals and recurring costs (box 4) are held in the sheet too, so those boxes are switched off${m.health?"; the premium and routine-medical boxes in box 4 are ignored":""}. The 'spending changes later in life' and 'survivor spends less' settings are replaced by the sheet. Type in the box above to use your own single number instead.</span><br>
      <a class="btn small" href="${back}">✏️ Edit sheet</a> <button type="button" class="btn small" data-act="off">Stop using sheet</button>`);
  } else if(S&&S.rows.length){
    put(`Your expense sheet is saved but <b>not in use</b> — the single number above is used. <button type="button" class="btn small green" data-act="on">Use my sheet</button> <a class="btn small" href="${back}">✏️ Edit sheet</a>`);
  } else {
    put(`Optional: split your spending into categories, give each its own inflation, and add costs that come back every few years — a new car, appliances, vacations. <a class="btn small green" href="${back}">🧮 Build expenses year by year</a>`);
  }
}
document.addEventListener("click",e=>{
  const b=e.target.closest&&e.target.closest("#sheetBox [data-act]"), a=e.target.closest&&e.target.closest("#sheetBox a");
  if(a&&!b) saveState();
  if(!b||typeof FSheet==="undefined") return;
  const S=FSheet.load(); if(!S) return; S.on=b.dataset.act==="on"; FSheet.save(S); syncSheet(); saveState();
});
/* typing in the monthly-expense box means "use my own number": the sheet is switched off */
(function(){ const el=$("monthlyExp"); if(el) el.addEventListener("input",e=>{
  if(!e.isTrusted||typeof FSheet==="undefined") return; const S=FSheet.load(); if(S&&S.on){ S.on=false; FSheet.save(S); } }); })();

/* ---------- live UI sync ---------- */
function syncAll(){
  const mode=$("mode").value||"simple";
  document.body.dataset.mode=mode;
  syncSheet();
  drawSpendPreview();
  $("mixBox").classList.toggle("show",$("startMixOn").checked);
  $("stressBox").classList.toggle("show",$("stressOn").checked);
  document.querySelectorAll(".words").forEach(w=>{
    const v=parseFloat($(w.dataset.for).value), m=parseFloat(w.dataset.mult||0);
    w.textContent=v>0?("= ₹"+words(v)+(m?" · ₹"+words(v*m)+" a year":"")):"";
  });
  const strat=(document.querySelector('input[name="strategy"]:checked')||{}).value;
  document.querySelectorAll(".cond[data-strat]").forEach(c=>c.classList.toggle("show",c.dataset.strat.split(" ").includes(strat)));
  document.querySelectorAll(".cond[data-tax]").forEach(c=>c.classList.toggle("show",c.dataset.tax===$("taxMode").value));
  $("coupleBox").classList.toggle("show",$("couple").checked);
  $("evBox").classList.toggle("show",$("medEvents").checked);
  $("ltcBox").classList.toggle("show",$("ltcOn").checked);
  const hist=(document.querySelector('input[name="model"]:checked')||{}).value==="hist";
  $("eqInputs").style.opacity=hist?.45:1;
  $("eqInputs").title=hist?"Ignored in historical mode — Indian equity comes from Nifty data":"";
  const retired=parseFloat($("retAge").value)<=parseFloat($("age").value);
  $("sipNoteLive").style.display=retired?"":"none";
}
document.addEventListener("input",syncAll);
document.addEventListener("change",syncAll);
/* keep what the user typed when they move between the three calculator pages or refresh */
function saveState(){ try{localStorage.setItem(STORE_KEY,JSON.stringify(getForm()));}catch(e){} }
let _sv=null; document.addEventListener("input",()=>{clearTimeout(_sv);_sv=setTimeout(saveState,500);});
addEventListener("pagehide",saveState);
document.querySelectorAll(".modebar a, a[data-keep]").forEach(a=>a.addEventListener("click",saveState));
addEventListener("themechange",()=>{ if(LAST) render(LAST); });
document.querySelectorAll("[data-preset]").forEach(b=>b.addEventListener("click",()=>setForm(PRESETS[b.dataset.preset])));
$("reseed").addEventListener("click",()=>{$("seed").value=Math.floor(Math.random()*1e6);});
$("resetBtn").addEventListener("click",()=>{const m=$("mode").value; if(typeof FSheet!=="undefined"){const S=FSheet.load(); if(S){S.on=false;FSheet.save(S);}}setForm({...DEFAULTS,mode:m});try{localStorage.removeItem(STORE_KEY);}catch(e){} history.replaceState(null,"",location.pathname);});
$("themeBtn").addEventListener("click",()=>{
  const r=document.documentElement, dark=r.dataset.theme?r.dataset.theme==="dark":matchMedia("(prefers-color-scheme: dark)").matches;
  r.dataset.theme=dark?"light":"dark"; try{localStorage.setItem("findia_theme",r.dataset.theme);}catch(e){}
  if(LAST) render(LAST);
});
$("shareBtn").addEventListener("click",async()=>{
  const payload=getForm();
  if(typeof FSheet!=="undefined"){ const S=FSheet.load(); if(S&&S.on&&S.rows.length) payload._sheet=S; }
  const url=location.origin+location.pathname+"#"+btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  history.replaceState(null,"",url);
  try{await navigator.clipboard.writeText(url);$("status").textContent="Share link copied!";}catch(e){$("status").textContent="Link is in your address bar — copy it from there.";}
});

/* ---------- run ---------- */
let LAST=null; const charts={};
const tick=()=>new Promise(r=>setTimeout(r,15));
let RAW={};

/* ---------- how everyday spending changes with age: wording and a small live chart ---------- */
function spendPatternText(p){
  const bits=[];
  if(p.curveSeg&&p.curveSeg.length>1){ const sg=p.curveSeg; bits.push(`falls in three phases (in today's money): about ${sg[0][1]}% a year from age ${sg[0][0]}, ${sg[1][1]}% a year from ${sg[1][0]} and ${sg[2][1]}% a year from ${sg[2][0]}, down to ${Math.round(p.curveFloor)}% of its starting level at most`); }
  else if(p.curveRate>0) bits.push(`falls about ${p.curveRate}% a year (in today's money) after age ${p.curveFrom}, down to ${Math.round(p.curveFloor)}% of its starting level at most`);
  if(p.curveRate>0&&p.curveSd>0) bits.push(`the age at which each phase starts is varied by about ±${p.curveSd} years from one simulated future to the next`);
  if(p.latePct) bits.push(`${p.latePct>0?"rises":"falls"} ${Math.abs(p.latePct)}% from age ${p.lateAge}`);
  for(const e of (p.ends||[])) bits.push(`${short(e.amt)} a month for “${e.name}” stops at age ${e.age}`);
  return bits.length?bits.join("; "):"";
}
function drawSpendPreview(){
  const box=$("spendPrev"); if(!box) return;
  let p; try{ p=toParams(getForm()); }catch(e){ return; }
  const a0=Math.max(p.age,Math.min(p.retAge,p.lifeAge-1)), a1=p.lifeAge, m0=p.monthlyExp;
  const dep=parseFloat(($("dependents")||{}).value)||0;
  if(!(m0>0)||!(a1>a0)){ box.innerHTML=""; return; }
  const pts=[]; for(let a=a0;a<=a1;a++) pts.push([a,m0*spendFactor(p,a)]);
  const sdv=p.curveSd||0, bandLo=[], bandHi=[];
  if(sdv>0) for(let a=a0;a<=a1;a++){ const u=m0*spendFactor(p,a,1), w=m0*spendFactor(p,a,-1); bandLo.push([a,Math.min(u,w)]); bandHi.push([a,Math.max(u,w)]); }
  const REF=[["Gentle",{curveSeg:[[65,1]],curveFloor:70},"gentle"],["Stronger",{curveSeg:[[65,2]],curveFloor:50},"strong"],["Three phases",{curveSeg:[[65,1],[75,2],[85,1]],curveFloor:50},"phases"]].filter(r=>r[2]!==$("curveType").value);
  const refPts=REF.map(r=>{ const q={...p,...r[1],curveRate:r[1].curveSeg[0][1],curveSd:0,ends:[],latePct:0,lateAge:999}; const o=[]; for(let a=a0;a<=a1;a++) o.push([a,m0*spendFactor(q,a)]); return [r[0],o]; });
  const flat=pts.some(x=>Math.abs(x[1]-m0)>1);
  const W=Math.max(280,Math.round(box.clientWidth-24)||600),H=Math.round(Math.min(230,Math.max(170,W*0.42))),L=54,R=12,T=12,B=28, ymax=m0*1.08, ymin=0;
  const X=a=>L+(a-a0)/(a1-a0)*(W-L-R), Y=v=>T+(1-(v-ymin)/(ymax-ymin))*(H-T-B);
  let d="M"+pts.map(x=>X(x[0]).toFixed(1)+","+Y(x[1]).toFixed(1)).join(" L");
  const pth=o=>"M"+o.map(x=>X(x[0]).toFixed(1)+","+Y(x[1]).toFixed(1)).join(" L");
  const band=sdv>0?`<path d="${pth(bandHi)} L${bandLo.slice().reverse().map(x=>X(x[0]).toFixed(1)+","+Y(x[1]).toFixed(1)).join(" L")} Z" fill="var(--brand)" opacity=".18"/>`:"";
  const refs=refPts.map(([nm,o])=>`<path d="${pth(o)}" fill="none" stroke="var(--muted)" stroke-width="1.2" stroke-dasharray="2 3" opacity=".75"/>`).join("");
  const area=d+` L${X(a1).toFixed(1)},${Y(0)} L${X(a0).toFixed(1)},${Y(0)} Z`;
  let g=""; for(const f of [0,.5,1]){ const v=m0*f; g+=`<line x1="${L}" x2="${W-R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="var(--line)"/><text x="${L-6}" y="${(Y(v)+4).toFixed(1)}" text-anchor="end" font-size="12" fill="var(--muted)">${short(v)}</text>`; }
  const step=Math.max(1,Math.ceil((a1-a0)/(W<420?5:8))); for(let a=a0;a<=a1;a+=step) g+=`<text x="${X(a).toFixed(1)}" y="${H-10}" text-anchor="middle" font-size="12" fill="var(--muted)">${a}</text>`;
  const last=pts[pts.length-1][1], mid=pts.find(x=>x[0]>=Math.min(75,a1))||pts[pts.length-1];
  const svg=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly everyday spending by age, in today's money" width="${W}" height="${H}" style="max-width:100%;height:auto;display:block">${g}<path d="${area}" fill="var(--brand-soft)" opacity=".8"/>${band}${refs}<line x1="${L}" x2="${W-R}" y1="${Y(m0).toFixed(1)}" y2="${Y(m0).toFixed(1)}" stroke="var(--muted)" stroke-dasharray="5 4"/><path d="${d}" fill="none" stroke="var(--brand)" stroke-width="2.6"/></svg>`;
  let note;
  if(flat) note=`Everyday spending goes from <b>${short(pts[0][1])}</b> a month at ${a0} to <b>${short(mid[1])}</b> at ${mid[0]} and <b>${short(last)}</b> at ${a1}, all in today's money (dashed line = no change). Health costs are separate and are not in this line.`;
  else note=`Flat: every year in retirement uses <b>${short(m0)}</b> a month in today's money. Pick a gentle or stronger decline, or add costs that will stop, to see how your spending may change.`;
  const nudge=(dep>0&&!p.ends.length&&p.curveRate===0)?`<div class="hint" style="margin-top:6px">You listed ${dep} dependent${dep>1?"s":""}. If their costs will stop one day (children leaving home, a parent's care ending), add them below.</div>`:"";
  const legend=flat?`<div class="hint" style="margin-top:4px"><b style="color:var(--brand)">━</b> your choice${sdv>0?` &nbsp; <span style="background:var(--brand);opacity:.3;padding:0 8px"> </span> range when the timing differs by ±${sdv} years`:""}${refPts.length?` &nbsp; <b>┈</b> other patterns for comparison: ${refPts.map(r=>r[0]).join(", ")}`:""}</div>`:"";
  box.innerHTML=`<div class="prevhead">Your spending by age <span class="muted">(₹ a month, today's money)</span></div>${svg}${legend}<div class="hint" style="margin-top:4px">${note}</div>${nudge}`;
  const ct=$("curveTiming"); if(ct) ct.classList.toggle("show",$("curveType").value!=="flat");
  const cf=$("curveCustom"); if(cf) cf.classList.toggle("show",$("curveType").value==="custom");
}
window.addEventListener("resize",()=>{ clearTimeout(window.__spT); window.__spT=setTimeout(drawSpendPreview,150); });
function validate(p){
  if(p.lifeAge<=p.age) return "'Plan till age' must be more than your age.";
  if(p.retAge>=p.lifeAge) return "Retirement age must be before 'Plan till age'.";
  if(p.monthlyExp<=0) return "Enter your monthly expense.";
  for(const [j,e] of p.ends.entries()){ const nm=e.name||("Cost "+(j+1)); if(e.age<p.age) return `${nm}: the age it ends (${e.age}) is before your current age. Enter your age when it stops, or leave the row empty.`; if(e.age>p.lifeAge) return `${nm}: it ends after your plan age. Leave the row empty if it never ends.`; }
  if(p.ends.reduce((a,e)=>a+e.amt,0)>p.monthlyExp*0.98) return "The costs that end add up to nearly all of your monthly expense. They are meant to be a part of it, such as a child's share. Please check the amounts.";
  if(p.curveType==="custom"&&!(p.curveRate>=0&&p.curveRate<=10)) return "Spending decline: enter a yearly decline between 0 and 10 percent.";
  if(p.couple&&p.spLife<=p.spAge) return "Spouse's 'plan till' age must be more than spouse's age.";
  if(p.eqPre+p.goldPct>100||p.eqRet+p.goldPct>100) return "Equity % + gold % can't be more than 100.";
  const bad=(k,lo,hi)=>{const x=p[k]; return !(isFinite(x)&&x>=lo&&x<=hi);};
  for(const [k,lo,hi,nm] of [["savings",0,1e12,"Investments"],["sip",0,1e8,"SIP"],["epfBal",0,1e12,"EPF balance"],["ppfBal",0,1e12,"PPF balance"],["npsBal",0,1e12,"NPS balance"],["epfMonthly",0,1e7,"EPF monthly"],["npsMonthly",0,1e7,"NPS monthly"],["ppfYearly",0,1e8,"PPF yearly"],["scss",0,1e10,"SCSS"],["legacy",0,1e12,"Legacy"],["sipStep",-20,50,"SIP step-up"],["npsEq",0,100,"NPS equity %"],["npsLump",0,100,"NPS lump sum %"],["inflMean",-5,40,"Inflation"],["inflSD",0,20,"Inflation volatility"],["eqSD",0,80,"Equity volatility"],["debtSD",0,30,"Debt volatility"],["intlSD",0,80,"International volatility"],["goldSD",0,80,"Gold volatility"],["eqMean",-20,50,"Equity return"],["debtMean",-5,30,"Debt return"],["eqGainPct",0,99,"Unrealised gain %"]])
    if(bad(k,lo,hi)) return `${nm}: value looks wrong (allowed ${lo} to ${hi}). Nothing has been changed silently — please correct it.`;
  if(p.eqEnd+p.goldPct>100) return "Equity at plan end + gold can't be more than 100%.";
  for(const [k,hi,nm] of [["dependents",15,"Number of dependents"],["termCover",1e11,"Term cover"],["loans",1e11,"Loans"],["healthCover",1e10,"Health cover"]]) if(!(p[k]>=0&&p[k]<=hi)) return `${nm}: enter 0 or a positive number (allowed up to ${hi}).`;
  for(const j of [1,2,3,4]) if(RAW["g"+j+"a"]!==""&&parseFloat(RAW["g"+j+"a"])<0) return `Goal ${j}: the amount can't be negative. (Windfalls such as an inheritance go in the Expert page's “Windfalls” box.)`;
  for(const j of [1,2]) if(RAW["r"+j+"a"]!==""&&parseFloat(RAW["r"+j+"a"])<0) return `Recurring cost ${j}: the amount can't be negative.`;
  for(const j of [1,2,3]){ const v=parseFloat(RAW["a"+j+"v"]), g=parseFloat(RAW["a"+j+"g"]), c=parseFloat(RAW["a"+j+"c"]);
    if(RAW["a"+j+"v"]!==""&&!(v>=0)) return `Asset ${j}: “Worth today” can't be negative.`;
    if(RAW["a"+j+"c"]!==""&&!(c>=0)) return `Asset ${j}: “Price you paid” can't be negative — enter the rupees you paid, not a year.`;
    if(RAW["a"+j+"g"]!==""&&!(g>=-20&&g<=30)) return `Asset ${j}: “Rises by” should be between −20 and 30 percent a year (a negative number means the asset loses value).`; }
  if(p.age<18||p.age>95) return "Your age should be between 18 and 95.";
  if(RAW.mode==="expert"){
    if(!p.slabLim||!p.slabRt) return "Tax slabs: enter numbers separated by commas.";
    if(p.slabRt.length!==p.slabLim.length+1) return `Tax slabs: ${p.slabLim.length} limits need ${p.slabLim.length+1} rates (you gave ${p.slabRt.length}).`;
    if(p.slabLim.some((x,i)=>i&&x<=p.slabLim[i-1])||p.slabLim.some(x=>x<0)) return "Tax slab limits must be increasing.";
    if(p.slabRt.some(x=>x<0||x>100)) return "Tax slab rates must be between 0 and 100.";
    if(!p.premBandsArr) return "Premium jump ages: enter ages separated by commas.";
    if(p.startMix&&Math.abs(p.startMix.reduce((a,b)=>a+b,0)-1)>0.005) return "Current portfolio mix must add up to 100%.";
    if(p.stressOn&&p.stressFrom!=null&&p.stressFrom<p.age) return "Stress test start age can't be before your current age.";
    for(const [k,lo,hi,nm] of [["dfT",2.5,100,"Fat-tail d.f."],["rhoIntl",-0.99,0.99,"Correlation"],["rhoED",-0.99,0.99,"Correlation"],["rhoIE",-0.99,0.99,"Correlation"],["rhoGE",-0.99,0.99,"Correlation"],["blockLen",1,25,"Block length"],["gompB",2,30,"Lifespan spread"],["ltcgRate",0,100,"LTCG rate"],["cess",0,30,"Cess"],["npsAge",40,80,"NPS withdrawal age"]])
      if(bad(k,lo,hi)) return `${nm}: value out of range (${lo} to ${hi}).`;
    if(p.modalAge!=null&&(p.modalAge<p.age+1||p.modalAge>120)) return "Most likely age at death must be above your age and below 120.";
  }
  if(RAW.mode!=="simple"){
  for(const j of [1,2,3,4]) if(parseFloat(RAW["g"+j+"a"])>0&&!(parseFloat(RAW["g"+j+"age"])>=p.age)) return `Goal ${j}: enter the age it happens (it must be your current age or later).`;
  for(const j of [1,2]) if(parseFloat(RAW["i"+j+"a"])>0&&parseFloat(RAW["i"+j+"to"])<parseFloat(RAW["i"+j+"from"])) return `Income ${j}: "Until age" must not be before "From age".`;
  for(const j of [1,2]) if(parseFloat(RAW["r"+j+"a"])>0&&parseFloat(RAW["r"+j+"to"])<parseFloat(RAW["r"+j+"from"])) return `Recurring cost ${j}: "To age" must not be before "From age".`;
  if(p.incomes.some(I=>I.amt>0&&I.from>150)) return "Check the 'From age' of your income.";
  }
  return null;
}
$("runBtn").addEventListener("click",async()=>{
  const v=getForm(); RAW=v; const p=toParams(v), err=validate(p);
  if(err){$("status").textContent="⚠ "+err;return;}
  try{localStorage.setItem(STORE_KEY,JSON.stringify(v));}catch(e){}
  $("runBtn").disabled=true;
  const st=$("status"), t0=performance.now();
  try{
    st.textContent=`Simulating ${p.sims.toLocaleString("en-IN")} market futures…`; await tick();
    const P=genPaths(p), main=runAll(p,P,null,true), tgt=p.target/100, nS=Math.min(P.n,2000), pre=p.retAge>p.age;
    st.textContent="Finding your safe monthly spend…"; await tick();
    const safeExp=solve(p,P,"expense",tgt,nS);
    let needSip=null, earliest=null, extra=null, sipTable=null;
    if(pre){
      st.textContent="Finding the SIP you need…"; await tick(); needSip=solve(p,P,"sip",tgt,nS);
      st.textContent="Finding your earliest retirement age…"; await tick(); earliest=solveRetAge(p,P,tgt,nS);
      const H0=horizon(p), cand=[...new Set([p.retAge-5,p.retAge-2,p.retAge,p.retAge+2,p.retAge+5,earliest].filter(a=>a!=null&&a>p.age&&a<H0.planEnd))].sort((x,y)=>x-y);
      sipTable=[];
      for(const a of cand){ st.textContent=`Working out SIP needed to retire at ${a}…`; await tick();
        sipTable.push([a,a===p.retAge?needSip:solve({...p,retAge:a},P,"sip",tgt,nS)]); }
    }
    st.textContent="Finding extra investment needed…"; await tick(); extra=solve(p,P,"extra",tgt,nS);
    let stab=null;
    if(p.robustN>0){ stab=[]; for(let r=1;r<=p.robustN;r++){ st.textContent=`Stability check ${r} of ${p.robustN} (different random draw)…`; await tick();
      const p2={...p,seed:p.seed+1000*r}; stab.push(runAll(p2,genPaths(p2),null,false).success); } }
    let noSell=null;
    if(p.assets.length){ st.textContent="Comparing with and without selling your assets…"; await tick(); noSell=runAll({...p,assets:p.assets.map(a=>({...a,mode:"keep"}))},P,null,false); }
    let prot=null; try{ st.textContent="Checking family protection…"; await tick(); prot=protectionCalc(p,tgt); }catch(e){ console.error(e); }
    LAST={p,P,main,safeExp,needSip,earliest,extra,sipTable,mode:v.mode,stab,nS,raw:v,noSell,prot};
    render(LAST);
    st.textContent="Done in "+((performance.now()-t0)/1000).toFixed(1)+"s";
    $("results").scrollIntoView({behavior:"smooth",block:"start"});
  }catch(e){console.error(e);st.textContent="Something went wrong: "+e.message;}
  $("runBtn").disabled=false;
});

function cssVar(n){return getComputedStyle(document.documentElement).getPropertyValue(n).trim();}
function drawChart(id,cfg){ if(typeof Chart==="undefined") return;   /* numbers still show if the chart library is missing */
  if(charts[id]) charts[id].destroy(); charts[id]=new Chart($(id),cfg); }
const retLine=(idx)=>({id:"retLine",afterDatasetsDraw(c){
  if(idx<=0) return; const x=c.scales.x.getPixelForValue(idx), {top,bottom}=c.chartArea, g=c.ctx;
  g.save(); g.strokeStyle=cssVar("--muted"); g.setLineDash([5,4]); g.lineWidth=1.5; g.beginPath(); g.moveTo(x,top); g.lineTo(x,bottom); g.stroke();
  g.fillStyle=cssVar("--muted"); g.font="12px system-ui"; g.fillText("Retire",x+4,top+12); g.restore();}});

/* ---------- plan summary (top of results) + heirs call-out + downloadable report ---------- */
const HEIR_KEY="findia_heir";
const lsGet=k=>{try{return localStorage.getItem(k);}catch(e){return null;}}, lsSet=(k,v)=>{try{localStorage.setItem(k,v);}catch(e){}};

function saveBaseline(R){
  const {p,P,main}=R, n=Math.min(300,main.n), Hz=horizon(p), len=Math.min(Hz.planIdx+1,60);
  const by=Array.from({length:len+1},()=>[]);
  const start=(p.savings||0)+(p.epfBal||0)+(p.ppfBal||0)+(p.npsBal||0);
  const order=LAST&&LAST.order?LAST.order:null, step=Math.max(1,Math.floor(main.n/n));
  for(let s=0;s<main.n&&by[0].length<n;s+=step){
    const r=simulate(p,P,s,null,null,true); by[0].push(start);
    for(let k=1;k<=len;k++){ const x=r.rows[k-1]; by[k].push(x?(x.V[0]+x.V[1]+x.V[2]+x.V[3]+x.S+x.accts):0); }
  }
  const q=(a,f)=>{const b=a.slice().sort((x,y)=>x-y);return Math.round(b[Math.min(b.length-1,Math.floor(f*(b.length-1)))]);};
  const d=new Date(), iso=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
  const base={date:iso,age:p.age,retAge:p.retAge,lifeAge:p.lifeAge,monthlyExp:Math.round(p.monthlyExp||0),sip:Math.round(p.sip||0),start:Math.round(start),
    success:Math.round(main.success*1000)/10,mode:RAW.mode||document.body.dataset.mode,
    p10:by.map(a=>q(a,0.1)),p50:by.map(a=>q(a,0.5)),p90:by.map(a=>q(a,0.9))};
  let old={v:1,baseline:null,checkins:[]}; try{ const o=JSON.parse(lsGet("findia_myplan_v1")); if(o&&o.v===1) old=o; }catch(e){}
  old.baseline=base; lsSet("findia_myplan_v1",JSON.stringify(old));
  const m=$("repPlanMsg"); m.style.display="block";
  m.innerHTML='✅ Saved as your plan in this browser. <a href="my-plan.html">Open My plan →</a> to add check-ins and download a plan file.';
}
const EQDEBT_NOTE="“Equity” here means a blended mix of pure equity, hybrid and multi-asset type investments; “debt” means a mix of fixed-return options such as FDs, government bonds and similar. We never name or recommend funds or products. To understand how such returns can be targeted, please speak to a SEBI-registered investment adviser.";
function parseMoney(s){
  s=String(s==null?"":s).replace(/[₹,\s]/g,"").toLowerCase(); const m=s.match(/^(\d*\.?\d+)(k|l|lac|lakh|lakhs|cr|crore|crores)?$/); if(!m) return NaN;
  let v=parseFloat(m[1]); const u=m[2]; if(u==="k") v*=1e3; else if(u&&u[0]==="l") v*=1e5; else if(u&&u.slice(0,2)==="cr") v*=1e7; return Math.round(v);
}
function heirThreshold(p){ const v=parseFloat(lsGet(HEIR_KEY)); if(isFinite(v)&&v>=0) return v; return p.legacy>0?p.legacy:10000000; }
function heirChance(R,L){ const e=R.main.estate; let c=0; for(let i=0;i<e.length;i++) if(e[i]>=L-1) c++; return c/e.length; }
function heirStats(R){ const e=Array.from(R.main.estate).sort((a,b)=>a-b); return {p10:pct(e,.1),p50:pct(e,.5),p90:pct(e,.9)}; }
function assetInsights(R){
  const {p,main,noSell}=R; if(!p.assets||!p.assets.length||!main.assetSale) return null;
  const n=main.n, yr0=new Date().getFullYear(), lines=[];
  p.assets.forEach((a,q)=>{
    const ages=Array.from(main.assetSale[q]).filter(x=>x>=0).sort((x,y)=>x-y);
    if(a.mode==="keep") lines.push(`<b>${a.name}</b> (${short(a.val)} today): kept for your heirs — never sold.`);
    else if(!ages.length) lines.push(`<b>${a.name}</b> (${short(a.val)} today): in none of the simulated futures did you need to sell it.`);
    else { const m=pct(ages,.5); lines.push(`<b>${a.name}</b> (${short(a.val)} today): you would need to sell it in <b>${Math.round(ages.length/n*100)}%</b> of futures — typically around <b>age ${m} (${yr0+m-p.age})</b>${ages.length>3?`, and by age ${pct(ages,.1)} in the less lucky ones`:""}.`); } });
  return {lines, withSale:main.success, without:noSell?noSell.success:null};
}
function buildSummary(R){
  const {p,main,safeExp,needSip,earliest,extra}=R, H=horizon(p), tgt=p.target/100, pre=p.retAge>p.age, succ=main.success, n=main.n;
  const L=heirThreshold(p), pH=heirChance(R,L), hs=heirStats(R), ai=assetInsights(R);
  const paras=[], steps=[];
  paras.push(`You are ${p.age}, plan to retire at ${p.retAge} and spend about <b>${short(p.monthlyExp)} a month</b> in today's money${p.sheet?" (from your expense sheet)":""}. You have ${short(p.savings)} invested${pre&&p.sip>0?` and add ${short(p.sip)} a month`:""}.`);
  { const sp=spendPatternText(p); if(sp) paras.push(`You told us that your everyday spending changes with age: it ${sp}. Everything else, including health costs, follows your other settings. If you leave this out, spending stays the same every year, which is the more cautious choice.`); }
  paras.push(`In ${n.toLocaleString("en-IN")} simulated market futures your money lasts till age ${H.planEnd} in <b>${pc(succ,0)}</b> of them (your target is ${p.target}%), so you are <b>${succ>=tgt?"on track":succ>=0.75?"close, but short of your target":"short of your target"}</b>.`);
  { const med=a=>{const b=Array.from(a).filter(x=>isFinite(x)&&x>0).sort((x,y)=>x-y);return b.length?b[Math.floor(b.length/2)]:NaN;};
    const w0=main.need0/med(main.corpusAtRet), yrs=H.planEnd-p.retAge;
    if(isFinite(w0)&&w0>0&&w0<1&&yrs>0){
      const rel=w0*100<3?"below":w0*100<=3.5?"inside":"above", X=pc(w0,1);
      const tail=rel==="above"?" That is only workable if your other income (EPF, NPS, rent and so on) carries part of the load, markets are kind, or you are willing to trim spending in bad years."
        :rel==="below"?" That leaves a cushion, at the cost of living more lightly than you might need to.":" That is a middle-of-the-road starting rate.";
      paras.push(`<b>A sanity check.</b> In your first year of retirement you would draw about <b>${X}</b> of the typical portfolio you will have then. Research on Indian market data suggests about <b>3.0–3.5%</b> for a 30-year retirement (<a href="https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4697720" target="_blank" rel="noopener">Raju &amp; Saraogi, 2024</a>) and around 3%, or 2.6% for cautious investors, in an earlier study (<a href="https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4216077" target="_blank" rel="noopener">Saraogi, 2022</a>), so you are <b>${rel}</b> that range.${tail} Your plan runs ${yrs} years, and those studies used 25–35 years, mostly with up to half in equity, so treat this as a rough check, not a rule.`);
    } }
  if(DYN.includes(p.strategy)&&main.minF){
    const mf=Array.from(main.minF), nn=mf.length, share=x=>mf.filter(v=>v<x).length/nn, b=Array.from(mf).sort((x,y)=>x-y), lo=b[Math.floor(0.1*(nn-1))];
    const name=({guardrails:"guardrails",vanguard:"percentage-band",endow:"endowment",hybrid:"endowment-blend",forego:"skip-inflation",ratchet:"ratchet"})[p.strategy];
    paras.push(`<b>The price of flexible spending.</b> With the ${name} rule, “money lasts” is only half the story, because spending moves with the market. In <b>${pc(share(0.9),0)}</b> of futures spending drops below 90% of your plan at some point, in <b>${pc(share(0.8),0)}</b> below 80%, and in the unluckiest 10% your lowest year is <b>${pc(lo,0)}</b> of plan or less. Counting a plan as failed when spending stays under two-thirds of plan for a third of retirement, the success rate is <b>${pc(main.modSuccess,0)}</b> (against ${pc(succ,0)} for simply not running out).${p.strategy==="ratchet"?" The ratchet only ever raises spending, so it protects the downside no better than fixed spending.":""} Research on Indian data finds that rules which cut after bad markets protect the portfolio best, at the cost of a bumpier income (<a href="https://papers.ssrn.com/sol3/papers.cfm?abstract_id=5381648" target="_blank" rel="noopener">Saraogi, 2025</a>).`);
  }
  if(succ>=tgt){
    steps.push(`Keep going${pre&&needSip!=null&&isFinite(needSip)&&needSip>0?`: invest at least <b>${short(needSip)} a month</b>`:""}. You could spend up to <b>${short(safeExp)} a month</b> and still meet your ${p.target}% target.`);
    if(pre&&earliest!=null&&earliest<p.retAge) steps.push(`You could retire as early as <b>${earliest}</b>.`);
  } else {
    const opts=[]; if(pre&&needSip!=null&&isFinite(needSip)) opts.push(`raise your SIP to <b>${short(needSip)}</b> a month`);
    if(pre&&earliest!=null) opts.push(`retire at <b>${earliest}</b>`); opts.push(`cut spending to <b>${short(safeExp)}</b> a month`);
    if(isFinite(extra)&&extra>0) opts.push(`invest <b>${short(extra)}</b> more today`);
    steps.push(`Close the gap with any one of: ${opts.join("; ")}.`);
  }
  if(ai&&ai.without!=null&&p.assets.some(a=>a.mode!=="keep")) steps.push(`Plan to sell your assets <b>only if needed</b>: success is ${pc(ai.without,0)} without selling and ${pc(ai.withSale,0)} when you sell them as needed.`);
  steps.push(`Keep health insurance in place before 60 — premiums and medical costs rise faster than prices.`);
  if(p.strategy==="static"||succ>=tgt) steps.push(`Hold 2–3 years of expenses in debt or FD so you never sell shares in a crash.`);
  steps.push(`Re-run this plan every year, or after a job change, a big purchase or a health event.`);
  return {paras,steps,L,pH,hs,ai};
}
const stripTags=h=>String(h).replace(/<br\s*\/?>/g,"\n").replace(/<[^>]+>/g,"").replace(/&amp;/g,"&");
const crStr=v=>short(v);

/* ---------- Protection check: term cover and health cover (educational) ---------- */
const HEALTH_BENCH=[500000,800000];   // a serious hospital stay in an Indian city, today's money (planning range for this check only)
function protectionCalc(p,tgt){
  const dep=p.dependents||0, loans=p.loans||0, cover=p.termCover||0, hc=p.healthCover||0;
  const entered=dep>0||loans>0||cover>0||hc>0||p.couple;
  const surv=(p.survPct>0?p.survPct:70)/100;
  const R={entered,dep,loans,cover,hc,surv:Math.round(surv*100),needMin:null,needFull:null,years:0,toAge:null,mode:"none"};
  if(p.couple||dep>0){
    // the family is assumed NOT to earn: they are supported for the whole period, using today's savings first
    const sAge=p.couple?p.spAge:p.age, sLife=p.couple?p.spLife:p.lifeAge;
    R.mode=p.couple?"spouse":"dependents"; R.years=sLife-sAge; R.toAge=sLife;
    if(R.years>=2){
      const need=sv=>{ const p2={...p,couple:false,age:sAge,retAge:sAge,lifeAge:sLife,monthlyExp:p.monthlyExp*sv,sip:0,sipStep:0,incomes:[],legacy:0,stressOn:false,sims:1500,robustN:0};
        const P2=genPaths(p2); return solve(p2,P2,"extra",tgt,Math.min(P2.n,1200)); };
      R.needMin=need(surv); R.needFull=need(1);
    }
  }
  R.min=R.needMin!=null&&isFinite(R.needMin)?R.needMin+loans:(R.needMin==null&&loans>0?loans:null);
  R.sug=R.needFull!=null&&isFinite(R.needFull)?R.needFull+loans:(R.needFull==null&&loans>0?loans:null);
  const yrs=Math.max(0,p.retAge-p.age), hi=(p.healthInfl||9)/100, g=Math.pow(1+hi,yrs), g70=Math.pow(1+hi,Math.max(0,70-p.age));
  R.hLo=HEALTH_BENCH[0]; R.hHi=HEALTH_BENCH[1]; R.hRetLo=R.hLo*g; R.hRetHi=R.hHi*g; R.h70Lo=R.hLo*g70; R.h70Hi=R.hHi*g70; R.hi=p.healthInfl||9;
  return R;
}
function protHtml(R,plain){
  const q=R.prot; if(!q) return "";
  const L=[];
  if(!q.entered){
    L.push("You haven't told us about dependents, loans or insurance, so there is nothing to check yet. Add them in the “Protection check” box and calculate again to see how much term cover your family might need.");
  } else {
    if(q.mode!=="none"&&q.years>=2){
      const who=q.mode==="spouse"?"your spouse":"your dependents";
      L.push(`<b>What we assume:</b> ${who} would <b>not</b> earn an income, and must be supported for ${q.years} years (to age ${q.toAge}), using your existing savings first. Your SIP stops, and your own spending drops out.`);
    }
    if(q.sug!=null){
      const parts=[];
      if(q.needFull!=null&&isFinite(q.needFull)){
        parts.push(q.needMin===0?`At ${q.surv}% of today's spending, your existing savings already carry them, so there is no extra cover needed for bare survival.`
          :`At ${q.surv}% of today's spending (the minimum), they would need about <b>${crStr(q.needMin)}</b> more than your savings.`);
        parts.push(`To keep <b>today's full lifestyle</b>, they would need about <b>${crStr(q.needFull)}</b> more than your savings.`);
      }
      if(q.loans>0) parts.push(`Add <b>${crStr(q.loans)}</b> to clear loans.`);
      L.push(parts.join(" ")+` <b>Suggested term cover: about ${crStr(q.sug)}</b>${q.min!=null&&q.min>0&&q.min<q.sug?` (minimum about ${crStr(q.min)})`:""}.`);
      if(q.cover>0){
        if(q.cover>=q.sug) L.push(`You told us you have <b>${crStr(q.cover)}</b> of term cover, which looks <b>sufficient</b> (about ${crStr(q.cover-q.sug)} above the suggestion).`);
        else if(q.min!=null&&q.cover>=q.min) L.push(`You told us you have <b>${crStr(q.cover)}</b> of term cover. That covers the minimum, but you may be <b>short by about ${crStr(q.sug-q.cover)}</b> of the full-lifestyle suggestion.`);
        else L.push(`You told us you have <b>${crStr(q.cover)}</b> of term cover, so you may be <b>short by about ${crStr(q.sug-q.cover)}</b>.`);
      } else if(q.sug>0) L.push(`You haven't entered any term cover, so about <b>${crStr(q.sug)}</b> may be uncovered. A pure term plan is usually the cheapest way to close a gap like this.`);
    } else if(q.needFull===Infinity){ L.push("Even a very large lump sum would not meet your family's needs under these assumptions — review the spending and cost inputs."); }
    else if(q.dep===0&&!q.loans){ L.push("With no dependents or loans entered, term cover matters less. It becomes important once someone depends on your income."); }
    if(q.hc>0){
      const lo=q.hc/q.hLo, hi=q.hc/q.hHi, verdict=q.hc<q.hLo?"<b>below</b> that range, so it may be low":q.hc<=q.hHi?"<b>within</b> that range":"<b>above</b> that range";
      L.push(`<b>Health cover:</b> you entered <b>${crStr(q.hc)}</b>. A serious hospital stay can cost about ${crStr(q.hLo)} to ${crStr(q.hHi)} today in an Indian city — your cover is ${verdict}. Medical costs rise about ${q.hi}% a year, so the same stay may cost ${crStr(q.hRetLo)} to ${crStr(q.hRetHi)} by your retirement age and ${crStr(q.h70Lo)} to ${crStr(q.h70Hi)} by 70. Cover bought today may need topping up. Sub-limits, room-rent caps, co-pay and waiting periods matter as much as the headline amount.`);
    } else L.push(`<b>Health cover:</b> not entered. For scale, a serious hospital stay can cost about ${crStr(q.hLo)} to ${crStr(q.hHi)} today in an Indian city, and medical costs rise about ${q.hi}% a year (so ${crStr(q.hRetLo)} to ${crStr(q.hRetHi)} by your retirement age).`);
  }
  L.push("This is an education-only estimate built from your inputs. We do not recommend any insurer or product. Please speak to a licensed insurance adviser (and a SEBI-registered investment adviser for investments) before buying.");
  return plain?L.map(stripTags):L;
}
function heirsHtml(R,S){
  const {p}=R, L=S.L, lad=[[5e6],[1e7],[2e7],[5e7]];
  const sentence=`<b>${pc(R.main.success,0)}</b> confidence your money lasts till age ${horizon(p).planEnd}, and a <b>${pc(S.pH,0)}</b> chance your heirs are left at least <b>${crStr(L)}</b> in today's money.`;
  const rows=[[L,true],...lad.map(x=>[x[0],false]).filter(x=>x[0]!==L)].sort((a,b)=>a[0]-b[0]);
  return {sentence,table:`<table class="ladder"><tbody>${rows.map(([v,on])=>`<tr class="${on?"on":""}"><td>Heirs get at least ${crStr(v)}</td><td>${pc(heirChance(R,v),0)}</td></tr>`).join("")}</tbody></table>`};
}

/* ---------- "what is pulling this number down?" ---------- */
function cushionInfo(R){
  const p=R.p,H=horizon(p),n0=R.main.need0,retYears=H.planEnd-Math.max(p.retAge,p.age);
  const a=Array.from(R.main.corpusAtRet).filter(x=>isFinite(x)).sort((x,y)=>x-y);
  if(!a.length||!(n0>0)||retYears<=0) return null;
  const c=pct(a,.5); return {c,n0,cover:c/n0,retYears};
}
function cushionText(R){
  const k=cushionInfo(R); if(!k) return "";
  const cov=k.cover>=10?Math.round(k.cover):Math.round(k.cover*10)/10;
  let t=`At retirement your investments (typically ${short(k.c)} in today's money) would pay for about <b>${cov} years</b> of your spending if they earned nothing above inflation. You are planning for <b>${k.retYears} years</b>.`;
  t+=k.cover<k.retYears*1.25?` That leaves little or no cushion, so hospital bills, care costs, tax and any weak stretch of markets must be paid for by returns above inflation.`:` That is a comfortable cushion; most of the remaining risk comes from poor sequences of market returns early in retirement.`;
  return t;
}

/* ---------- "how much does the spending pattern matter for me?" ---------- */
const PAT_SET=[["Flat: the same every year",{curveSeg:[],curveRate:0,curveFloor:100}],
  ["Gentle decline (about 1% a year after 65)",{curveSeg:[[65,1]],curveRate:1,curveFloor:70}],
  ["Three phases (1%, 2%, then 1% a year)",{curveSeg:[[65,1],[75,2],[85,1]],curveRate:1,curveFloor:50}],
  ["Stronger decline (about 2% a year after 65)",{curveSeg:[[65,2]],curveRate:2,curveFloor:50}]];
function patHtml(R){
  const p=R.p; if(p.sheet||!(p.monthlyExp>0)) return "";
  return `<div class="pullbox" id="patBox"><p><b>📉 How much does the spending pattern matter for you?</b></p><p>Everyday spending usually falls with age, but nobody knows by how much. See how your result changes under each pattern, using the same simulated futures.</p><button class="btn small" type="button" id="patBtn">Compare spending patterns</button><div id="patOut" aria-live="polite"></div></div>`;
}
async function runPat(R){
  const btn=$("patBtn"), out=$("patOut"); if(!btn||!out) return; btn.disabled=true;
  const p=R.p, sd=p.curveSd||0, rows=[];
  try{
    out.innerHTML=`<p class="note">Re-running four patterns…</p>`; await tick();
    for(const [lab,o] of PAT_SET){ const q={...p,...o,curveFrom:65,curveSd:o.curveRate>0?(sd||2):0}; const r=runAll(q,R.P,null,false); const e=Array.from(r.estate).sort((a,b)=>a-b); rows.push([lab,r.success,pct(e,.5),o.curveRate>0&&!sd]); }
    const base=rows[0][1], hi=Math.max(...rows.map(r=>r[1]));
    let h=`<table class="ladder"><thead><tr><td></td><td>Chance money lasts</td><td>Typical money left at ${p.lifeAge}, in today's money</td></tr></thead><tbody>${rows.map(([l,sv,md],i)=>`<tr><td>${l}</td><td>${pc(sv)}</td><td>${short(md)}</td></tr>`).join("")}</tbody></table>`;
    h+=`<p>Going from a flat pattern to a gentle decline moves your chance from <b>${pc(base)}</b> to <b>${pc(rows[1][1])}</b>${hi-base>0.005?`; the stronger decline reaches ${pc(rows[3][1])}`:""}. ${rows[1][1]-base<0.01?"For you the pattern makes little difference.":"The pattern matters for your plan, so think about it carefully."}</p>`;
    h+=`<p class="note">Please choose the pattern that fits your own life, not the one that gives the best number. Choosing a strong decline only because it raises the result assumes you will really spend less. As a starting point, studies of retirees (mostly in the US) find a decline of about 1% a year, so the gentle or three-phase pattern is a reasonable middle. Flat is the cautious choice. Start dates for the slowing down are varied by about ±${sd||2} years in the patterns above, and in one test case that variation changed the money needed by only about 1%, so it is the size of the decline that matters, not its exact timing. Health costs are not reduced in any row.</p>`;
    out.innerHTML=h;
  }catch(e){ out.innerHTML=`<p class="note">Could not compare the patterns. Please try again.</p>`; }
  btn.disabled=false;
}
function pullHtml(R){
  const t=cushionText(R); if(!t) return "";
  const need=R.main.success<0.995;
  return `<div class="pullbox" id="pullBox"><p><b>🔍 What is pulling this number down?</b></p><p>${t}</p>${need?`<button class="btn small" type="button" id="pullBtn">Show what costs me the most</button><div id="pullOut" aria-live="polite"></div>`:""}</div>`;
}
async function runPull(R){
  const btn=$("pullBtn"), out=$("pullOut"); if(!btn||!out) return; btn.disabled=true;
  const p=R.p, tgt=p.target/100, H=horizon(p), say=m=>{out.innerHTML=`<p class="note">${m}</p>`};
  try{
    const vars=[];
    if(p.premium>0||p.health>0) vars.push(["Without the insurance premium and routine medical you entered",{premium:0,health:0}]);
    if(p.medEvents) vars.push(["Without random big hospital bills",{medEvents:false}]);
    if(p.ltcOn) vars.push(["Without long-term-care costs",{ltcOn:false}]);
    if(p.taxMode!=="none") vars.push(["Without tax",{taxMode:"none"}]);
    if(vars.length>1){ const all={}; vars.forEach(v=>Object.assign(all,v[1])); vars.push([vars.length===2?"Without either":"Without any of these",all]); }
    const rows=[["As you entered it",R.main.success]];
    for(const [lab,o] of vars){ say("Re-running: "+lab.toLowerCase()+"…"); await tick(); rows.push([lab,runAll({...p,...o},R.P,null,false).success]); }
    say("Working out how far your investments must beat inflation…"); await tick();
    const det=r=>{ const m=p.inflMean+r, q={...p,model:"mc",stressOn:false,sims:1000,inflSD:0,eqSD:0,debtSD:0,intlSD:0,goldSD:0,eqMean:m,debtMean:m,intlMean:m,goldMean:m}; return runAll(q,genPaths(q),null,false).success; };
    let lo=-2, hi=8, be;
    if(det(lo)>=tgt) be=-Infinity; else if(det(hi)<tgt) be=Infinity; else { for(let k=0;k<7;k++){ const mid=(lo+hi)/2; if(det(mid)>=tgt) hi=mid; else lo=mid; } be=hi; }
    const yrs=H.planEnd-Math.max(p.retAge,p.age), r0=Math.max(0,p.retAge-p.age), P=R.P, Y=P.Y, n=P.n, w=weights(p,(p.eqRet+p.eqEnd)/2), g=[];
    if(yrs>0) for(let s=0;s<n;s++){ let lg=0; for(let i=r0;i<r0+yrs&&i<Y;i++){ const b=s*Y+i, rr=w[0]*P.eq[b]+w[1]*P.intl[b]+w[2]*P.gold[b]+w[3]*P.debt[b]; lg+=Math.log(Math.max(0.01,(1+rr)/(1+P.infl[b]))); } g.push(Math.exp(lg/yrs)-1); }
    g.sort((a,b)=>a-b);
    const med=g.length?pct(g,.5)*100:NaN, f1=x=>(x>=0?"+":"−")+Math.abs(x).toFixed(1)+"%";
    let h="";
    if(rows.length>1) h+=`<table class="ladder"><tbody>${rows.map(([l,sv],i)=>`<tr${i===0?' class="on"':""}><td>${l}</td><td>${pc(sv)}</td></tr>`).join("")}</tbody></table>`;
    else h+=`<p class="note">None of the extra costs (random hospital bills, care costs, tax) is switched on in your plan, so the gap to 100% comes from the ups and downs of markets.</p>`;
    if(be===-Infinity) h+=`<p>Even if your investments lost a little to inflation every year, the plan would still meet your ${p.target}% target, so what remains is market ups and downs.</p>`;
    else if(be===Infinity) h+=`<p>Your spending is high for this corpus: even investments that beat inflation by 8% a year, every year, would not meet your ${p.target}% target.</p>`;
    else {
      h+=`<p>To meet your ${p.target}% target, your investments would need to beat inflation by about <b>${be.toFixed(1)}% a year, every year</b>, with no ups and downs.`;
      if(g.length){ const below=g.filter(x=>x<be/100).length/g.length; h+=` Your mix's typical after-inflation return over these ${yrs} years was ${f1(med)} a year, but in <b>${pc(below,0)}</b> of simulated futures it came in below ${be.toFixed(1)}%. Those are mostly the futures where the money runs out, and that is what keeps your chance below 100%.`; }
      h+=`</p>`;
    }
    h+=`<p class="note">Each line is a separate re-run of the same ${n.toLocaleString("en-IN")} futures with one assumption switched off. It shows what each cost does to your number; it is not a suggestion to ignore these costs. The "beat inflation" figure uses fixed returns with the same expenses, tax and random hospital bills.</p>`;
    out.innerHTML=h;
  }catch(e){ console.error(e); out.innerHTML=`<p class="note">Could not run this check. Please try again.</p>`; }
  btn.disabled=false;
}
function renderSummary(R){
  const el=$("summaryCard"); if(!el) return; const S=buildSummary(R), p=R.p, hh=heirsHtml(R,S);
  const hasA=p.assets&&p.assets.length;
  el.innerHTML=`<h2>📌 Your plan at a glance</h2>
    <div class="heirbox">
      <div class="stat"><b class="big">${pc(R.main.success,0)}</b><span>chance your money lasts till age ${horizon(p).planEnd} <br>(target ${p.target}%)</span></div>
      <div class="stat"><b class="big" id="heirPct">${pc(S.pH,0)}</b><span>chance your heirs receive at least <b id="heirAmtTxt">${crStr(S.L)}</b> in today's money${hasA?" (incl. unsold assets)":""}</span></div>
    </div>
    <div class="heirin"><label for="heirAmt">Check a different amount for heirs:</label><input id="heirAmt" type="text" inputmode="text" value="${Math.round(S.L).toLocaleString("en-IN")}" aria-label="Amount for heirs in rupees"><span class="note" style="font-size:12px">e.g. 50L, 2cr</span></div>
    <div id="heirLadder">${hh.table}</div>
    <p class="note" style="margin:2px 0 8px">Heirs: typical (median) estate ${crStr(S.hs.p50)}; in the less lucky 10% of futures ${S.hs.p10>0?crStr(S.hs.p10)+" or less":"nothing left"}. Measured at age ${horizon(p).planEnd}, in today's money, before any inheritance-related costs.</p>
    ${(R.main.success>=0.5&&R.main.success<0.995&&S.hs.p50>0)?`<p class="note" style="margin:2px 0 8px">Why can the typical amount be so large when the chance of lasting is under 100%? The typical (median) future is the middle one: in half of them there is more than ${crStr(S.hs.p50)} left. A plan that lasts in ${pc(R.main.success,0)} of futures still leaves a lot in the typical one, because markets usually grow your money faster than you spend it. The ${pc(1-R.main.success,0)} of futures that run out are the ones with weak markets early in retirement. A plan that spends the same amount every year cannot give some of that typical surplus back without raising the chance of running out; spending rules that adjust to markets, such as guardrails in Detailed and Expert, can.</p>`:""}
    ${S.paras.map(x=>`<p>${x}</p>`).join("")}
    ${pullHtml(R)}
    ${patHtml(R)}
    ${S.ai?`<p><b>Your non-liquid assets</b></p><ul class="steps">${S.ai.lines.map(x=>`<li>${x}</li>`).join("")}</ul>`:""}
    <p><b>🛡️ Protection check</b></p><ul class="steps">${protHtml(R).map(x=>`<li>${x}</li>`).join("")}</ul>
    <p><b>Next steps</b></p><ul class="steps">${S.steps.map(x=>`<li>${x}</li>`).join("")}</ul>
    <div class="repbar"><span style="font-weight:700">Take it with you:</span>
      <button class="btn small green" type="button" id="repPdf">📄 PDF (print / save)</button>
      <button class="btn small" type="button" id="repDoc">📝 Word</button>
      <button class="btn small" type="button" id="repTxt">📃 Text</button>
      <button class="btn small" type="button" id="repXls">📊 Excel (year by year)</button>
      <button class="btn small green" type="button" id="repPlan">📌 Save as my plan</button></div>
    <p class="note" id="repPlanMsg" style="margin:6px 0 0;display:none"></p>
    <p class="note" style="margin-top:6px">PDF: choose “Save as PDF” in the print window. Everything stays on your device. Educational tool — not investment, tax or financial advice.</p>`;
  el.style.display="block";
  $("heirAmt").addEventListener("change",()=>{ const v=parseMoney($("heirAmt").value); if(!isFinite(v)){ $("heirAmt").value=Math.round(heirThreshold(p)).toLocaleString("en-IN"); return; }
    lsSet(HEIR_KEY,String(v)); const S2=buildSummary(R), h2=heirsHtml(R,S2);
    $("heirPct").textContent=pc(S2.pH,0); $("heirAmtTxt").textContent=crStr(S2.L); $("heirLadder").innerHTML=h2.table; $("heirAmt").value=Math.round(v).toLocaleString("en-IN"); });
  if($("pullBtn")) $("pullBtn").addEventListener("click",()=>runPull(R));
  if($("patBtn")) $("patBtn").addEventListener("click",()=>runPat(R));
  $("repPdf").addEventListener("click",()=>printReport(R));
  $("repDoc").addEventListener("click",()=>download("findia-retirement-report.doc","application/msword",reportHtml(R,true)));
  $("repTxt").addEventListener("click",()=>download("findia-retirement-report.txt","text/plain",reportText(R)));
  $("repXls").addEventListener("click",()=>$("csvBtn").click());
  $("repPlan").addEventListener("click",()=>saveBaseline(R));
}
function download(name,type,body){ const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob(["﻿"+body],{type:type+";charset=utf-8"})); a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),1500); }
function printReport(R){
  const f=document.createElement("iframe"); f.style.cssText="position:fixed;right:0;bottom:0;width:0;height:0;border:0"; document.body.appendChild(f);
  const d=f.contentWindow.document; d.open(); d.write(reportHtml(R,false)); d.close();
  setTimeout(()=>{ try{ f.contentWindow.focus(); f.contentWindow.print(); }catch(e){} setTimeout(()=>f.remove(),4000); },400);
}
function reportKeyFigures(R){
  const {p,main,safeExp,needSip,earliest}=R, pre=p.retAge>p.age, cars=Array.from(main.corpusAtRet).sort((a,b)=>a-b), taxes=Array.from(main.taxReal).sort((a,b)=>a-b);
  const rows=[["Chance your money lasts till age "+horizon(p).planEnd,pc(main.success,0)+" (target "+p.target+"%)"],["Chance it lasts your whole lifetime (random lifespan)",pc(main.lifeSuccess,0)],
    ["Highest monthly spend that still meets your target",short(safeExp)+" (today's money)"]];
  if(pre&&needSip!=null&&isFinite(needSip)) rows.push(["Monthly SIP needed to meet your target",needSip===0?"No further SIP needed":short(needSip)]);
  if(pre&&earliest!=null) rows.push(["Earliest retirement age that meets your target",String(earliest)]);
  if(pre) rows.push(["Typical investments on the day you retire (today's money)",short(pct(cars,.5))]);
  rows.push(["Typical lifetime tax paid (today's money)",short(pct(taxes,.5))]);
  return rows;
}
function reportInputs(R){
  const {p,raw,main}=R, rows=[["Your age / retirement age / plan until",`${p.age} / ${p.retAge} / ${p.lifeAge}`],["Monthly expense (today's money)",short(p.monthlyExp)+(p.sheet?" — from your expense sheet":"")],
   ["Investments today",short(p.savings)],["Monthly SIP (rising "+p.sipStep+"% a year)",short(p.sip)]];
  { const sp=spendPatternText(p); if(sp) rows.push(["How spending changes with age",sp]); }
  if(p.epfBal||p.epfMonthly||p.ppfBal||p.ppfYearly||p.npsBal||p.npsMonthly) rows.push(["EPF / PPF / NPS balances today",short(p.epfBal)+" / "+short(p.ppfBal)+" / "+short(p.npsBal)]);
  if(p.couple) rows.push(["Spouse age / plan until",`${p.spAge} / ${p.spLife}`]);
  if(p.goals.length) rows.push(["One-time goals",p.goals.map(g=>`${g.name} ${short(g.amt)} at ${g.age}`).join("; ")]);
  if(p.recur.length) rows.push(["Recurring costs",p.recur.map(r=>`${r.name||"cost"} ${short(r.amt)}/yr ${r.from}–${r.to}`).join("; ")]);
  if(p.assets.length) rows.push(["Non-liquid assets",p.assets.map(a=>`${a.name} ${short(a.val)} (+${a.g}%/yr, ${a.mode==="keep"?"kept for heirs":a.mode==="part"?"sold in parts if needed":"sold if needed"})`).join("; ")]);
  rows.push(["Equity share (before / at / late retirement)",`${p.eqPre}% / ${p.eqRet}% / ${p.eqEnd}%`],["Withdrawal strategy",({static:"Fixed inflation-adjusted",bucket:"Bucket (debt buffer)",guardrails:"Guardrails",vanguard:"Percentage band (+5% / −2.5%)",endow:"Endowment (3-year average)",hybrid:"Endowment blend (half steady, half portfolio)",forego:"Skip inflation after a down year",ratchet:"Ratchet (raises only)",rbg:"Rebate-Band Glide"})[p.strategy]||p.strategy],
   ["Assumed returns: equity / debt / inflation",`${p.eqMean}% / ${p.debtMean}% / ${p.inflMean}% a year`],["Tax","India new regime FY2026-27 applied to every sale"+(p.taxMode==="none"?" (tax switched off)":"")],["Simulations / seed",`${main.n.toLocaleString("en-IN")} / ${p.seed}`]);
  if(p.dependents||p.loans||p.termCover||p.healthCover) rows.push(["Protection inputs",`${p.dependents||0} dependents · loans ${short(p.loans||0)} · term cover ${short(p.termCover||0)} · health cover ${short(p.healthCover||0)}`]);
  return rows;
}
function reportTextRaw(R){
  const S=buildSummary(R), hh=heirsHtml(R,S), line="-".repeat(60), out=[];
  out.push("FINDIA — YOUR RETIREMENT PLAN REPORT","Date: "+new Date().toLocaleDateString("en-IN"),"findiafindiafindia.github.io","",line,"SUMMARY",line,stripTags(hh.sentence),"");
  S.paras.forEach(x=>out.push(stripTags(x),"")); if(S.ai){ out.push("Non-liquid assets:"); S.ai.lines.forEach(x=>out.push(" - "+stripTags(x))); out.push(""); }
  { const ct=cushionText(R).replace(/<[^>]+>/g,""); if(ct){ out.push("PLAN CUSHION"); out.push(" - "+ct); out.push(""); } }
  out.push("PROTECTION CHECK"); protHtml(R,true).forEach(x=>out.push(" - "+x)); out.push("");
  out.push("NEXT STEPS"); S.steps.forEach((x,i)=>out.push(` ${i+1}. ${stripTags(x)}`));
  out.push("",line,"KEY NUMBERS",line); reportKeyFigures(R).forEach(r=>out.push(`${r[0]}: ${r[1]}`));
  out.push("",line,"WHAT HEIRS MIGHT RECEIVE (today's money, at age "+horizon(R.p).planEnd+")",line);
  out.push(`Typical (median): ${short(S.hs.p50)}; less lucky 10%: ${short(S.hs.p10)} or less`); [5e6,1e7,2e7,5e7].forEach(v=>out.push(`At least ${short(v)}: ${pc(heirChance(R,v),0)}`));
  out.push("",line,"YOUR INPUTS AND ASSUMPTIONS",line); reportInputs(R).forEach(r=>out.push(`${r[0]}: ${r[1]}`));
  out.push("","Equity and debt: "+EQDEBT_NOTE);
  out.push("","This is an educational estimate based on simulated futures, not investment, tax or financial advice. Markets, inflation, tax rules and health can differ from the assumptions.");
  return out.join("\n");
}
function reportHtml(R,word){ const h=reportHtmlRaw(R,word); return window.FSEBI?window.FSEBI.html(h):h; }
function reportText(R){ const t=reportTextRaw(R); return window.FSEBI?window.FSEBI.text(t):t; }
function reportHtmlRaw(R,word){
  const S=buildSummary(R), hh=heirsHtml(R,S), p=R.p, esc=x=>String(x).replace(/&(?!amp;)/g,"&amp;").replace(/</g,"&lt;");
  const tbl=rows=>`<table class="kv">${rows.map(r=>`<tr><td>${r[0]}</td><td><b>${esc(r[1])}</b></td></tr>`).join("")}</table>`;
  let yr="";
  if(CF_ROWS.length>1){ const H=CF_ROWS[0], want=["Age","Year","Phase","Lifestyle","Insurance + medical","Goals & recurring","Assets sold (after tax)","Income","Tax paid","Investments (end)","Total in today's ₹"], idx=want.map(w=>H.indexOf(w)).filter(i=>i>=0);
    const f=v=>typeof v==="number"?v.toLocaleString("en-IN"):(v===""?"":v);
    yr=`<h2>Year-by-year (${esc($("pathSel").selectedOptions[0]?$("pathSel").selectedOptions[0].text:"typical path")})</h2><p class="n">Amounts in rupees of that year (not today's money) except the last column.</p><table class="yr"><thead><tr>${idx.map(i=>`<th>${esc(H[i])}</th>`).join("")}</tr></thead><tbody>${CF_ROWS.slice(1).map(r=>`<tr>${idx.map(i=>`<td>${esc(f(r[i]))}</td>`).join("")}</tr>`).join("")}</tbody></table>`; }
  const css=`body{font:13px/1.5 Arial,Helvetica,sans-serif;color:#222;margin:24px}h1{font-size:22px;margin:0 0 2px;color:#1f6f50}h2{font-size:15px;margin:18px 0 6px;border-bottom:2px solid #1f6f50;padding-bottom:3px}p{margin:5px 0}.n{color:#666;font-size:11.5px}
  table{border-collapse:collapse;width:100%}table.kv td{padding:3px 8px;border-bottom:1px solid #ddd;vertical-align:top}table.kv td:first-child{width:46%;color:#444}table.yr{font-size:10.5px}table.yr th{background:#1f6f50;color:#fff;padding:3px 5px;text-align:right}table.yr td{padding:2px 5px;text-align:right;border-bottom:1px solid #eee}
  .big{font-size:17px}.box{border:1px solid #1f6f50;border-radius:6px;padding:8px 12px;background:#eef7f2;margin:8px 0}ul{margin:4px 0 4px 18px;padding:0}li{margin:3px 0}table.ladder td{padding:2px 14px 2px 0}@media print{body{margin:12mm}h2{break-after:avoid}tr{break-inside:avoid}}`;
  const head=word?`<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>Findia retirement plan report</title><style>${css}</style></head>`:`<!doctype html><html><head><meta charset="utf-8"><title>Findia retirement plan report</title><style>${css}</style></head>`;
  return head+`<body><h1>Your retirement plan report</h1><p class="n">Prepared ${new Date().toLocaleDateString("en-IN",{day:"numeric",month:"long",year:"numeric"})} with the free Findia calculator — findiafindiafindia.github.io</p>
  <div class="box big">${hh.sentence}</div>
  <h2>Summary</h2>${S.paras.map(x=>`<p>${x}</p>`).join("")}
  ${S.ai?`<p><b>Non-liquid assets</b></p><ul>${S.ai.lines.map(x=>`<li>${x}</li>`).join("")}</ul>`:""}
  ${cushionText(R)?`<p><b>Plan cushion</b></p><p>${cushionText(R)}</p>`:""}
  <p><b>Protection check</b></p><ul>${protHtml(R).map(x=>`<li>${x}</li>`).join("")}</ul>
  <p><b>Next steps</b></p><ol>${S.steps.map(x=>`<li>${x}</li>`).join("")}</ol>
  <h2>Key numbers</h2>${tbl(reportKeyFigures(R))}
  <h2>What your heirs might receive</h2><p class="n">In today's money at age ${horizon(p).planEnd}: typical (median) ${short(S.hs.p50)}; in the less lucky 10% of futures ${short(S.hs.p10)} or less.</p>${hh.table}
  <h2>Your inputs and assumptions</h2>${tbl(reportInputs(R))}
  ${yr}
  <p class="n" style="margin-top:12px"><b>Equity and debt:</b> ${EQDEBT_NOTE}</p>
  <p class="n" style="margin-top:16px">Educational estimate from ${R.main.n.toLocaleString("en-IN")} simulated futures — not investment, tax or financial advice. Markets, inflation, tax rules and health can differ from these assumptions. Review your plan every year.</p></body></html>`;
}

function render(R){
  const {p,P,main,safeExp,needSip,earliest,extra}=R;
  const H=horizon(p), Y=P.Y, n=main.n, ages=Array.from({length:Y},(_,i)=>p.age+i);
  const tgt=p.target/100, pre=p.retAge>p.age, retIdx=p.retAge-p.age;
  $("results").classList.add("show");
  if(typeof Chart!=="undefined"){ Chart.defaults.color=cssVar("--muted"); Chart.defaults.borderColor=cssVar("--line");
  Chart.defaults.font.family="system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif"; }
  const lastFunded=Array.from(main.depl,d=>d===-1?Infinity:p.age+d-1);
  const surv=ages.map(a=>lastFunded.filter(x=>x>=a).length/n);
  const succ=main.success;
  const cars=Array.from(main.corpusAtRet).sort((a,b)=>a-b), carMed=pct(cars,0.5);
  const finals=Array.from(main.realAtPlan).sort((a,b)=>a-b), taxes=Array.from(main.taxReal).sort((a,b)=>a-b);
  const yrsToRet=Math.max(0,retIdx), fut=Math.pow(1+p.inflMean/100,yrsToRet);
  const who=p.couple?"your household's":"your";

  /* verdict */
  const vEl=$("verdict"); vEl.className="verdict"+(succ>=tgt?"":succ>=0.75?" warn":" bad");
  $("verdictTitle").textContent=(succ>=tgt?"✅ ":succ>=0.75?"⚠️ ":"❌ ")+`${pc(succ,0)} chance your money lasts till ${H.planEnd===p.lifeAge?"age "+H.planEnd:"your age "+H.planEnd+" (spouse "+(H.planEnd-p.age+p.spAge)+")"}`
    +(p.legacy>0?` and leaves ${short(p.legacy)}`:"");
  let html="";
  if(succ>=tgt){
    html+=`<p>That clears your ${p.target}% target. You could spend up to <b>${short(safeExp)}/month</b> (today's money) and still meet it${safeExp>p.monthlyExp?` — ${short(safeExp-p.monthlyExp)} more than you plan`:""}.</p>`;
    if(pre&&needSip!=null&&isFinite(needSip)) html+=`<p>${needSip===0?"Your current investments alone are enough — you don't need any further SIP.":`The minimum SIP you need is <b>${short(needSip)}/month</b>${p.sipStep?` (rising ${p.sipStep}%/yr)`:""} — you invest ${short(p.sip)}.`}</p>`;
    if(pre&&earliest!=null&&earliest<p.retAge) html+=`<p>You could even retire at <b>${earliest}</b> instead of ${p.retAge}.</p>`;
  } else {
    html+=`<p>To reach ${p.target}% confidence, any <b>one</b> of these would do it:</p><ul>`;
    if(pre&&needSip!=null&&isFinite(needSip)) html+=`<li>Raise your monthly SIP to <b>${short(needSip)}</b> (from ${short(p.sip)})${p.sipStep?`, still rising ${p.sipStep}%/yr`:""}</li>`;
    if(pre&&earliest!=null) html+=`<li>Retire at <b>${earliest}</b> instead of ${p.retAge}</li>`;
    html+=`<li>Cut monthly spending to <b>${short(safeExp)}</b> (from ${short(p.monthlyExp)})</li>`;
    if(isFinite(extra)&&extra>0) html+=`<li>Invest <b>${short(extra)}</b> more today as a lump sum</li>`;
    html+=`</ul>`;
  }
  const gm=(m,sd)=>m-sd*sd/200;   // typical long-run (geometric) return
  const dp={...p,eqMean:gm(p.eqMean,p.eqSD),debtMean:gm(p.debtMean,p.debtSD),intlMean:gm(p.intlMean,p.intlSD),goldMean:gm(p.goldMean,p.goldSD),
    eqSD:0,debtSD:0,inflSD:0,intlSD:0,goldSD:0,model:"mc",sims:1,medEvents:false,ltcOn:false};
  const dr=simulate(dp,genPaths(dp),0,null,null,false);
  const dAge=dr.depl===-1?"beyond "+H.endAge:"age "+(p.age+dr.depl-1);
  if(p.model!=="hist") html+=`<p class="note">If markets delivered their typical long-run return every single year (equity ≈ ${gm(p.eqMean,p.eqSD).toFixed(1)}% CAGR, inflation ${p.inflMean}%), money would last till <b>${dAge}</b> (ignoring random medical shocks). Real returns swing around that, and a few bad years early in retirement can drain a corpus — the ${pc(succ,0)} accounts for that.</p>`;
  { const se=Math.sqrt(Math.max(succ*(1-succ),1e-6)/n), all=[succ,...(R.stab||[])], lo=Math.min(...all), hi=Math.max(...all);
    html+=`<p class="note"><b>How firm is this number?</b> We played out ${n.toLocaleString("en-IN")} possible futures, so sampling alone leaves it uncertain by about ±${(196*se).toFixed(1)} points.`
      +(R.stab?` As a check we re-ran everything with ${R.stab.length} other random draws: results ranged <b>${pc(lo,0)}–${pc(hi,0)}</b>${hi-lo<=0.04?" — stable, so the answer doesn't hinge on luck of the draw":" — fairly wide; use more simulations (Expert mode) for a steadier number"}.`:"")
      +` “Safe spend”, “SIP needed” and “earliest retirement” are solved on the first ${(R.nS||n).toLocaleString("en-IN")} of these futures. Seed ${p.seed}.</p>`; }
  $("verdictText").innerHTML=html;
  renderSummary(R);

  /* accuracy guidance */
  const acc=$("accuracy");
  if(R.mode==="simple"){
    acc.innerHTML=`<h3>ℹ️ This is a quick estimate from 6 answers</h3>
      It assumed: everything you own is invested ${p.eqPre}% in equity until retirement, ${p.eqRet}% at retirement falling to ${p.eqEnd}% by the end, the rest in debt/FD.
      Returns: equity 12%, debt 7%, inflation 6% a year on average (with realistic ups and downs). Indian tax rules are applied (30% of your equity value is assumed to be unrealised gain). Your monthly expense is assumed to include insurance & routine medical. On top, it adds realistic <b>health shocks</b>: a ${short(p.evCost)} hospital bill (today's ₹, rising ${p.healthInfl}%/yr) with a ${p.ev60}% / ${p.ev70}% / ${p.ev80}% yearly chance in your 60s / 70s / 80+, and a ${p.ltcProb}% yearly chance from ${p.ltcAge} of needing long-term care at ${short(p.ltcCost/12)}/month. No pension, no other big one-time expenses.
      <br><b>Switch to Detailed mode to make it more accurate</b> — each item can change the answer a lot:
      <ul><li><b>EPF / PPF / NPS</b> with ongoing contributions — often a third of a salaried person's retirement money</li>
      <li><b>Healthcare</b> separately — insurance premiums jump at 60, 65, 70… and medical costs rise ~10%/yr, much faster than other spending</li>
      <li><b>Children's education & marriage</b>, car, home repairs — big one-time costs</li>
      <li><b>Pension, rent, SCSS</b> — income that reduces withdrawals</li>
      <li><b>Spouse</b> — longer planning horizon, but split investments can halve tax</li>
      <li>Your own <b>equity/debt/gold mix</b>, withdrawal strategy and return assumptions</li></ul>
      <button class="btn small green mt" type="button" onclick="saveState();location.href='calculator-detailed.html'">🔬 Open the Detailed calculator</button>`;
  } else {
    const tips=[];
    if(pre&&!(p.epfBal||p.epfMonthly||p.ppfBal||p.ppfYearly||p.npsBal||p.npsMonthly)) tips.push("No <b>EPF / PPF / NPS</b> entered (box 2). If you have them, add them — they can change the result a lot.");
    if(p.premium===DEFAULTS.premium&&p.health===DEFAULTS.health) tips.push("<b>Healthcare</b> is using prefilled typical values (box 4): ₹30,000/yr premium, ₹15,000/yr routine medical, plus random big bills and long-term care. Replace them with your own premium if you know it — and remove medical costs from your monthly expense so they aren't counted twice.");
    if(!p.goals.length&&!p.recur.length) tips.push("No <b>one-time goals or recurring costs</b> (box 4) — children's education, marriage, a car, parents' care, EMIs.");
    if(!p.incomes.length&&!p.scss) tips.push("No <b>pension, rent or SCSS</b> income (box 5).");
    if(!p.couple) tips.push("Planning for two? Turn on <b>couple</b> (box 3) — longer horizon, but tax can drop sharply.");
    if(!p.eqGainPct&&p.savings>0) tips.push("<b>Unrealised gain</b> is 0% (box 6). If your funds are up a lot, enter it for accurate tax.");
    if((p.npsBal||p.npsMonthly)&&p.retAge<p.npsAge) tips.push(`You retire at ${p.retAge}, but <b>NPS can't be withdrawn before ${p.npsAge}</b>. It stays locked and grows until then, and you must live off other money meanwhile.`);
    if(R.mode==="expert"){ const ch=EXPERT_KEYS.filter(k=>!["sims","seed","robustN"].includes(k)&&String(R.raw[k])!==String(DEFAULTS[k])&&!(R.raw[k]===""&&DEFAULTS[k]===""));
      tips.push(ch.length?`<b>Expert settings changed from standard:</b> ${ch.map(k=>esc(k)+" = "+esc(R.raw[k])).join(", ")}.`:`Expert mode is on, but every expert setting is still at its standard value.`); }
    acc.innerHTML=tips.length?`<h3>ℹ️ Could be more accurate</h3>These details are still at their defaults:<ul>${tips.map(t=>"<li>"+t+"</li>").join("")}</ul>`
      :`<h3>✓ Detailed plan</h3>You've filled in the main details. Try the presets in box 7 to see how sensitive the plan is to market returns.`;
  }

  /* SIP by retirement age */
  if(pre&&R.sipTable&&R.sipTable.length){
    $("sipCard").style.display="";
    $("sipNote").innerHTML=`Monthly SIP needed for a ${p.target}% chance the money lasts till ${H.planEnd}${p.sipStep?`, increasing ${p.sipStep}% every year`:""}. Uses everything you entered — current investments${R.mode==="detail"?", EPF/PPF/NPS, goals, income":""} and market assumptions.`;
    $("sipTableEl").innerHTML="<tr><th>Retire at</th><th>SIP needed / month</th><th>vs your SIP</th></tr>"+R.sipTable.map(([a,v])=>{
      const d=isFinite(v)?v-p.sip:Infinity;
      return `<tr${a===p.retAge?' style="font-weight:700"':""}><td>${a}${a===p.retAge?" (your plan)":""}</td><td>${v===0?"₹0 — already enough":isFinite(v)?short(v):"Not reachable"}</td><td>${!isFinite(d)?"—":d<=0?'<span class="pill good">✓ covered</span>':'<span class="pill bad">+'+short(d)+'</span>'}</td></tr>`;}).join("");
  } else $("sipCard").style.display="none";

  /* KPIs */
  const kp=[];
  kp.push([`Money lasts till ${H.planEnd}`,pc(succ,0),`${n.toLocaleString("en-IN")} simulations`]);
  kp.push(["Money outlasts you",pc(main.lifeSuccess,0),`with realistic lifespans (median ≈ ${Math.round(gompMedian(p.age,OUTLOOK_MODE[p.outlook]||86))}${p.couple?", per person":""})`]);
  if(pre) kp.push([`Wealth at retirement (${p.retAge})`,short(carMed),`today's ₹ · ≈ ${short(carMed*fut)} in future ₹`]);
  else kp.push(["Wealth today",short(carMed),"investments + SCSS"]);
  kp.push([`Safe spend @${p.target}%`,short(safeExp)+"/mo",`you plan ${short(p.monthlyExp)}/mo`]);
  if(pre){
    kp.push([`SIP needed @${p.target}%`,needSip===0?"Not needed":isFinite(needSip)?short(needSip)+"/mo":"Not reachable",`you invest ${short(p.sip)}/mo`]);
    kp.push([`Earliest retirement @${p.target}%`,earliest==null?"Not reachable":"Age "+earliest,`you plan ${p.retAge}`]);
  } else kp.push([`Extra needed @${p.target}%`,extra===0?"None":isFinite(extra)?short(extra):"Not reachable","lump sum invested today"]);
  kp.push([`Median left at ${H.planEnd}`,short(pct(finals,0.5)),`today's ₹ · bad case (10th pct) ${short(pct(finals,0.1))}`]);
  kp.push(["Lifetime tax (median)",short(pct(taxes,0.5)),"today's ₹"]);
  const hc=Array.from(main.healthReal).sort((a,b)=>a-b);
  if(hc[hc.length-1]>0) kp.push(["Lifetime healthcare (median)",short(pct(hc,0.5)),`today's ₹ · unlucky case (90th pct) ${short(pct(hc,0.9))}`]);
  kp.push(["First-year withdrawal rate",pc(main.need0/carMed,2),"of wealth at retirement (median)"]);
  $("kpis").innerHTML=kp.map(([k,val,s])=>`<div class="kpi"><div class="k">${k}</div><div class="v">${val}</div><div class="s">${s}</div></div>`).join("");

  /* fan chart */
  const qs=[0.1,0.25,0.5,0.75,0.9], fan=qs.map(()=>[]), col=new Float64Array(n);
  for(let i=0;i<Y;i++){
    for(let s=0;s<n;s++) col[s]=main.out.wealth[s*Y+i];
    const srt=Array.from(col).sort((a,b)=>a-b); qs.forEach((q,j)=>fan[j].push(pct(srt,q)/1e7));
  }
  const brand=cssVar("--brand"), good=cssVar("--good"), warn=cssVar("--warn"), bad=cssVar("--bad");
  drawChart("fanChart",{type:"line",data:{labels:ages,datasets:[
    {label:"",data:fan[4],borderWidth:0,pointRadius:0,fill:false},
    {label:"10th–90th percentile",data:fan[0],borderWidth:0,pointRadius:0,fill:"-1",backgroundColor:cssVar("--band1")},
    {label:"",data:fan[3],borderWidth:0,pointRadius:0,fill:false},
    {label:"25th–75th percentile",data:fan[1],borderWidth:0,pointRadius:0,fill:"-1",backgroundColor:cssVar("--band2")},
    {label:"Median",data:fan[2],borderColor:brand,backgroundColor:brand,borderWidth:2.5,pointRadius:0,fill:false}]},
    options:{responsive:true,maintainAspectRatio:false,interaction:{mode:"index",intersect:false},
      plugins:{legend:{labels:{filter:i=>i.text!==""}},tooltip:{filter:i=>i.dataset.label!=="",callbacks:{title:t=>"Age "+t[0].label,label:c=>c.dataset.label+": ₹"+c.raw.toFixed(2)+" Cr"}}},
      scales:{x:{title:{display:true,text:"Your age"}},y:{title:{display:true,text:"₹ Crore (today's money)"},beginAtZero:true}}},
    plugins:[retLine(retIdx)]});

  /* survival */
  drawChart("survChart",{type:"bar",data:{labels:ages,datasets:[{label:"Confidence",data:surv.map(x=>x*100),
    backgroundColor:surv.map((x,i)=>ages[i]>H.planEnd?cssVar("--line"):x>=tgt?good:x>=0.75?warn:bad)}]},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{title:t=>"Age "+t[0].label,label:c=>c.raw.toFixed(1)+"% of simulations still have money"}}},
      scales:{x:{title:{display:true,text:"Your age"}},y:{min:0,max:100,title:{display:true,text:"Confidence (%)"},ticks:{callback:v=>v+"%"}}}},
    plugins:[retLine(retIdx)]});

  const confAge=c=>{let best=null; for(let i=0;i<Y;i++) if(surv[i]>=c) best=ages[i];
    if(best===null) return "Before "+p.age; if(best===H.endAge) return H.endAge+"+"; return best;};
  $("confTable").innerHTML="<tr><th>Confidence</th><th>Money lasts till age</th></tr>"+
    [50,65,75,80,90,95].map(c=>`<tr><td>${c}% confidence</td><td><b>${confAge(c/100)}</b></td></tr>`).join("");

  $("rrrNote").textContent=`No randomness, no tax: ${short(carMed)} at ${p.retAge} (median), spending ${short(main.need0)}/yr net of income, both in today's money. Real return = return after inflation.`;
  $("rrrTable").innerHTML="<tr><th>Real return</th><th>Money lasts till age</th></tr>"+[3,2,1,0,-1,-2].map(r=>{
    const a=rrrLasts(carMed,main.need0,r/100,p.retAge,150);
    return `<tr><td>${r>0?"+":""}${r}%</td><td>${a===Infinity?"Forever":a>=100?"100+":a<p.retAge?"Not even 1 year":a}</td></tr>`;}).join("");

  /* guardrails */
  if(DYN.includes(p.strategy)){
    $("spendCard").style.display="";
    $("spendTitle").textContent=({guardrails:"Guardrails",vanguard:"Percentage band",endow:"Endowment average",hybrid:"Endowment blend",forego:"Skip-inflation rule",ratchet:"Ratchet"})[p.strategy]+": how much you actually get to spend";
    const med=[],p10=[],lab=[];
    for(let i=retIdx;i<Y;i++){
      const c=[]; for(let s=0;s<n;s++) c.push(main.out.spend[s*Y+i]); c.sort((a,b)=>a-b);
      med.push(pct(c,0.5)*100); p10.push(pct(c,0.1)*100); lab.push(ages[i]);
    }
    drawChart("spendChart",{type:"line",data:{labels:lab,datasets:[
      {label:"Median",data:med,borderColor:brand,pointRadius:0,borderWidth:2.5},
      {label:"10th percentile (bad markets)",data:p10,borderColor:warn,pointRadius:0,borderWidth:2,borderDash:[6,4]}]},
      options:{responsive:true,maintainAspectRatio:false,interaction:{mode:"index",intersect:false},plugins:{tooltip:{callbacks:{label:c=>c.dataset.label+": "+c.raw.toFixed(0)+"%"}}},
        scales:{x:{title:{display:true,text:"Your age"}},y:{min:0,title:{display:true,text:"% of planned lifestyle spend"},ticks:{callback:v=>v+"%"}}}}});
  } else $("spendCard").style.display="none";

  /* failure analysis */
  const len=H.planIdx-retIdx+1, F=[], S=[];
  for(let s=0;s<n;s++){const st=eqStats(P,s,retIdx,len); (successOf({depl:main.depl[s],realAtPlan:main.realAtPlan[s]},H,p)?S:F).push(st);}
  const avg=(arr,k)=>arr.length?arr.reduce((a,x)=>a+(isFinite(x[k])?x[k]:0),0)/arr.length:NaN;
  const rowsF=[["Simulations",F.length.toLocaleString("en-IN"),S.length.toLocaleString("en-IN")],
    ["Equity CAGR, first 10 yrs of retirement",pc(avg(F,"c10")),pc(avg(S,"c10"))],
    ["Equity CAGR, whole retirement",pc(avg(F,"call")),pc(avg(S,"call"))],
    ["Worst 5-year equity CAGR",pc(avg(F,"worst5")),pc(avg(S,"worst5"))],
    ["Max equity drawdown",pc(avg(F,"mdd")),pc(avg(S,"mdd"))],
    ["Avg inflation, first 10 yrs",pc(avg(F,"inf10")),pc(avg(S,"inf10"))]];
  $("failTable").innerHTML=`<tr><th>Average across…</th><th>Failed</th><th>Succeeded</th></tr>`+rowsF.map(r=>`<tr><td>${r[0]}</td><td>${F.length?r[1]:"—"}</td><td>${S.length?r[2]:"—"}</td></tr>`).join("");
  if(F.length){
    const fa=lastFunded.filter(x=>x<H.planEnd).sort((a,b)=>a-b), gap=avg(S,"c10")-avg(F,"c10");
    let t=fa.length?`Failed plans ran out of money at a median age of <b>${Math.round(pct(fa,0.5))+1}</b> (earliest ${fa[0]+1}). `:`Failed plans had money till the end but fell short of your legacy target. `;
    t+=gap>0.02?`Their first-decade equity CAGR was <b>${(gap*100).toFixed(1)} points lower</b> — bad returns early in retirement (sequence risk) are the main danger. A bigger debt bucket or guardrails help.`:`Failures come from low returns and high inflation overall rather than just a bad start.`;
    $("failNote").innerHTML=t;
  } else $("failNote").textContent="No simulation failed.";

  const dg=[10,20,30].filter(y=>y<=Y).map(y=>{const c=[];for(let s=0;s<n;s++){let pr=1;for(let i=0;i<y;i++)pr*=1+P.eq[s*Y+i];c.push(Math.pow(pr,1/y)-1);}c.sort((a,b)=>a-b);return [y,pct(c,0.1),pct(c,0.5),pct(c,0.9)];});
  $("diagTable").innerHTML=`<tr><th>Period</th><th>10th pct</th><th>Median</th><th>90th pct</th></tr>`+dg.map(r=>`<tr><td>${r[0]}-year CAGR</td><td>${pc(r[1])}</td><td>${pc(r[2])}</td><td>${pc(r[3])}</td></tr>`).join("");
  let m=0,m2=0,im=0; const cnt=n*Y; for(let j=0;j<cnt;j++){m+=P.eq[j];im+=P.infl[j];} m/=cnt; im/=cnt; for(let j=0;j<cnt;j++) m2+=(P.eq[j]-m)**2;
  $("diagNote").textContent=`Realised yearly Indian equity return: mean ${pc(m)}, std-dev ${pc(Math.sqrt(m2/cnt))}. Average inflation ${pc(im)}.`+(p.model==="hist"?" (Historical: Nifty 50 rolling 12-month price returns, 2000–2026.)":"");

  R.order=Array.from({length:n},(_,s)=>s).sort((a,b)=>{
    const da=main.depl[a]===-1?1e9:main.depl[a], db=main.depl[b]===-1?1e9:main.depl[b];
    return da!==db?da-db:main.realAtPlan[a]-main.realAtPlan[b];});
  renderCashFlow();
}

let CF_ROWS=[];
function renderCashFlow(){
  if(!LAST) return;
  const {p,P,order}=LAST, q=parseFloat($("pathSel").value);
  const s=order[Math.round(q*(order.length-1))];
  const r=simulate(p,P,s,null,null,true), H=horizon(p);
  const yr0=new Date().getFullYear(), g=DYN.includes(p.strategy);
  const useIntl=p.intlShare>0, useGold=p.goldPct>0, useAcct=p.epfBal||p.epfMonthly||p.ppfBal||p.ppfYearly||p.npsBal||p.npsMonthly, useScss=p.scss>0;
  const C=[
    ["Age",x=>x.age,x=>x.age],
    ["Year",x=>yr0+x.i,x=>yr0+x.i],
    ["Phase",x=>x.isRet?"Retired":"Working",x=>x.isRet?"Retired":"Working"],
    ["Inflation",x=>x.i?pc(x.infl):"–",x=>(x.infl*100).toFixed(2)],
    ["Indian equity",x=>pc(x.re),x=>(x.re*100).toFixed(2)],
    useIntl&&["Intl equity",x=>pc(x.ri),x=>(x.ri*100).toFixed(2)],
    useGold&&["Gold",x=>pc(x.rg),x=>(x.rg*100).toFixed(2)],
    ["Debt",x=>pc(x.rd),x=>(x.rd*100).toFixed(2)],
    ["SIP invested",x=>x.contrib?short(x.contrib):"–",x=>Math.round(x.contrib)],
    useAcct&&["EPF/PPF/NPS in",x=>x.acct?short(x.acct):"–",x=>Math.round(x.acct)],
    ["Lifestyle",x=>x.life?short(x.life):"–",x=>Math.round(x.life)],
    ["Insurance + medical",x=>(x.prem+x.routine)?short(x.prem+x.routine):"–",x=>Math.round(x.prem+x.routine)],
    (p.medEvents||p.ltcOn)&&["Big bills / care",x=>(x.event+x.ltc)?(x.event?"🏥 ":"")+(x.ltc?"🧑‍⚕️ ":"")+short(x.event+x.ltc):"–",x=>Math.round(x.event+x.ltc)],
    ["Goals & recurring",x=>(x.goal+x.recur)?short(x.goal+x.recur):"–",x=>Math.round(x.goal+x.recur)],
    p.assets.length&&["Assets sold (after tax)",x=>x.asale?"🏠 "+short(x.asale):"–",x=>Math.round(x.asale||0)],
    ...[["edu","e","Education (sheet)"],["vac","v","Vacations (sheet)"],["lump","o","Big purchases (sheet)"]].map(([g,k,nm])=>p.sheet&&p.sheet.rows.some(r=>r.grp===g)&&[nm,x=>x.sx[k]?short(x.sx[k]):"–",x=>Math.round(x.sx[k])]),
    ["Income",x=>(x.inc+x.ann+x.scssInt)?short(x.inc+x.ann+x.scssInt):"–",x=>Math.round(x.inc+x.ann+x.scssInt)],
    ["Net flow",x=>short(x.need),x=>Math.round(x.need)],
    ["Tax paid",x=>x.fail?"–":short(x.tax),x=>x.fail?"":Math.round(x.tax)],
    ["Investments (end)",x=>x.fail?"Ran out":short(x.V[0]+x.V[1]+x.V[2]+x.V[3]),x=>x.fail?"RAN OUT":Math.round(x.V[0]+x.V[1]+x.V[2]+x.V[3])],
    useAcct&&["EPF/PPF/NPS",x=>x.accts?short(x.accts):"–",x=>Math.round(x.accts)],
    useScss&&["SCSS",x=>x.S?short(x.S):"–",x=>Math.round(x.S)],
    p.assets.length&&["Unsold assets (today's ₹)",x=>x.ast?short(x.ast/x.cum):"–",x=>Math.round((x.ast||0)/x.cum)],
    ["Total in today's ₹",x=>x.fail?"":short((x.V[0]+x.V[1]+x.V[2]+x.V[3]+x.S+x.accts)/x.cum),x=>x.fail?"":Math.round((x.V[0]+x.V[1]+x.V[2]+x.V[3]+x.S+x.accts)/x.cum)],
    ["Withdrawal rate",x=>x.isRet?pc(x.wr,2):"–",x=>x.isRet?(x.wr*100).toFixed(2):""],
    ["Equity %",x=>{const t=x.V[0]+x.V[1]+x.V[2]+x.V[3];return x.fail||!t?"":pc((x.V[0]+x.V[1])/t,0);},x=>{const t=x.V[0]+x.V[1]+x.V[2]+x.V[3];return x.fail||!t?"":((x.V[0]+x.V[1])/t*100).toFixed(1);}],
    g&&["Spend level",x=>x.isRet?pc(x.F,0):"–",x=>x.isRet?(x.F*100).toFixed(0):""]
  ].filter(Boolean);
  CF_ROWS=[C.map(c=>c[0])].concat(r.rows.map(x=>C.map(c=>c[2](x))));
  const body=r.rows.map(x=>`<tr class="${x.fail?"fail":""}${x.isRet&&x.i===r.retIdx&&x.i>0?" retrow":""}">`+C.map(c=>`<td>${c[1](x)}</td>`).join("")+"</tr>").join("");
  $("cfTable").innerHTML="<thead><tr>"+C.map(c=>`<th>${c[0]}</th>`).join("")+"</tr></thead><tbody>"+body+"</tbody>";
  const last=r.rows[r.rows.length-1];
  $("cfStatus").innerHTML="This simulation: "+(r.depl===-1?`<span class="pill good">Money lasts beyond ${H.endAge}</span>`:
    `<span class="pill ${successOf(r,H,p)?"good":"bad"}">Runs out at age ${last.age}</span>`);
}
$("pathSel").addEventListener("change",renderCashFlow);
$("csvBtn").addEventListener("click",()=>{
  if(!CF_ROWS.length) return;
  const csv=CF_ROWS.map(r=>r.map(c=>`"${String(c).replace(/"/g,'""')}"`).join(",")).join("\n");
  const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));
  a.download="findia-cashflow.csv"; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
});


/* ---------- save / load plan as CSV ---------- */
const CSV_VERSION=2;
function fieldInfo(k){
  const el=$(k); let section="", label=k;
  if(el){
    const card=el.closest(".card"); if(card){const h=card.querySelector("h2"); if(h) section=h.textContent.replace(/Optional|Essential|^\d+/g,"").trim();}
    const lab=document.querySelector(`label[for="${k}"]`); if(lab) label=lab.textContent.replace(/\s+/g," ").trim();
    else if(el.placeholder) label=el.placeholder;
    else if(el.closest(".choice")) label=k;
  }
  return {section,label};
}
const csvCell=x=>{const s=String(x==null?"":x);return /[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
function savePlan(){
  const v=getForm(), rows=[["field","value","section","description"]];
  rows.push(["findia_csv_version",CSV_VERSION,"File","Do not change this row. Edit the 'value' column in Excel/Sheets if you like, then load the file back."]);
  for(const k of Object.keys(DEFAULTS)){const i=fieldInfo(k); rows.push([k,typeof v[k]==="boolean"?(v[k]?"true":"false"):v[k],i.section,i.label]);}
  if(LAST){
    const {p,main,safeExp,needSip,earliest,extra}=LAST, H=horizon(p);
    rows.push([],["RESULTS — for your records only; ignored when you load this file","","",""]);
    const add=(a,b)=>rows.push(["result_"+a.replace(/\W+/g,"_").toLowerCase(),b,"Results",a]);
    add("Chance money lasts till "+H.planEnd,(main.success*100).toFixed(1)+"%");
    add("Chance money outlasts you (realistic lifespans)",(main.lifeSuccess*100).toFixed(1)+"%");
    add("Safe monthly spend at "+p.target+"% (today's INR)",Math.round(safeExp));
    if(needSip!=null) add("SIP needed per month at "+p.target+"%",isFinite(needSip)?Math.round(needSip):"not reachable");
    if(earliest!=null) add("Earliest retirement age at "+p.target+"%",earliest);
    if(extra!=null) add("Extra lump sum needed today at "+p.target+"%",isFinite(extra)?Math.round(extra):"not reachable");
    rows.push(["result_saved_on",new Date().toISOString().slice(0,10),"Results","Date saved"]);
  }
  const csv="\ufeff"+rows.map(r=>r.map(csvCell).join(",")).join("\r\n");
  const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  a.download="findia-retirement-plan.csv"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  $("status").textContent="Plan saved. Keep the file — use “Load plan” next time to continue.";
}
function parseCsv(text){
  text=text.replace(/^\ufeff/,""); const rows=[]; let row=[],cell="",q=false;
  const first=text.split(/\r?\n/)[0]||""; const D=(first.includes(";")&&!first.includes(","))?";":",";   // some regional Excel versions save with ;
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){ if(c==='"'){ if(text[i+1]==='"'){cell+='"';i++;} else q=false; } else cell+=c; }
    else if(c==='"') q=true;
    else if(c===D){row.push(cell);cell="";}
    else if(c==="\n"||c==="\r"){ if(c==="\r"&&text[i+1]==="\n")i++; row.push(cell);cell=""; if(row.some(x=>x!==""))rows.push(row); row=[]; }
    else cell+=c;
  }
  row.push(cell); if(row.some(x=>x!==""))rows.push(row); return rows;
}
const ENUMS={mode:["simple","detail","expert"],npsExtraTax:["slab","exempt"],wdOrder:["prop","debt"],outlook:["below","avg","above"],taxMode:["india","flat","none"],model:["mc","mct","hist"],strategy:["static","bucket","guardrails","vanguard","endow","hybrid","forego","ratchet","rbg"],
  r1inf:["infl","fixed"],r2inf:["infl","fixed"],i1grow:["infl","0","3","5"],i2grow:["infl","0","3","5"]};
function loadPlan(text){
  if(typeof FSheet!=="undefined"){ const old=FSheet.load(); if(old&&old.on){ old.on=false; FSheet.save(old); } }   // a saved plan file holds its own monthly number
  const rows=parseCsv(text), got={}, problems=[]; let ver=null;
  for(const r of rows){ const k=(r[0]||"").trim(); if(!k) continue;
    if(k==="findia_csv_version"){ver=r[1]; if(parseFloat(ver)>CSV_VERSION) throw new Error("This file was saved by a newer version of the calculator. Please use the latest page."); continue;}
    if(!(k in DEFAULTS)) continue;
    let val=(r[1]==null?"":String(r[1])).trim(), d=DEFAULTS[k];
    if(CHECKS.includes(k)){ got[k]=/^(true|1|yes|y)$/i.test(val); continue; }
    if(ENUMS[k]){ const m=ENUMS[k].find(x=>x.toLowerCase()===val.toLowerCase()); if(m!==undefined) got[k]=m; else problems.push(`${k}: "${val}" not recognised`); continue; }
    if(STRS.has(k)){ got[k]=val; continue; }
    if(val===""){ got[k]=""; continue; }
    const num=parseFloat(val.replace(/,/g,"")); if(isNaN(num)) problems.push(`${k}: "${val}" is not a number`); else got[k]=num;
  }
  const n=Object.keys(got).length;
  if(ver==null&&n<5) throw new Error("This doesn't look like a Findia plan file.");
  setForm({...DEFAULTS,...got});
  let msg=`Loaded ${n} fields from your file${ver?"":" (no version row found)"}. Check the numbers, then press “Calculate”.`;
  if(problems.length) msg+=` ⚠ Skipped: ${problems.slice(0,3).join("; ")}${problems.length>3?" …":""}`;
  const pm=document.body.dataset.mode; if(got.mode&&got.mode!==pm&&["detail","expert"].includes(got.mode)&&pm!==got.mode) msg+=` This file was saved in ${got.mode==="expert"?"Expert":"Detailed"} mode — open that calculator page to use all of its settings.`;
  $("status").textContent=msg;
}
$("saveBtn").addEventListener("click",savePlan);
$("loadBtn").addEventListener("click",()=>$("loadFile").click());
$("loadFile").addEventListener("change",async e=>{
  const f=e.target.files[0]; if(!f) return;
  try{ if(f.size>2e6) throw new Error("File too large."); loadPlan(await f.text()); }
  catch(err){ $("status").textContent="⚠ Could not load file: "+err.message; }
  e.target.value="";
});

/* ---------- init ---------- */
(function init(){
  try{const t=localStorage.getItem("findia_theme"); if(t) document.documentElement.dataset.theme=t;}catch(e){}
  let v={...DEFAULTS};
  try{
    if(location.hash.length>1){ const h=JSON.parse(decodeURIComponent(escape(atob(location.hash.slice(1)))));
      if(h._sheet&&typeof FSheet!=="undefined"){ const cl=FSheet.sanitize(h._sheet); if(cl) FSheet.save(cl); }
      if(!h._sheet&&typeof FSheet!=="undefined"){ const old=FSheet.load(); if(old&&old.on){ old.on=false; FSheet.save(old); } }   // a shared plan or story link has no sheet: use its own monthly number
      delete h._sheet; v={...v,...h}; }
    else {const s=localStorage.getItem(STORE_KEY); if(s) v={...v,...JSON.parse(s)};}
  }catch(e){}
  $("mode").value=document.body.dataset.mode||"simple";
  let imported=null, impAsOf="";
  try{                                                    // numbers handed over by the Import your holdings page, used once
    const raw=localStorage.getItem("findia_import");
    if(raw){ localStorage.removeItem("findia_import"); const q=JSON.parse(raw), ok=(x,lo,hi)=>typeof x==="number"&&isFinite(x)&&x>=lo&&x<=hi;
      if(q&&typeof q==="object"){ imported={}; if(typeof q.asOf==="string") impAsOf=q.asOf.replace(/[^0-9A-Za-z \-\/]/g,"").slice(0,20);
        if(ok(q.savings,0,1e12)) {v.savings=Math.round(q.savings); imported.savings=v.savings;}
        if(ok(q.eqPre,0,100)) {v.eqPre=Math.round(q.eqPre); imported.eqPre=v.eqPre;}
        if(ok(q.goldPct,0,50)) {v.goldPct=Math.round(q.goldPct); imported.goldPct=v.goldPct;}
        if(ok(q.intlShare,0,100)) {v.intlShare=Math.round(q.intlShare); imported.intlShare=v.intlShare;}
        if(v.eqPre+v.goldPct>100) v.eqPre=100-v.goldPct;
        if(!Object.keys(imported).length) imported=null; } }
  }catch(e){ imported=null; }
  setForm(v);
  if(imported){ const el=$("status"); if(el) el.textContent="Filled from your statement"+(impAsOf?" (as on "+impAsOf+")":"")+": savings and your starting mix. Everything else is as you had it. Check the boxes, then press Calculate."; }
  if(/[?&]run=1/.test(location.search)) setTimeout(()=>$("runBtn").click(),200);     // story links open a plan and calculate straight away
})();
