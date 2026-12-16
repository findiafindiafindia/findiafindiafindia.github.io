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
  function stat(r){var a=Array.prototype.slice.call(r.estate).sort(function(x,y){return x-y}),q=function(f){var x=(a.length-1)*f,lo=Math.floor(x),hi=Math.ceil(x);return a[lo]+(a[hi]-a[lo])*(x-lo)};return{ok:r.success,med:q(0.5),p10:q(0.1)}}
  for(ri=0;ri<rates.length;ri++){var row=[];for(si=0;si<shares.length;si++){(function(r,s){row.push(later(function(){return stat(go(mk({savings:cr,monthlyExp:cr*r/100/12,eqPre:s,eqRet:s,eqEnd:s,sims:2000})))}))})(rates[ri],shares[si]);}tab.push(row)}
  var vals=[],meds=[],p10s=[];for(ri=0;ri<tab.length;ri++){var rr=[],mm=[],pp=[];for(si=0;si<tab[ri].length;si++){var st=await tab[ri][si];rr.push(st.ok);mm.push(st.med);pp.push(st.p10)}vals.push(rr);meds.push(mm);p10s.push(pp)}
  var head='<thead><tr><th>Spending in year 1</th>'+shares.map(function(s){return'<th>'+s+'% equity</th>'}).join('')+'</tr></thead>';
  function cr2(v){return v<=0?'₹0':v>=1e7?'₹'+(v/1e7).toFixed(1)+' Cr':'₹'+Math.round(v/1e5)+' L'}
  function table(M,fmt,pickBest){var t='<div class="tblwrap"><table class="mtab">'+head+'<tbody>';
    for(ri=0;ri<rates.length;ri++){var best=0;if(pickBest)M[ri].forEach(function(v,i){if(v>M[ri][best])best=i});var hl=pickBest&&M[ri][best]>0;
      t+='<tr><td>'+rates[ri]+'% of corpus</td>'+M[ri].map(function(v,i){return'<td'+(hl&&i===best?' class="best"':'')+'>'+fmt(v)+'</td>'}).join('')+'</tr>'}
    return t+'</tbody></table></div>'}
  var h='<h3 class="sm" style="margin:6px 0">1. Chance the money lasts to 92</h3>'+table(vals,pc,true)+
   '<p class="sm">Share of simulated futures in which the money lasts to 92. The highlighted cell is the best in its row.</p>'+
   '<h3 class="sm" style="margin:14px 0 6px">2. A typical future: what is left at 92 (middle outcome, in today’s money)</h3>'+table(meds,cr2,true)+
   '<h3 class="sm" style="margin:14px 0 6px">3. A bad future: what is left at 92 in the unluckiest 10% of futures (today’s money)</h3>'+table(p10s,cr2,true)+
   '<p class="sm">A “₹0” means the money had run out by 92 in at least half of futures (table 2) or at least one in ten (table 3). Tables 2 and 3 show the shape behind table 1: at low spending, more equity usually lifts the middle outcome while the bad-future outcome can get worse (the tail-risk side); at high spending, a cautious mix runs out of growth (the return-sufficiency side). Equity here means the blended mix described on the calculators, rebalanced yearly. Same default assumptions as above.</p>';
  out.innerHTML=h;btn.disabled=false;
}


