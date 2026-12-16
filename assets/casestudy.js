/* Case study page: yearly-check tool, live re-run of the case on the shared engine, CSV download. Nothing leaves the browser. */
(function(){
"use strict";
var $=function(id){return document.getElementById(id)};
function val(id,min,max,d){var v=parseFloat($(id).value);if(!isFinite(v)||v<min||v>max)return d;return v}
function cr(x){return (x/1e7).toFixed(2)+' Cr'}
function L(x){return '₹'+(x/1e5).toFixed(1)+' L'}

/* ---------- the Rebate-Band Glide rules (same numbers as the engine defaults) ---------- */
var RB={min:10,max:30,ph0:1.8,slope:30,rs:1.25,rsK:100,rsMax:60,rl:0.005,gold:10};
function fundedRatio(port,spend,age,planEnd){
  var n=planEnd-age+1,L0=0,q;if(n<=0)return Infinity;
  for(q=0;q<n;q++)L0+=spend/Math.pow(1+RB.rl,q);
  return port/L0;
}
function equityPct(ph){
  var e=RB.min+RB.slope*Math.max(0,ph-RB.ph0);e=Math.max(RB.min,Math.min(RB.max,e));
  if(ph<RB.rs)e=Math.max(e,Math.min(RB.rsMax,RB.min+RB.rsK*(RB.rs-ph)));
  return e;
}
window.RBG={fundedRatio:fundedRatio,equityPct:equityPct,params:RB};

function runCheck(){
  var age=val('ycAge',40,95,45), end=val('ycEnd',age+1,110,90), port=val('ycPort',0.1,500,5)*1e7, sp=val('ycSpend',0.5,50,10)*1e5, out=$('ycOut');
  var ph=fundedRatio(port,sp,age,end), e=equityPct(ph), g=RB.gold, d=100-e-g, h;
  var band=12e5/0.07;
  if(ph<1) h='<p class="warnbox"><b>Behind plan.</b> Your portfolio does not yet cover the remaining years even at a cautious return. Options are to spend less, earn some income for a few more years, or plan for fewer years. This is where a conversation with a SEBI-registered adviser helps.</p>';
  else if(ph<RB.rs) h='<p class="sm"><b>Thin cushion.</b> The rule tilts a little more towards equity to give the plan a chance to catch up. That raises ups and downs, so keep two to three years of spending in the safe part.</p>';
  else if(ph<RB.ph0) h='<p class="sm"><b>Comfortable.</b> The rule holds the minimum equity share.</p>';
  else h='<p class="sm"><b>Well ahead.</b> The rule lets the equity share rise slowly, up to the maximum.</p>';
  out.innerHTML='<div class="ycres"><div><span>Funded ratio</span><b>'+(isFinite(ph)?ph.toFixed(2):'–')+'</b><small>portfolio ÷ cost of the remaining years</small></div>'+
    '<div><span>Equity</span><b>'+e.toFixed(0)+'%</b></div><div><span>Gold</span><b>'+g+'%</b></div><div><span>Debt</span><b>'+d.toFixed(0)+'%</b></div></div>'+h+
    '<p class="sm">Of the debt, keep an FD / government-security ladder only up to about <b>'+L(band)+'</b> in today’s money (its interest then stays inside the ₹12 L rebate band). Hold the rest of the debt in debt funds, which are taxed when sold. Adjust the band if rates differ from 7%.</p>';
}

/* ---------- live re-run of the case ---------- */
var BASE={age:45,retAge:45,lifeAge:90,monthlyExp:1000000/12,savings:5.2e7,sip:0,sipStep:0,eqGainPct:30,epfBal:0,epfMonthly:0,epfRate:8.25,ppfBal:0,ppfYearly:0,ppfRate:7.1,npsBal:0,npsMonthly:0,npsEq:50,npsLump:80,annRate:6.5,
couple:false,spAge:37,spLife:88,survPct:70,taxSplit:false,legacy:0,health:0,premium:0,premJump:15,healthInfl:9,lateAge:75,latePct:0,goals:[],recur:[],incomes:[],scss:0,scssRate:8.2,
medEvents:true,ev60:3,ev70:6,ev80:10,evCost:300000,ltcOn:true,ltcAge:80,ltcProb:8,ltcCost:360000,
eqPre:60,eqRet:60,eqEnd:60,intlShare:0,goldPct:0,band:5,strategy:'static',buffer:7,gUp:20,gLow:20,gAdj:10,gFloor:75,
model:'mc',inflMean:6,inflSD:2,eqMean:12,eqSD:18,intlMean:11,intlSD:17,goldMean:9,goldSD:15,debtMean:7,debtSD:2,
taxMode:'india',indexTax:true,ltcgHike:false,flatEq:12.5,flatDebt:15,sims:5000,seed:2024,target:98,outlook:'avg',stressOn:false,assets:[],
slabLim:null,slabRt:null,premBandsArr:null,startMix:null,modalAge:null};
var LK={inflAR:0.5,debtLink:0.9,debtLagW:0.5,debtSD:1};
var EL={inflAR:0.6,debtLink:0.35,debtLagW:0,debtSD:1};
var SCEN={Base:{},Linked:LK,Estimated:EL,Cautious:{inflAR:0.5,debtLink:0.9,debtLagW:0.5,debtSD:1,eqMean:10.5,debtMean:6.5},History:{inflAR:0.5,debtLink:0.9,debtLagW:0.5,debtSD:1,model:'hist'}};
function mk(o){var p={},k;for(k in BASE)p[k]=BASE[k];for(k in o)p[k]=o[k];return p}
function later(fn){return new Promise(function(res){setTimeout(function(){res(fn())},30)})}
function startEq(p,C){
  var n=p.lifeAge-p.age+1,L0=0,q;for(q=0;q<n;q++)L0+=p.monthlyExp*12/Math.pow(1+RB.rl,q);
  return equityPct(C/L0);
}
async function runLive(){
  var btn=$('lvRun'),out=$('lvOut');btn.disabled=true;out.innerHTML='<p class="sm">Running 5,000 simulated futures… this takes a few seconds.</p>';
  var C=val('lvCorpus',1,100,5.2)*1e7, sc=$('lvScen').value, st=$('lvStrat').value, sp=val('lvSeed',1,999999,2024);
  var o={savings:C,seed:sp}, k;for(k in SCEN[sc])o[k]=SCEN[sc][k];
  if(st==='rbg'){o.strategy='rbg';o.goldPct=RB.gold;}
  else if(st==='static2010'){o.strategy='static';o.eqPre=o.eqRet=o.eqEnd=20;o.goldPct=10;}
  else {o.strategy='static';o.eqPre=o.eqRet=o.eqEnd=60;o.goldPct=0;}
  var p=mk(o), e0=null;
  if(st==='rbg'){e0=startEq(p,C);p.eqPre=p.eqRet=p.eqEnd=e0;}
  var res=await later(function(){var P=genPaths(p);var r=runAll(p,P,null,true);
    var H=p.lifeAge-p.age,Y=P.Y,n=P.n,w=[],s;
    for(s=0;s<n;s++){var v=r.out.wealth[s*Y+H];w.push(v>0?v:0);}
    w.sort(function(a,b){return a-b});
    var tx=Array.prototype.slice.call(r.taxReal).sort(function(a,b){return a-b});
    return {succ:r.success,n:n,w10:w[Math.floor(n*0.1)],w50:w[n>>1],w90:w[Math.floor(n*0.9)],tax:tx[n>>1]};});
  out.innerHTML='<div class="ycres"><div><span>Money lasts to 90</span><b>'+(res.succ*100).toFixed(1)+'%</b><small>of '+res.n.toLocaleString('en-IN')+' futures</small></div>'+
   '<div><span>Typical money left at 90</span><b>'+cr(res.w50)+'</b><small>in today’s rupees</small></div>'+
   '<div><span>Unlucky 1 in 10 future</span><b>'+cr(res.w10)+'</b><small>left at 90, in today’s rupees</small></div>'+
   '<div><span>Lifetime tax, typical</span><b>'+L(res.tax)+'</b><small>in today’s rupees</small></div></div>'+
   (e0!=null?'<p class="sm">Starting mix from the rule: '+e0.toFixed(0)+'% equity, 10% gold, '+(90-e0).toFixed(0)+'% debt.</p>':'')+
   '<p class="sm">Same engine and same assumptions as the tables above. Change the corpus, the assumptions set or the random seed to see how steady the answer is.</p>';
  btn.disabled=false;
}

/* ---------- CSV of every table on the page ---------- */
function csvDownload(){
  var D=window.CASE_DATA||{},rows=[['Table','Row','Base','Linked','Cautious','History']],i,r;
  (D.compare||[]).forEach(function(x){rows.push(['Corpus for 98% (Cr)',x.name,x.b,x.l,x.c,x.h])});
  (D.ladder||[]).forEach(function(x){rows.push(['Step by step (Cr)',x.name,x.b,x.l,x.c,x.h])});
  (D.tax||[]).forEach(function(x){rows.push(['Tax sensitivity (Cr)',x.name,x.b,x.l,x.c,x.h])});
  (D.sens||[]).forEach(function(x){rows.push(['Assumption sensitivity (Cr)',x.name,x.b,x.l,x.c,''])});
  var csv=rows.map(function(r){return r.map(function(c){c=String(c==null?'':c);return /[",\n]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c}).join(',')}).join('\n');
  var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='findia-45-year-case-study-tables.csv';document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},500);
}

document.addEventListener('DOMContentLoaded',function(){
  if($('ycRun')){$('ycRun').addEventListener('click',runCheck);['ycAge','ycEnd','ycPort','ycSpend'].forEach(function(i){$(i).addEventListener('input',runCheck)});runCheck();}
  if($('lvRun'))$('lvRun').addEventListener('click',runLive);
  if($('csvBtn'))$('csvBtn').addEventListener('click',csvDownload);
  if($('prBtn'))$('prBtn').addEventListener('click',function(){window.print()});
});
})();
