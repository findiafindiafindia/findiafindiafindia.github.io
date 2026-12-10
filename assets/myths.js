/* Myths & evidence — live experiments on the same engine the calculators use. No data leaves the browser. */
(function(){
"use strict";
var $=function(id){return document.getElementById(id)};
var BASE={age:60,retAge:60,lifeAge:92,monthlyExp:80000,savings:3.2e7,sip:0,sipStep:0,eqGainPct:30,epfBal:0,epfMonthly:0,epfRate:8,ppfBal:0,ppfYearly:0,ppfRate:7,npsBal:0,npsMonthly:0,npsEq:50,npsLump:60,annRate:6.5,
couple:false,spAge:40,spLife:85,survPct:70,taxSplit:false,legacy:0,health:0,premium:0,premJump:15,healthInfl:9,lateAge:75,latePct:0,goals:[],recur:[],incomes:[],scss:0,scssRate:8,medEvents:false,ltcOn:false,
eqPre:50,eqRet:50,eqEnd:50,intlShare:0,goldPct:0,band:5,strategy:'static',buffer:5,gUp:20,gLow:20,gAdj:10,gFloor:60,model:'mc',inflMean:6,inflSD:2,eqMean:11,eqSD:18,intlMean:11,intlSD:17,goldMean:9,goldSD:15,debtMean:7,debtSD:2,
taxMode:'india',indexTax:true,ltcgHike:false,flatEq:12.5,flatDebt:15,sims:2500,seed:11,target:90,outlook:'avg',stressOn:false,assets:[]};
function mk(o){var p={},k;for(k in BASE)p[k]=BASE[k];for(k in o)p[k]=o[k];return p}
function go(p){var P=genPaths(p);return runAll(p,P,null,true)}
function avgEq(r){var Y=r.out.eqs.length/r.n,s=0,c=0,k,i,v;for(k=0;k<r.n;k++)for(i=0;i<Y;i++){v=r.out.eqs[k*Y+i];if(v>=0){s+=v;c++}}return c?s/c:0}
var pc=function(x){return Math.round(x*100)+'%'};
function later(fn){return new Promise(function(res){setTimeout(function(){res(fn())},30)})}
function val(id,min,max,d){var v=parseFloat($(id).value);if(!isFinite(v)||v<min||v>max)return d;return v}

/* ---------- Experiment 1: bucket vs a plain mix at the same average equity ---------- */
async function runBucket(){
  var btn=$('bkRun'),out=$('bkOut');btn.disabled=true;out.innerHTML='<p class="sm">Running thousands of simulated futures… a few seconds.</p>';
  var cr=val('bkCorpus',0.5,200,3.2)*1e7, sp=val('bkSpend',5000,2e6,80000), by=Math.round(val('bkBuf',1,10,5));
  var rows=[];
  var rb=await later(function(){return go(mk({savings:cr,monthlyExp:sp,strategy:'bucket',buffer:by}))});
  var q=Math.round(avgEq(rb)*100);
  var rs=await later(function(){return go(mk({savings:cr,monthlyExp:sp,eqPre:q,eqRet:q,eqEnd:q}))});
  var r5=await later(function(){return go(mk({savings:cr,monthlyExp:sp,eqPre:50,eqRet:50,eqEnd:50}))});
  var wr=(sp*12/cr*100).toFixed(1);
  var diff=Math.round((rs.success-rb.success)*100);
  var verdict=diff>=2?'At the same average equity, the plain mix did <b>'+diff+' points better</b> than the bucket here.':
              diff<=-2?'At the same average equity, the bucket did <b>'+(-diff)+' points better</b> here.':
              'At the same average equity the two came out <b>about the same</b> — which is what the research would predict.';
  out.innerHTML='<div class="tblwrap"><table class="mtab"><thead><tr><th>Plan</th><th>Average equity held</th><th>Money lasts to 92</th></tr></thead><tbody>'+
   '<tr><td>Bucket: '+by+' years of spending in debt, the rest in growth assets</td><td>'+q+'%</td><td><b>'+pc(rb.success)+'</b></td></tr>'+
   '<tr><td>Plain mix, rebalanced yearly, same average equity</td><td>'+q+'%</td><td><b>'+pc(rs.success)+'</b></td></tr>'+
   '<tr><td>Plain 50:50 mix, rebalanced yearly</td><td>50%</td><td><b>'+pc(r5.success)+'</b></td></tr></tbody></table></div>'+
   '<p>'+verdict+' The bucket holds far more equity than it looks like it does, and the 50:50 row shows how much that choice alone can matter. First-year spending here is '+wr+'% of the corpus.</p>'+
   '<p class="sm">Same assumptions as the calculators’ defaults (equity 11% with 18% swings, debt 7%, inflation 6%, India tax rules, retire at 60, plan to 92), '+rb.n+' simulated futures. Change the three boxes above and run it again.</p>';
  btn.disabled=false;
}

/* ---------- Experiment 2: does more equity always make retirement safer? ---------- */
async function runParadox(){
  var btn=$('pxRun'),out=$('pxOut');btn.disabled=true;out.innerHTML='<p class="sm">Running… this one does 15 sets of simulations, so give it a few seconds.</p>';
  var cr=val('pxCorpus',0.5,200,3)*1e7, shares=[20,40,60,80,100], rates=[2.5,4,6];
  var tab=[],ri,si;
  for(ri=0;ri<rates.length;ri++){var row=[];for(si=0;si<shares.length;si++){(function(r,s){row.push(later(function(){return go(mk({savings:cr,monthlyExp:cr*r/100/12,eqPre:s,eqRet:s,eqEnd:s,sims:2000})).success}))})(rates[ri],shares[si]);}tab.push(row)}
  var vals=[];for(ri=0;ri<tab.length;ri++){var rr=[];for(si=0;si<tab[ri].length;si++)rr.push(await tab[ri][si]);vals.push(rr)}
  var h='<div class="tblwrap"><table class="mtab"><thead><tr><th>Spending in year 1</th>'+shares.map(function(s){return'<th>'+s+'% equity</th>'}).join('')+'</tr></thead><tbody>';
  for(ri=0;ri<rates.length;ri++){var best=0;vals[ri].forEach(function(v,i){if(v>vals[ri][best])best=i});
    h+='<tr><td>'+rates[ri]+'% of corpus</td>'+vals[ri].map(function(v,i){return'<td'+(i===best?' class="best"':'')+'>'+pc(v)+'</td>'}).join('')+'</tr>'}
  h+='</tbody></table></div><p class="sm">Each cell: share of simulated futures in which the money lasts to 92. The highlighted cell is the best in its row. Equity here means the blended mix described on the calculators, rebalanced yearly. '+'Same default assumptions as above.</p>';
  out.innerHTML=h;btn.disabled=false;
}
document.addEventListener('DOMContentLoaded',function(){
  if(typeof genPaths!=='function'){var e=document.querySelectorAll('.exp');for(var i=0;i<e.length;i++)e[i].style.display='none';return}
  $('bkRun').addEventListener('click',runBucket);$('pxRun').addEventListener('click',runParadox);
});
})();