/* ---------- Experiment: equity that falls, stays flat or rises with age ---------- */
async function runGlide(){
  var btn=$('glRun'),out=$('glOut');btn.disabled=true;out.innerHTML='<p class="sm">Running… nine sets of simulations, a few seconds.</p>';
  var cr=val('glCorpus',0.5,200,3)*1e7, rates=[2.5,4,6], paths=[['Falls with age: 80% to 30%',80,30],['Stays flat: 55%',55,55],['Rises with age: 30% to 80%',30,80]],ri,pi;
  function stat(r){var a=Array.prototype.slice.call(r.estate).sort(function(x,y){return x-y});var x=(a.length-1)*0.1,lo=Math.floor(x),hi=Math.ceil(x);return{ok:r.success,p10:a[lo]+(a[hi]-a[lo])*(x-lo)}}
  var tab=[];
  for(ri=0;ri<rates.length;ri++){var row=[];for(pi=0;pi<paths.length;pi++){(function(r,a,b){row.push(later(function(){return stat(go(mk({savings:cr,monthlyExp:cr*r/100/12,eqPre:a,eqRet:a,eqEnd:b,sims:2000})))}))})(rates[ri],paths[pi][1],paths[pi][2])}tab.push(row)}
  var okv=[],p10=[];for(ri=0;ri<tab.length;ri++){var o=[],p=[];for(pi=0;pi<tab[ri].length;pi++){var st=await tab[ri][pi];o.push(st.ok);p.push(st.p10)}okv.push(o);p10.push(p)}
  var head='<thead><tr><th>Spending in year 1</th>'+paths.map(function(x){return'<th>'+x[0]+'</th>'}).join('')+'</tr></thead>';
  function cr2(v){return v<=0?'₹0':v>=1e7?'₹'+(v/1e7).toFixed(1)+' Cr':'₹'+Math.round(v/1e5)+' L'}
  function table(M,fmt){var t='<div class="tblwrap"><table class="mtab">'+head+'<tbody>';
    for(ri=0;ri<rates.length;ri++){var best=0;M[ri].forEach(function(v,i){if(v>M[ri][best])best=i});var hl=M[ri][best]>0;
      t+='<tr><td>'+rates[ri]+'% of corpus</td>'+M[ri].map(function(v,i){return'<td'+(hl&&i===best?' class="best"':'')+'>'+fmt(v)+'</td>'}).join('')+'</tr>'}
    return t+'</tbody></table></div>'}
  out.innerHTML='<h3 class="sm" style="margin:6px 0">1. Chance the money lasts to 92</h3>'+table(okv,pc)+
   '<h3 class="sm" style="margin:14px 0 6px">2. A bad future: what is left at 92 in the unluckiest 10% of futures (today’s money)</h3>'+table(p10,cr2)+
   '<p class="sm">The three paths start from different mixes and end at different mixes, so their average equity is the same, about 55%. The highlighted cell is the best in its row. A “₹0” means the money had run out by 92 in at least one future in ten.</p>';
  btn.disabled=false;
}

function pctl(arr,f){var a=Array.prototype.slice.call(arr).sort(function(x,y){return x-y});var x=(a.length-1)*f,lo=Math.floor(x),hi=Math.ceil(x);return a[lo]+(a[hi]-a[lo])*(x-lo)}
function col(r,key,idx){var Y=r.out[key].length/r.n,a=[],k,v;for(k=0;k<r.n;k++){v=r.out[key][k*Y+idx];a.push(isNaN(v)?0:v)}return a}
function pcs(x){return Math.round(x*100)+'%'}
function lk(x){return x<=0?'₹0':x>=1e7?'₹'+(x/1e7).toFixed(1)+' Cr':'₹'+Math.round(x/1e5)+' L'}
function cardsHtml(items){return '<div class="rcards">'+items.map(function(it){return '<div class="rcardx"><div class="rct">'+it.t+(it.hl?'<span class="rch">'+it.hl+'</span>':'')+'</div><dl>'+it.rows.map(function(r){return '<div><dt>'+r[0]+'</dt><dd>'+r[1]+'</dd></div>'}).join('')+'</dl></div>'}).join('')+'</div>'}

function irrAnnual(inv,pay,months,resid){var lo=-0.2,hi=0.5,f=function(m){var pv=0,k;for(k=1;k<=months;k++)pv+=pay/Math.pow(1+m,k);pv+=resid/Math.pow(1+m,months);return pv-inv};
  if(f(lo)<0)return -1;if(f(hi)>0)return 9.99;for(var i=0;i<80;i++){var mid=(lo+hi)/2;if(f(mid)>0)lo=mid;else hi=mid}return Math.pow(1+(lo+hi)/2,12)-1}
function runPayout(){
  var out=$('poOut'),inv=val('poInv',0.1,1000,10)*1e5,pay=val('poPay',0,1e7,20000),yrs=Math.round(val('poYrs',1,30,5)),res=val('poRes',0,100,0)/100*inv,mo=yrs*12;
  var total=pay*mo,yieldPct=pay*12/inv*100,own=Math.min(1,Math.max(0,(inv-res)/Math.max(1,total)));
  function pr(x){return x<=-0.99?'everything lost':(x*100).toFixed(1)+'%'}
  var rows=[[100,'You receive every payout as promised'],[70,'You receive 70% of the payouts'],[40,'You receive 40% of the payouts']].map(function(r){return{t:r[1],hl:(function(v){return pr(v)+(v<=-0.99?'':' a year')})(irrAnnual(inv,pay*r[0]/100,mo,res*(r[0]>=100?1:r[0]/100)))}});
  var items=[{t:'What the payout looks like',rows:[['Payout as a share of what you put in',yieldPct.toFixed(1)+'% a year'],['Total you receive over '+yrs+' years',lk(total)],['Left at the end',lk(res)]]},
    {t:'What it really returns',hl:pr(irrAnnual(inv,pay,mo,res))+(irrAnnual(inv,pay,mo,res)<=-0.99?'':' a year'),rows:[['Your own money coming back inside the payouts',total>0?Math.round(own*100)+' paise in every ₹1 paid':'n/a'],['Payouts plus what is left, against what you put in',(total+res)>=inv?'You get back '+lk(total+res-inv)+' more than you put in':'You get back '+lk(inv-total-res)+' less than you put in']]}];
  var h=cardsHtml(items)+'<p class="sm"><b>If some payouts do not arrive</b> (the operator under-delivers, a customer defaults, the asset earns less than planned):</p>'+cardsHtml(rows.map(function(r){return{t:r.t,hl:r.hl,rows:[]}}));
  h+='<p class="sm">The “true return” is the single yearly rate that turns what you put in into the payouts and what is left at the end (an IRR, worked out monthly). Compare that number, not the payout percentage, with what a plain deposit or the rest of your portfolio could earn. Payouts are not guaranteed: check who stands behind them and what happens if the business under-delivers. Taxes are ignored here.</p>';
  out.innerHTML=h;
}
async function runRules(){
  var btn=$('rlRun'),out=$('rlOut');btn.disabled=true;out.innerHTML='<p class="sm">Running… five rules, a few seconds.</p>';
  var cr=val('rlCorpus',0.5,200,3.2)*1e7, wr=val('rlRate',1.5,8,3.2)/100, age=60, last=29;
  var rules=[['static','Fixed amount, raised with inflation'],['forego','Skip the inflation rise after a down year'],['vanguard','Percentage band (up 5%, down 2.5% a year)'],['endow','3-year average of the portfolio'],['fixedpct','Same % of the portfolio every year']];
  var res=[],i;
  for(i=0;i<rules.length;i++){(function(k){res.push(later(function(){var r=go(mk({age:age,retAge:age,lifeAge:90,savings:cr,monthlyExp:cr*wr/12,strategy:k,gFloor:1,gCap:1000,sims:2000}));
    var sp=col(r,'spend',last),wl=col(r,'wealth',last);
    return{ok:r.success,i:[pctl(sp,.1),pctl(sp,.5),pctl(sp,.9)],c:[pctl(wl,.1),pctl(wl,.5),pctl(wl,.9)]}}))})(rules[i][0])}
  var data=[];for(i=0;i<res.length;i++)data.push(await res[i]);
  var items=[];for(i=0;i<rules.length;i++){var d=data[i];items.push({t:rules[i][1],hl:'Lasts '+pc(d.ok),rows:[['Income in year 30 (poor / typical / good)',pcs(d.i[0])+' / '+pcs(d.i[1])+' / '+pcs(d.i[2])],['Money left at 90, in today’s money (poor / typical / good)',lk(d.c[0])+' / '+lk(d.c[1])+' / '+lk(d.c[2])]]})}
  var h=cardsHtml(items);
  h+='<p class="sm">“Poor” is the unluckiest 10% of simulated futures, “typical” the middle, “good” the luckiest 10%. 100% means income is still what it was in year 1, in today’s money. Starting corpus: '+lk(cr)+' at 60, spending '+(wr*100).toFixed(1)+'% of it in year 1, for 30 years. Rules that follow the portfolio have no floor here, so you see their full swing.</p>';
  var a=data[0],f=data[4],g=data[1];
  h+='<p><b>What this run shows.</b> The fixed rule keeps income at 100% but the money left at 90, in today’s money, ranges from '+lk(a.c[0])+' (poor) to '+lk(a.c[2])+' (good). The follow-the-portfolio rule keeps the corpus in a tighter range ('+lk(f.c[0])+' to '+lk(f.c[2])+') but income in year 30 ranges from '+pcs(f.i[0])+' to '+pcs(f.i[2])+' of where it began. Skipping inflation increases protects the corpus (typical '+lk(g.c[1])+') by letting typical income slip to '+pcs(g.i[1])+'.</p>';
  out.innerHTML=h;btn.disabled=false;
}
async function runAnnuity(){
  var btn=$('anRun'),out=$('anOut');btn.disabled=true;out.innerHTML='<p class="sm">Running… four cases, a few seconds.</p>';
  var C=val('anCorpus',0.5,200,3)*1e7, wr=val('anRate',2,8,4)/100, pay=val('anPay',3,16,7)/100, age=Math.round(val('anAge',55,75,60)), shares=[0,0.2,0.4,0.6],res=[],i;
  for(i=0;i<shares.length;i++){(function(sh){res.push(later(function(){var ann=C*sh*pay;
    var r=go(mk({age:age,retAge:age,lifeAge:age+30,savings:C*(1-sh),monthlyExp:C*wr/12,incomes:ann>0?[{amt:ann,from:age,grow:0}]:[],strategy:'static',sims:2000}));
    return{ok:r.success,m:pctl(r.estate,.5),p:pctl(r.estate,.1)}}))})(shares[i])}
  var data=[];for(i=0;i<res.length;i++)data.push(await res[i]);
  var items=[];for(i=0;i<shares.length;i++){var d=data[i];items.push({t:shares[i]?(shares[i]*100)+'% of the corpus in an annuity':'No annuity (keep it all invested)',hl:'Lasts '+pc(d.ok),rows:[['Yearly annuity income',shares[i]?lk(C*shares[i]*pay):'none'],['Money left at the end, in today’s money (typical / bad case)',lk(d.m)+' / '+lk(d.p)]]})}
  var h=cardsHtml(items);
  h+='<p class="sm">Bought at '+age+' with a '+(pay*100).toFixed(1)+'% payout, level for life (it does not rise with inflation), no return of the purchase price, taxed as income. You spend '+(wr*100).toFixed(1)+'% of the full corpus in year 1, rising with inflation. “Money left” is in today’s ₹ at the end of 30 years; the bad case is the unluckiest 10% of futures. Try payout rates of 6%, 8% and 10%, and buying at 60 versus 70, to see how much the payout decides.</p>';
  out.innerHTML=h;btn.disabled=false;
}
document.addEventListener('DOMContentLoaded',function(){
  if(typeof genPaths!=='function'){var e=document.querySelectorAll('.exp');for(var i=0;i<e.length;i++)e[i].style.display='none';return}
  $('bkRun').addEventListener('click',runBucket);$('pxRun').addEventListener('click',runParadox);if($('glRun'))$('glRun').addEventListener('click',runGlide);$('rlRun').addEventListener('click',runRules);$('anRun').addEventListener('click',runAnnuity);if($('poRun'))$('poRun').addEventListener('click',runPayout);
});
})();
