"use strict";
/* ================= Findia retirement engine (no DOM) ================= */
const NIFTY_ROLLING = [
 -0.146665,-0.161942,0.032463,0.719064,0.106864,0.363463,0.398171,0.547822,-0.517924,0.757721,0.179646,-0.246078,0.276839,0.067665,0.314007,-0.040716,0.030061,0.286591,0.03154,0.120135,0.148791,0.241131,0.043109,0.200232,0.088048,0.105089,
 -0.113002,-0.216135,0.031189,0.737106,0.136984,0.458589,0.360244,0.258498,-0.440391,0.698377,0.12787,-0.055561,0.160659,0.009162,0.446632,-0.14147,0.131898,0.28819,-0.017811,0.104295,0.139675,0.271548,0.01847,0.230007,0.082067,0.077057,
 -0.183451,-0.15503,0.068865,0.693028,0.1683,0.46187,0.218045,0.394719,-0.470884,0.781237,0.08357,0.009963,0.057121,0.102655,0.418283,-0.215209,0.270843,0.181752,0.028538,0.037798,0.296922,0.151982,0.033556,0.270309,0.006461,0.138035,
 -0.248874,-0.01629,0.13401,0.811368,0.148951,0.671356,0.123164,0.2389,-0.361897,0.737729,0.111411,-0.091975,0.07303,0.179869,0.266509,-0.088744,0.18547,0.102595,0.149222,-0.260437,0.708557,0.188669,-0.00617,0.286137,0.053336,-0.050514,
 -0.200062,-0.036265,0.1387,0.922907,0.059297,0.869859,0.149052,0.263685,-0.327451,0.51938,0.089415,-0.087,0.129984,0.12922,0.221747,-0.040604,0.185236,0.154452,0.093812,-0.160848,0.483739,0.168856,0.05604,0.251283,0.076438,-0.013824,
 -0.154009,-0.119184,0.021299,0.473533,0.407224,0.47094,0.39891,0.133577,-0.086312,0.143301,0.093259,-0.114189,0.215609,0.207865,0.166414,-0.032506,0.179079,0.116048,0.110443,-0.19665,0.626371,0.064263,0.117353,0.213232,0.098475,-0.048555,
 -0.247108,-0.045272,0.072268,0.327422,0.475034,0.408573,0.380506,-0.064337,0.062133,0.238132,0.063114,-0.065089,0.106749,0.30291,0.099385,-0.009789,0.148894,0.125522,0.100206,-0.126373,0.525943,0.003713,0.215759,0.248857,0.062713,-0.064722,
 -0.195076,-0.106298,0.236805,0.376426,0.416669,0.359199,0.440959,-0.043283,0.070156,0.157805,0.021343,-0.046019,0.098145,0.344802,0.105021,0.012257,0.166641,0.127117,-0.021036,-0.004282,0.423305,0.088507,0.151019,0.260746,-0.007333,-0.015603,
 -0.244171,-0.041058,0.342424,0.202914,0.461449,0.431423,0.307755,-0.023385,0.069411,0.158957,-0.074246,0.051544,0.040595,0.453894,0.002049,0.102084,0.128904,0.17785,-0.056254,0.032775,0.504269,0.03653,0.083959,0.308217,-0.032061,-0.014225,
 -0.281457,0.053818,0.471455,0.231818,0.490413,0.379199,0.399575,-0.21916,0.296634,0.18627,-0.180158,0.153773,0.005672,0.388841,-0.002055,0.083185,0.136851,0.11675,0.049739,-0.020009,0.565189,-0.02923,0.148715,0.311808,-0.046537,-0.080874,
 -0.171362,-0.021192,0.635463,0.148567,0.326915,0.578952,0.576233,-0.511003,0.632995,0.277403,-0.114768,0.054949,0.121008,0.321315,-0.030897,0.069308,0.198364,0.004958,0.143533,-0.020009,0.517708,0.019129,0.059212,0.266173,0.06256,-0.103758,
 -0.158564,-0.016022,0.538118,0.21285,0.354029,0.490872,0.457441,-0.521919,0.826772,0.165103,-0.175649,0.216703,0.05051,0.390716,-0.07616,0.036374,0.243609,0.06356,0.108371,0.075479,0.309516,0.104278,0.073248,0.196216,0.085801,-0.001986
];
const NIFTY_COLS=26;   // 12 start-months x 26 years (2000-2025); each value = 12-month price return from that month-end
const NIFTY_MU=NIFTY_ROLLING.reduce((a,x)=>a+x,0)/NIFTY_ROLLING.length;
const NIFTY_SD=Math.sqrt(NIFTY_ROLLING.reduce((a,x)=>a+(x-NIFTY_MU)**2,0)/NIFTY_ROLLING.length);
const OUTLOOK_MODE={below:82,avg:86,above:90};   // Gompertz modal age of death
const GOMP_B=10;                                  // Gompertz dispersion (years)
const PREM_BANDS=[60,65,70,75,80];
const REBATE_LIMIT=1200000, SCSS_LIMIT=3000000, PPF_LIMIT=150000, EQ_EXEMPT=125000, BASIC_EXEMPT=400000;

const X=(p,k,d)=>(p[k]==null||p[k]===''||(typeof p[k]==='number'&&isNaN(p[k])))?d:p[k];   // expert parameter with default
const DEF_LIM=[400000,800000,1200000,1600000,2000000,2400000], DEF_RT=[0,5,10,15,20,25,30];
const modalAge=p=>X(p,'modalAge',null)!=null?p.modalAge:(OUTLOOK_MODE[p.outlook]||86);
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function makeNormal(rng){let spare=null;return function(){if(spare!==null){const s=spare;spare=null;return s;}let u,v,s;do{u=rng()*2-1;v=rng()*2-1;s=u*u+v*v;}while(s>=1||s===0);const m=Math.sqrt(-2*Math.log(s)/s);spare=v*m;return u*m;};}

function horizon(p){
  let planEnd=p.lifeAge, firstDeath=null;
  if(p.couple){
    const spEnd=p.age+(p.spLife-p.spAge);          // spouse's planned end, in YOUR age terms
    firstDeath=Math.min(p.lifeAge,spEnd);
    planEnd=Math.max(p.lifeAge,spEnd);
  }
  const endAge=Math.max(100,planEnd);
  return {planEnd,firstDeath,endAge,Y:endAge-p.age+1,planIdx:planEnd-p.age};
}

/* Gompertz death age given current age x */
function gompDeath(x,M,u,B){ B=B||GOMP_B; return x+B*Math.log(1-Math.log(u)*Math.exp((M-x)/B)); }

/* Random market paths, generated once and reused by every what-if (common random numbers). */
function genPaths(p){
  const H=horizon(p), Y=H.Y, n=Math.max(1,Math.floor(p.sims));
  const rng=mulberry32(Math.floor(p.seed)||1), N=makeNormal(rng);
  const eq=new Float64Array(n*Y), intl=new Float64Array(n*Y), gold=new Float64Array(n*Y),
        debt=new Float64Array(n*Y), infl=new Float64Array(n*Y), death=new Float64Array(n),
        medU=new Float64Array(n*Y), ltcU=new Float64Array(n*Y);
  const rngH=mulberry32((Math.floor(p.seed)||1)*7919+13);   // separate stream: health shocks don't change market paths
  for(let j=0;j<n*Y;j++){medU[j]=rngH();ltcU[j]=rngH();}
  /* optional job-loss draws for a year-by-year saving path: their own stream, made only when asked for, so nothing else moves */
  let jobU=null; if(p.savePath&&p.jobProb>0){ const rngJ=mulberry32((Math.floor(p.seed)||1)*1299709+31); jobU=new Float64Array(n*Y); for(let j=0;j<n*Y;j++) jobU[j]=rngJ(); }
  const df=Math.max(3,Math.round(X(p,'dfT',5))), tScale=Math.sqrt((df-2)/df);
  const tDraw=()=>{const z=N();let c=0;for(let k=0;k<df;k++){const x=N();c+=x*x;}return z/Math.sqrt(c/df)*tScale;};
  const M=modalAge(p), GB=X(p,'gompB',GOMP_B), blk=Math.max(1,Math.round(X(p,'blockLen',6)));
  const cl=x=>Math.max(-0.99,Math.min(0.99,x));
  const rho=cl(X(p,'rhoIntl',0.5)), rho2=Math.sqrt(1-rho*rho), rED=cl(X(p,'rhoED',0)), rED2=Math.sqrt(1-rED*rED),
        rIE=cl(X(p,'rhoIE',0)), rIE2=Math.sqrt(1-rIE*rIE), rGE=cl(X(p,'rhoGE',0)), rGE2=Math.sqrt(1-rGE*rGE);
  const LD=p.linkDebt===true; const iAR=cl(X(p,'inflAR',LD?0.6:0)), iAR2=Math.sqrt(1-iAR*iAR), dLink=X(p,'debtLink',LD?0.35:0), dLagW=Math.max(0,Math.min(1,X(p,'debtLagW',LD?0:0.5))), dSD=LD?Math.min(p.debtSD,1):p.debtSD;
  const dAR=cl(X(p,'debtAR',0)), dAR2=Math.sqrt(1-dAR*dAR);   // persistent part of debt-yield noise (off by default)
  for(let s=0;s<n;s++){
    const b=s*Y;
    let devPrev=0, dnPrev=0;   // inflation persistence and the lagged pass-through of inflation into debt yields (both off by default)
    if(p.model==='hist'){
      let f=0;
      while(f<Y){const slice=Math.floor(rng()*12)*NIFTY_COLS, st=Math.floor(rng()*NIFTY_COLS);
        for(let k=0;k<blk&&f<Y;k++){eq[b+f]=NIFTY_ROLLING[slice+((st+k)%NIFTY_COLS)];f++;}}
    }
    for(let i=0;i<Y;i++){
      let z;
      if(p.model==='hist') z=(eq[b+i]-NIFTY_MU)/NIFTY_SD;
      else { z=p.model==='mct'?tDraw():N(); eq[b+i]=Math.max(-0.95,p.eqMean/100+p.eqSD/100*z); }
      const zi=rho*z+rho2*(p.model==='mct'?tDraw():N());
      intl[b+i]=Math.max(-0.95,p.intlMean/100+p.intlSD/100*zi);
      gold[b+i]=Math.max(-0.9,p.goldMean/100+p.goldSD/100*(rGE*z+rGE2*N()));
      let dz=rED*z+rED2*N(); const iz=rIE*z+rIE2*N();
      if(dAR>0){ dz=dAR*dnPrev+dAR2*dz; dnPrev=dz; }
      let dev=p.inflSD/100*iz;
      if(iAR>0){ dev=iAR*devPrev+iAR2*dev; }
      const dpass=dLink>0?dLink*(dLagW*dev+(1-dLagW)*devPrev):0;
      debt[b+i]=Math.max(-0.5,p.debtMean/100+dpass+dSD/100*dz);
      infl[b+i]=Math.max(-0.05,p.inflMean/100+dev);
      devPrev=dev;
    }
    let d=gompDeath(p.age,M,Math.max(1e-12,rng()),GB);
    if(p.couple){const ds=gompDeath(p.spAge,M,Math.max(1e-12,rng()),GB)-p.spAge+p.age; d=Math.max(d,ds);}
    death[s]=Math.min(d,H.endAge+0.999);
  }
  const phZ=new Float64Array(n), Nph=makeNormal(mulberry32((Math.floor(p.seed)||1)*104729+7));   // own stream: the timing of slower years never changes market paths
  for(let j=0;j<n;j++) phZ[j]=Nph();
  return {n,Y,eq,intl,gold,debt,infl,death,medU,ltcU,phZ,jobU};
}

/* ---------- Tax (FY 2026-27, new regime) ---------- */
function slabRaw(x,k,T){            // slab tax before rebate and cess; T={lim:[..],rt:[%..]} optional
  if(x<=0) return 0;
  const br=(T&&T.lim)||DEF_LIM, rt=((T&&T.rt)||DEF_RT).map(r=>r/100);
  let tax=0, prev=0;
  for(let j=0;j<rt.length;j++){const top=j<br.length?br[j]*k:Infinity; if(x>prev) tax+=(Math.min(x,top)-prev)*rt[j]; prev=top;}
  return tax;
}
function slabTax(x,k,T,reb0,cess){  // slab-only income incl. 87A rebate and marginal relief, with cess
  if(x<=0) return 0;
  const reb=(reb0==null?REBATE_LIMIT:reb0)*k; if(x<=reb) return 0;
  return Math.min(slabRaw(x,k,T),x-reb)*(1+(cess==null?4:cess)/100);
}
/* R = realised amounts for ONE person: eq = listed equity LTCG (112A), lt = other LTCG at 12.5% (gold, intl), slab = slab-rate income */
/* planned change in everyday (living) spending by age, as a multiple of the amount at the start of retirement.
   It combines the later-life steps, an optional gradual decline (curveFrom / curveRate / curveFloor) and costs that end at a given age (p.ends: share of the monthly expense, age it stops). All default to no change. */
function spendFactor(p,a,z){
  let f=(a>=p.lateAge?1+p.latePct/100:1)*(a>=X(p,'lateAge2',999)?1+X(p,'latePct2',0)/100:1);
  /* gradual decline: p.curveSeg = [[age the phase starts, % a year it falls], ...] (go-go, slow-go, no-go); or one phase from curveFrom / curveRate.
     curveSd = how many years the start of each phase differs between people; z is one standard normal draw per simulated future. */
  const segs=(p.curveSeg&&p.curveSeg.length)?p.curveSeg:(X(p,'curveRate',0)>0?[[X(p,'curveFrom',65),X(p,'curveRate',0)]]:[]);
  if(segs.length){
    const sd=X(p,'curveSd',0), sh=(sd>0&&z)?Math.max(-2*sd,Math.min(2*sd,Math.round(sd*z))):0;
    let g=1;
    for(let i=0;i<segs.length;i++){ const from=segs[i][0]+sh, to=i+1<segs.length?segs[i+1][0]+sh:Infinity, yrs=Math.max(0,Math.min(a,to)-from); if(yrs>0) g*=Math.pow(1-segs[i][1]/100,yrs); }
    const csh=X(p,'curveShare',100)/100;   // share of the spending the curve applies to (the rest, such as a health premium, is not reduced)
    f*=(1-csh)+csh*Math.max(X(p,'curveFloor',50)/100,g);
  }
  if(p.ends&&p.ends.length){ let g=0; for(const e of p.ends) if(a>=e.age) g+=e.sh; f*=Math.max(0,1-g); }
  return f;
}
function taxPerson(p,R,i,k){
  if(p.taxMode==='none') return 0;
  if(p.taxMode==='flat') return Math.max(0,R.eq+R.lt)*p.flatEq/100+Math.max(0,R.slab)*p.flatDebt/100;
  const base=X(p,'ltcgRate',12.5), rate=(p.ltcgHike?Math.min(30,base+2.5*Math.floor(i/3)):base)/100, cs=1+X(p,'cess',4)/100;
  const T={lim:p.slabLim,rt:p.slabRt};
  const slab=Math.max(0,R.slab), reb=X(p,'rebateLimit',REBATE_LIMIT)*k;
  let eq=Math.max(0,R.eq-X(p,'eqExempt',EQ_EXEMPT)*k), lt=Math.max(0,R.lt);
  const total=slab+eq+lt;                                // total income decides 87A eligibility
  let unused=Math.max(0,X(p,'basicExempt',BASIC_EXEMPT)*k-slab);            // residents can use unused basic exemption against LTCG
  const u1=Math.min(unused,lt); lt-=u1; unused-=u1; eq-=Math.min(unused,eq);
  let tax=(total<=reb?0:slabRaw(slab,k,T))+(eq+lt)*rate;   // 87A rebate never applies to the 12.5% capital-gains tax
  if(total>reb){ if(X(p,'mrSlabOnly',0)) tax=Math.min(slabRaw(slab,k,T),total-reb)+(eq+lt)*rate; else tax=Math.min(tax,total-reb); }   // marginal relief just above the rebate limit (option: cap the slab tax only)
  return tax*cs;
}
function taxCalc(p,R,i,k){
  if(p.couple&&p.taxSplit) return 2*taxPerson(p,{eq:R.eq/2,lt:R.lt/2,slab:R.slab/2},i,k);
  return taxPerson(p,R,i,k);
}

/* target weights [domestic equity, international equity, gold, debt] */
function weights(p,eqPct){
  const e=Math.max(0,Math.min(100,eqPct)); let g=Math.max(0,Math.min(100,p.goldPct)); if(e+g>100) g=100-e;
  const is=Math.max(0,Math.min(100,p.intlShare))/100;
  return [e*(1-is)/100,e*is/100,g/100,(100-e-g)/100];
}
const CAT=['eq','lt','lt','slab'];

/* Simulate one path. ov overrides: expense (monthly), sip, retAge, extra (lump sum today). */
function simulate(p,P,s,ov,out,rec){
  const H=horizon(p), Y=P.Y, b=s*Y, o=ov||{};
  const monthly=o.expense!=null?o.expense:p.monthlyExp;
  /* Optional year-by-year expense sheet (p.sheet.rows: {grp,ex,amt[age]}). amt is the yearly amount in today's money;
     ex = extra inflation on top of the simulated general inflation. When absent, everything below behaves exactly as before. */
  const SH=(p.sheet&&p.sheet.rows&&p.sheet.rows.length)?p.sheet:null, shHealth=!!(SH&&SH.hasHealth);
  const shScale=(SH&&o.expense!=null&&p.monthlyExp>0)?o.expense/p.monthlyExp:1;   // 'safe spend' solver scales the living rows
  const sip=o.sip!=null?o.sip:p.sip;
  const retAge=o.retAge!=null?o.retAge:p.retAge;
  const extra=o.extra||0;
  const retIdx=Math.max(0,retAge-p.age);
  const bandsArr=p.premBandsArr||PREM_BANDS, ppfCap=X(p,'ppfCap',PPF_LIMIT), scssCap=X(p,'scssCap',SCSS_LIMIT), scssPen=1-X(p,'scssPenalty',1)/100,
        npsFee=X(p,'npsFee',0.2)/100, gCap=X(p,'gCap',150)/100, npsFree=X(p,'npsTaxFree',60), npsExtraTaxed=X(p,'npsExtraTax','slab')!=='exempt',
        lifeInfl=X(p,'lifeInfl',0)/100, wdDebt=X(p,'wdOrder','prop')==='debt';
  const st=p.stressOn?{from:X(p,'stressFrom',null)!=null?p.stressFrom-p.age:retIdx,n:Math.max(1,X(p,'stressYears',2)),eq:X(p,'stressEq',-30)/100,infl:X(p,'stressInfl',null)}:null;
  const inStress=i=>st&&i>=st.from&&i<st.from+st.n;
  const inflAt=i=>(inStress(i)&&st.infl!=null)?st.infl/100:P.infl[b+i];
  const persons=p.couple?2:1, rb=p.strategy==='rbg', bucket=p.strategy==='bucket', guard=p.strategy==='guardrails', dyn=['vanguard','endow','hybrid','forego','ratchet','fixedpct'].includes(p.strategy);
  const zPh=(P.phZ&&X(p,'curveSd',0)>0)?P.phZ[s]:0, lateF=a=>spendFactor(p,a,zPh);
  const survF=a=>(H.firstDeath!=null&&a>H.firstDeath)?p.survPct/100:1;
  const glideYears=Math.max(1,H.planIdx-retIdx);
  const V=[0,0,0,0],B=[0,0,0,0];
  const tot=()=>V[0]+V[1]+V[2]+V[3];
  const buy=(j,a)=>{if(a>0){V[j]+=a;B[j]+=a;}};
  const sellJ=(j,a,R)=>{ if(a<=0||V[j]<=0) return; a=Math.min(a,V[j]);
    const f=B[j]/V[j]; if(R) R[CAT[j]]+=a*(1-f); B[j]-=a*f; V[j]-=a; if(V[j]<1e-6){V[j]=0;B[j]=0;} };
  const sellProp=(a,idx,R)=>{const L=idx.reduce((x,j)=>x+V[j],0); if(L<=0) return 0; a=Math.min(a,L); const sh=idx.map(j=>a*V[j]/L); idx.forEach((j,q)=>sellJ(j,sh[q],R)); return a;};
  const sellDebtFirst=(a,R)=>{const d=Math.min(a,V[3]); sellJ(3,d,R); if(a-d>0) sellProp(a-d,[0,1,2],R);};
  const investW=(a,w)=>{for(let j=0;j<4;j++) buy(j,a*w[j]);};
  const rebalanceTo=(w,R,force)=>{
    const T=tot(); if(T<=0) return;
    let dev=0; for(let j=0;j<4;j++) dev=Math.max(dev,Math.abs(V[j]/T-w[j]));
    if(!force&&dev*100<=p.band) return;
    let cash=0; for(let j=0;j<4;j++){const x=V[j]-w[j]*T; if(x>0){sellJ(j,x,R);cash+=x;}}
    const under=[0,1,2,3].map(j=>Math.max(0,w[j]*T-V[j])), us=under.reduce((a,x)=>a+x,0);
    if(us>0) for(let j=0;j<4;j++) buy(j,cash*under[j]/us);
  };
  /* ---- Rebate-Band Glide (strategy 'rbg'): equity share follows how well the portfolio covers the rest of the plan ----
     funded ratio = portfolio / present value of remaining planned spending (discounted at a cautious real rate).
     equity % = multiplier x (1 - 1/funded ratio), kept between a minimum and a maximum. Defaults are the values chosen on the case-study page. */
  const rbSlope=X(p,'rbSlope',30), rbPh0=X(p,'rbPh0',1.8), rbMin=X(p,'rbMin',10), rbMax=X(p,'rbMax',30), rbRL=X(p,'rbRL',0.5)/100, rbLo=X(p,'rbLo',0.9), rbHi=X(p,'rbHi',1.1),
        rbCut=X(p,'rbCut',10)/100, rbFloor=X(p,'rbFloor',100)/100, rbTax=X(p,'rbTax',1)===1||X(p,'rbTax',1)===true, rbHar=X(p,'rbHar',1)===1||X(p,'rbHar',1)===true;
  const rbNeed=(j)=>{ // planned real need in year j (today's money), before any flexing
    const a=p.age+j, mi=Math.pow((1+p.healthInfl/100)/(1+p.inflMean/100),j);
    let n=monthly*12*Math.pow(1+lifeInfl,j)*lateF(a)*survF(a)+(p.premium+p.health)*mi*survF(a);
    for(const r of p.recur) if(a>=r.from&&a<=r.to) n+=r.infl?r.amt:r.amt/Math.pow(1+p.inflMean/100,j);
    for(const I of p.incomes) if(a>=Math.max(I.from==null?0:I.from,retAge)&&(I.to==null||a<=I.to)) n-=I.amt;
    return Math.max(0,n); };
  const rbPV=new Float64Array(H.planIdx+3);   // present value of planned real spending from year j to plan end
  if(rb) for(let j=H.planIdx;j>=0;j--) rbPV[j]=rbNeed(j)+rbPV[j+1]/(1+rbRL);
  const rbPhi=(j,cumJ)=> (j>H.planIdx||j<0||!(rbPV[j]>0))?Infinity:(tot()+S)/cumJ/rbPV[j];
  const rbRs=X(p,'rbRs',1.25), rbRsK=X(p,'rbRsK',100), rbRsMax=X(p,'rbRsMax',60);
  const rbEqPct=(j,cumJ)=>{ const ph=rbPhi(j,cumJ); let e=rbMin+rbSlope*Math.max(0,(isFinite(ph)?ph:9)-rbPh0); e=Math.max(rbMin,Math.min(rbMax,e));
    if(rbRs>0&&ph<rbRs) e=Math.max(e,Math.min(rbRsMax,rbMin+rbRsK*(rbRs-ph)));   // rescue tilt: if the plan is falling behind, take more growth to catch up
    return e; };
  let eqNow=0;   // current cumulative price level, kept in step by the main loop (used by the dynamic target)
  const eqTargetAt=i=> (rb&&i>=retIdx) ? rbEqPct(i,eqNow) : i<retIdx ? p.eqPre : p.eqRet+(p.eqEnd-p.eqRet)*Math.min(1,(i-retIdx)/glideYears);
  /* Optional non-liquid assets (land, house, physical gold): p.assets=[{val,g,cost,tax,mode:'all'|'part'|'keep',minAge}]. They grow at their own rate and
     are sold ONLY when the liquid portfolio cannot pay the year's spending or tax; proceeds (after tax on the gain) are invested per the target mix.
     Unsold assets count towards what heirs receive. With no assets, none of this code runs. */
  const AS=(p.assets&&p.assets.length)?p.assets.map(a=>({val:a.val,g:a.g,cost:a.cost,tax:a.tax,mode:a.mode,minAge:a.minAge,frac:1})):null;
  const assetSale=AS?AS.map(()=>-1):null;
  const assetNow=i=>{let t=0; if(AS) for(const a of AS) t+=a.val*a.frac*Math.pow(1+a.g/100,i); return t;};
  const rescue=(short,i,age)=>{
    if(!AS) return 0;
    for(let q=0;q<AS.length;q++){ const a=AS[q]; if(a.mode==='keep'||a.frac<=1e-9||age<a.minAge) continue;
      const A=a.val*a.frac*Math.pow(1+a.g/100,i); if(!(A>0)) continue;
      const C=a.cost*a.frac, net=1-(Math.max(0,A-C)/A)*(a.tax/100);
      const f=a.mode==='part'?Math.min(1,short/(A*net)):1, proceeds=A*f*net;
      a.frac*=(1-f); if(assetSale[q]<0) assetSale[q]=age;
      investW(proceeds,weights(p,eqTargetAt(i))); return proceeds; }
    return 0;
  };

  // starting position
  const w0=(p.startMix&&p.startMix.length===4)?p.startMix:weights(p,retIdx>0?p.eqPre:p.eqRet), L0=p.savings+extra;
  const gn=[X(p,'eqGainPct',0),X(p,'gainIntl',null),X(p,'gainGold',null),X(p,'gainDebt',0)].map((g,j)=>(j===1||j===2)&&g==null?X(p,'eqGainPct',0):g);
  for(let j=0;j<4;j++){V[j]=L0*w0[j]; B[j]=w0[j]*(p.savings*(1-gn[j]/100)+extra);}   // new lump sum has no gain
  let epf=p.epfBal, ppf=p.ppfBal, nps=p.npsBal, S=0, ann=0;
  let ltcOn=false, healthReal=0;
  let hist=[], lastR=-99, cum0=1, retN=0, brN=0, minF=1;
  let F=1, WR0=null, cum=1, depl=-1, taxReal=0, realAtPlan=0, corpusAtRet=0, need0=NaN, wrRet=NaN;
  const incStart=p.incomes.map(()=>null);
  const npsIdx=Math.max(retIdx,Math.round(X(p,'npsAge',60))-p.age);          // NPS cannot be withdrawn before this age
  const npsExit=R=>{ const lump=nps*p.npsLump/100;
    if(npsExtraTaxed) R.slab+=nps*Math.max(0,p.npsLump-npsFree)/100;       // lump sum above the tax-free share taxed at slab (conservative)
    ann=nps*(1-p.npsLump/100)*p.annRate/100; nps=0; return lump; };
  const egr=X(p,'epfGrow',null), ngr=X(p,'npsGrow',null);                  // salary-linked contribution growth (default = SIP step-up)
  let carry={eq:0,lt:0,slab:0};     // gains realised by selling to pay last year's tax are taxed next year
  const rows=rec?[]:null;

  for(let i=0;i<Y;i++){
    if(i>0) cum*=(1+inflAt(i));
    eqNow=cum;
    const age=p.age+i, k=p.indexTax?cum:1, isRet=i>=retIdx;
    const R={eq:carry.eq,lt:carry.lt,slab:carry.slab}; carry={eq:0,lt:0,slab:0};
    let transfer=0, toScss=0, asale=0;

    // ---- retirement day: EPF/PPF/NPS mature, SCSS bought, bucket set up
    if(isRet&&i===retIdx){
      transfer=epf+ppf; epf=ppf=0;
      if(npsIdx===retIdx) transfer+=npsExit(R);
      investW(transfer,weights(p,p.eqRet));
      if(p.scss>0){ toScss=Math.min(p.scss,scssCap*persons,tot()); sellDebtFirst(toScss,R); S=toScss; }
    }

    if(isRet&&i===npsIdx&&npsIdx>retIdx&&nps>0){ const t=npsExit(R); investW(t,weights(p,eqTargetAt(i))); transfer+=t; }   // NPS unlocks later than retirement

    // ---- spending
    let shL=0, shH=0, shE=0, shV=0, shO=0;
    if(SH) for(const r of SH.rows){ const a=r.amt[age]; if(a){ const v=a*cum*Math.pow(1+r.ex/100,i);
      if(r.grp==='living') shL+=v; else if(r.grp==='health') shH+=v; else if(r.grp==='edu') shE+=v; else if(r.grp==='vac') shV+=v; else shO+=v; } }
    const shX=shE+shV+shO, sx={e:shE,v:shV,o:shO};
    const lifeBase=SH?shL*shScale:monthly*12*cum*Math.pow(1+lifeInfl,i);   // before planned later-life / survivor changes
    const lifePlan=isRet?(SH?lifeBase:lifeBase*lateF(age)*survF(age)):0;     // with a sheet, the user already sets spending year by year
    if(guard&&isRet&&i>retIdx&&WR0!=null){
      const T=tot();
      if(T>0){const wr=lifeBase*F/T;           // compare like with like: planned drops are not a market signal
        if(wr>WR0*(1+p.gUp/100)) F=Math.max(p.gFloor/100,F*(1-p.gAdj/100));
        else if(wr<WR0*(1-p.gLow/100)) F=Math.min(gCap,F*(1+p.gAdj/100));}
    }
    if(dyn&&isRet&&i>retIdx&&WR0!=null){
      const T=tot();
      if(T>0&&lifeBase>0){
        const tgt=WR0*T/lifeBase, k=p.strategy;      // spend today's share of the portfolio, as at the start of retirement
        if(k==='vanguard') F=Math.min(F*1.05,Math.max(F*0.975,tgt));          // real spending may rise at most 5% / fall at most 2.5% a year
        else if(k==='endow'){ const h=[T].concat(hist.slice(-2)); F=WR0*(h.reduce((a,x)=>a+x,0)/h.length)/lifeBase; }
        else if(k==='fixedpct') F=tgt;                                       // withdraw the same share of the portfolio every year (used on the Myths page)
        else if(k==='hybrid') F=0.5*F+0.5*tgt;                                // half steady, half follows the portfolio
        else if(k==='forego'){ if(T<=hist[hist.length-1]) F=F/(1+inflAt(i)); } // no inflation rise after a year the portfolio did not grow
        else if(k==='ratchet'){ if(T/cum>1.5*hist[0]/cum0&&i-lastR>=3){F*=1.10;lastR=i;} }   // permanent 10% raise when 50% above the start, at most every 3 years
        F=Math.min(gCap,Math.max(p.gFloor/100,F));
      }
      hist.push(T);
    }
    if(rb&&isRet&&i>retIdx&&rbFloor<1){      // protective cut / restore, only if the plan allows flexing (floor below 100%)
      const ph=rbPhi(i,cum);
      if(ph<rbLo) F=Math.max(rbFloor,F*(1-rbCut)); else if(ph>rbHi&&F<1) F=Math.min(1,F*(1+rbCut));
    }
    const life=lifePlan*F;
    // ---- healthcare: premium with age-band jumps, routine costs, random big bills, long-term care
    const mi=Math.pow(1+p.healthInfl/100,i), alive=(H.firstDeath!=null&&age>H.firstDeath)?1:persons;
    const bands=bandsArr.filter(a=>age>=a).length-bandsArr.filter(a=>p.age>=a).length;   // jumps still to come
    const prem=isRet?(shHealth?shH:p.premium*mi*Math.pow(1+p.premJump/100,bands)*survF(age)):0;
    const routine=isRet&&!shHealth?p.health*mi*survF(age):0;
    let event=0;
    if(p.medEvents){ const pe=(age>=80?p.ev80:age>=70?p.ev70:age>=60?p.ev60:0)/100;
      if(pe>0&&P.medU[b+i]<1-Math.pow(1-pe,alive)) event=p.evCost*mi; }
    if(p.ltcOn&&!ltcOn&&age>=p.ltcAge&&P.ltcU[b+i]<p.ltcProb/100) ltcOn=true;
    const ltc=ltcOn?p.ltcCost*cum:0;              // mostly caregiver wages: grows with general inflation
    const health=prem+routine+event+ltc;
    healthReal+=health/cum;
    let goal=0; for(const g of p.goals) if(g.age===age) goal+=g.infl==null?g.amt*cum:g.amt*Math.pow(1+g.infl/100,i);
    let recur=0; for(const r of p.recur) if(age>=r.from&&age<=r.to) recur+=r.infl?r.amt*cum:r.amt;
    let inc=0;
    if(isRet) p.incomes.forEach((I,j)=>{ if(age>=Math.max(I.from==null?0:I.from,retAge)&&(I.to==null||age<=I.to)){
      if(!incStart[j]) incStart[j]={cum,i};
      inc+=I.grow==='infl'?I.amt*cum:I.amt*incStart[j].cum*Math.pow(1+I.grow/100,i-incStart[j].i); }});
    const scssInt=S*p.scssRate/100;
    R.slab+=ann+scssInt;
    let contrib=0, acct=0;
    if(!isRet){
      const sx=Math.pow(1+p.sipStep/100,i);
      contrib=sip*12*sx;
      /* optional saving path: what is left each year in today's money (can be negative), carried at the simulated price level.
         A job loss takes away some months of the earner's income in that year. */
      if(p.savePath&&i<p.savePath.length){
        contrib=p.savePath[i]*cum;
        if(P.jobU&&p.jobProb>0&&P.jobU[b+i]<p.jobProb/100&&p.saveInc) contrib-=(p.saveInc[i]||0)*cum*Math.min(12,p.jobMonths||0)/12;
      }
      const e=p.epfMonthly*12*(egr==null?sx:Math.pow(1+egr/100,i)), pp=Math.min(ppfCap,p.ppfYearly), nn=p.npsMonthly*12*(ngr==null?sx:Math.pow(1+ngr/100,i));
      epf+=e; ppf+=pp; nps+=nn; acct=e+pp+nn;
    }
    const need=life+health+goal+recur+shX-inc-ann-scssInt-contrib;
    const needRec=Math.max(0,life+prem+routine+recur-inc-ann-scssInt);   // recurring need only: sizes the bucket

    if(isRet&&i===retIdx){
      const T0=tot();
      need0=(life+prem+routine+goal+recur+shX-inc-ann-scssInt)/cum;
      corpusAtRet=(T0+S)/cum;
      WR0=T0>0?lifeBase/T0:Infinity; hist=[T0]; cum0=cum;
      wrRet=T0>0?Math.max(0,need)/T0:Infinity;
      if(bucket){
        const D=Math.min(T0,p.buffer*needRec), w=weights(p,p.eqRet), g=w[0]+w[1]+w[2];
        const tw=g>0?[w[0]/g*(T0-D)/T0,w[1]/g*(T0-D)/T0,w[2]/g*(T0-D)/T0,D/T0]:[0,0,0,1];
        if(T0>0) rebalanceTo(tw,R,true);
      }
      if(rb&&T0>0) rebalanceTo(weights(p,rbEqPct(i,cum)),R,true);   // Rebate-Band Glide starts from its own funded-ratio mix
    }

    // ---- withdraw or invest surplus
    const Tst=tot();
    let sold=[0,0,0,0];
    if(need>0){
      if(need>tot()&&S>0){buy(3,S*scssPen);S=0;}                 // break SCSS early (penalty) as last resort
      if(AS) for(let g=0;g<AS.length*3&&need>tot()+0.5;g++){ const pr=rescue(need-tot(),i,age); if(!pr) break; asale+=pr; }
      if(need>tot()+0.5){
        depl=i;
        if(rec) rows.push({i,age,isRet,fail:true,infl:i>0?inflAt(i):0,re:P.eq[b+i],ri:P.intl[b+i],rg:P.gold[b+i],rd:P.debt[b+i],
          contrib,acct,life,health,prem,routine,event,ltc,goal,recur,sx,asale,inc,ann,scssInt,need,sold,tax:0,V:[0,0,0,0],S:0,accts:0,cum,F,wr:Infinity});
        break;
      }
      const before=V.slice();
      if(rb&&isRet&&rbTax){          // take the money from whatever is above its target first: fewer trades, gains realised only when needed
        const wt=weights(p,eqTargetAt(i)), T0=tot(); let left=need;
        const ov=[0,1,2,3].map(j=>({j,x:V[j]-wt[j]*T0})).filter(o=>o.x>0).sort((a,b)=>b.x-a.x);
        for(const o of ov){ if(left<=0) break; const a=Math.min(left,o.x); sellJ(o.j,a,R); left-=a; }
        if(left>1e-6) sellProp(left,[0,1,2,3],R);
      } else if(isRet&&(bucket||wdDebt)) sellDebtFirst(need,R); else sellProp(need,[0,1,2,3],R);
      sold=before.map((x,j)=>x-V[j]);
    } else if(need<0){
      investW(-need,isRet&&bucket?[0,0,0,1]:weights(p,eqTargetAt(i)));
    }

    // ---- market returns
    let re=P.eq[b+i], ri=P.intl[b+i]; const rg=P.gold[b+i], rd=P.debt[b+i];
    if(inStress(i)){re=st.eq; ri=st.eq;}                 // forced crash scenario
    const dBefore=V[3];
    V[0]*=1+re; V[1]*=1+ri; V[2]*=1+rg; V[3]*=1+rd;
    if(p.debtAccr&&isRet&&rd>0&&dBefore>0){      // FD / bond interest is taxed every year; only the first 'accrCap' (today's money) of debt is held that way, the rest is deferred (taxed on sale)
      const capN=X(p,'accrCap',Infinity)*k, g=Math.min(dBefore,capN)*rd; R.slab+=g; B[3]+=g; }
    if(!isRet||i<retIdx){ epf*=1+p.epfRate/100; ppf*=1+p.ppfRate/100; } if(i<npsIdx){ nps*=1+(p.npsEq/100*re+(1-p.npsEq/100)*rd-npsFee); }

    // ---- rebalance / refill
    if(isRet&&bucket){
      const nxt=i+1<Y?(()=>{const j=i+1; return (inStress(j)&&st.infl!=null)?st.infl/100:P.infl[b+j];})():p.inflMean/100;
      const target=p.buffer*needRec*(1+nxt);
      if(re>=0&&V[3]<target){const a=sellProp(target-V[3],[0,1,2],R); buy(3,a);}
    } else rebalanceTo(weights(p,eqTargetAt(i+1)),R,false);

    // ---- Rebate-Band Glide: use this year's tax-free room to reset the cost of equity (sell and buy back at once)
    if(rb&&isRet&&rbHar&&V[0]>0){
      const per=(p.couple&&p.taxSplit)?2:1;
      const free=per*(X(p,'eqExempt',EQ_EXEMPT)*k+Math.max(0,X(p,'basicExempt',BASIC_EXEMPT)*k-(R.slab+R.lt)/per));
      const room=free-R.eq, gf=1-B[0]/V[0];
      if(room>0&&gf>1e-6){ const g=Math.min(room,gf*V[0]); R.eq+=g; B[0]+=g; }
    }
    // ---- pay this year's tax
    const T=taxCalc(p,R,i,k);
    if(T>0){
      if(T>tot()&&S>0){buy(3,S*scssPen);S=0;}
      if(AS) for(let g=0;g<AS.length*3&&T>tot();g++){ const pr=rescue(T-tot(),i,age); if(!pr) break; asale+=pr; }
      if(T>tot()){                        // cannot even pay the tax: money has run out this year
        for(let j=0;j<4;j++){V[j]=0;B[j]=0;}
        depl=i; taxReal+=T/cum;
        if(rec) rows.push({i,age,isRet,fail:true,infl:i>0?inflAt(i):0,re:P.eq[b+i],ri:P.intl[b+i],rg:P.gold[b+i],rd:P.debt[b+i],
          contrib,acct,life,health,prem,routine,event,ltc,goal,recur,sx,asale,inc,ann,scssInt,need,sold,tax:T,V:[0,0,0,0],S:0,accts:0,cum,F,wr:Infinity});
        break;
      } else sellDebtFirst(T,carry);
    }
    taxReal+=T/cum;

    const accts=epf+ppf+nps, total=tot()+S+accts, real=total/cum, assetsReal=AS?assetNow(i)/cum:0;
    if(i===H.planIdx) realAtPlan=real+assetsReal;
    if(isRet&&i<=H.planIdx){ retN++; if(F<0.6667) brN++; if(F<minF) minF=F; }
    if(out){out.wealth[b+i]=real; out.spend[b+i]=isRet?F:NaN; if(isRet){const tv=V[0]+V[1]+V[2]+V[3]; if(tv>0) out.eqs[b+i]=(V[0]+V[1])/tv;}}
    if(rec) rows.push({i,age,isRet,fail:false,infl:i>0?inflAt(i):0,re,ri,rg,rd,contrib,acct,life,health,prem,routine,event,ltc,goal,recur,sx,asale,inc,ann,scssInt,need,sold,
      ast:AS?assetNow(i):0,tax:T,V:V.slice(),S,accts,cum,F,wr:Tst>0?Math.max(0,need)/Tst:0});
  }
  if(out&&depl>=0) for(let i=depl;i<Y;i++){out.wealth[b+i]=0; out.spend[b+i]=0;}
  const planOk=depl===-1||depl>H.planIdx;
  const estate=planOk?realAtPlan:(AS?assetNow(H.planIdx)/Math.pow(1+p.inflMean/100,H.planIdx):0);   // what heirs get: everything, or just the unsold assets if the liquid money ran out
  return {depl,realAtPlan,taxReal,healthReal,need0,corpusAtRet,wrRet,rows,retIdx,estate,assetSale,retN,brN,minF};
}

function successOf(r,H,p){ return (r.depl===-1||r.depl>H.planIdx)&&r.realAtPlan>=(p.legacy||0)-1; }

function runAll(p,P,ov,collect,nLim){
  const H=horizon(p), n=Math.min(P.n,nLim||P.n);
  const out=collect?{wealth:new Float32Array(n*P.Y),spend:new Float32Array(n*P.Y),eqs:new Float32Array(n*P.Y).fill(-1)}:null;
  const depl=new Int32Array(n), realAtPlan=new Float64Array(n), taxReal=new Float64Array(n), corpusAtRet=new Float64Array(n), healthReal=new Float64Array(n);
  let ok=0, okLife=0, okMod=0; const minFs=new Float32Array(n), need0s=[], estate=new Float64Array(n), nAs=(p.assets||[]).length, assetSale=Array.from({length:nAs},()=>new Int16Array(n).fill(-1));
  for(let s=0;s<n;s++){
    const r=simulate(p,P,s,ov,out,false);
    estate[s]=r.estate; if(r.assetSale) r.assetSale.forEach((x,q)=>{assetSale[q][s]=x;});
    depl[s]=r.depl; healthReal[s]=r.healthReal; realAtPlan[s]=r.realAtPlan; taxReal[s]=r.taxReal; corpusAtRet[s]=r.corpusAtRet;
    if(isFinite(r.need0)) need0s.push(r.need0);
    const sOk=successOf(r,H,p); if(sOk) ok++;
    minFs[s]=r.depl===-1||r.depl>H.planIdx?r.minF:0; if(sOk&&!(r.retN>0&&r.brN/r.retN>1/3)) okMod++;
    const lastFunded=r.depl===-1?Infinity:p.age+r.depl-1;
    if(lastFunded>=Math.floor(P.death[s])) okLife++;
  }
  need0s.sort((a,b)=>a-b);
  return {n,success:ok/n,modSuccess:okMod/n,minF:minFs,lifeSuccess:okLife/n,depl,estate,assetSale,realAtPlan,taxReal,healthReal,corpusAtRet,out,need0:pct(need0s,0.5)};
}

/* Bisection on a monotone input to hit the target success rate. */
function solve(p,P,key,target,nLim){
  const succ=v=>runAll(p,P,{[key]:v},false,nLim).success;
  const dec=key==='expense';
  let lo=0, hi;
  if(dec){
    hi=Math.max(10000,p.monthlyExp); let g=0;
    if(succ(0)<target) return 0;
    while(succ(hi)>=target&&g++<12) hi*=2;
  } else {
    if(succ(0)>=target) return 0;
    hi=key==='sip'?Math.max(10000,p.sip):Math.max(1e6,p.savings,p.monthlyExp*12*10); let g=0;
    while(succ(hi)<target&&g++<10) hi*=2;
    if(succ(hi)<target) return Infinity;
  }
  const tol=Math.max(key==='expense'?250:key==='sip'?250:25000,hi*0.004);
  for(let it=0;it<30&&hi-lo>tol;it++){
    const mid=(lo+hi)/2, ok=succ(mid)>=target;
    if(dec){if(ok) lo=mid; else hi=mid;} else {if(ok) hi=mid; else lo=mid;}
  }
  return dec?lo:hi;
}
function solveRetAge(p,P,target,nLim){
  const H=horizon(p);
  const succ=a=>runAll(p,P,{retAge:a},false,nLim).success;
  let lo=p.age, hi=H.planEnd-1;
  if(succ(hi)<target) return null;
  if(succ(lo)>=target) return lo;
  while(hi-lo>1){const m=Math.floor((lo+hi)/2); if(succ(m)>=target) hi=m; else lo=m;}
  return hi;
}

function pct(sorted,q){ if(!sorted.length) return NaN; const x=(sorted.length-1)*q, a=Math.floor(x), c=Math.ceil(x); return sorted[a]+(sorted[c]-sorted[a])*(x-a); }

function eqStats(P,s,start,len){
  const b=s*P.Y; len=Math.max(1,Math.min(len,P.Y-start));
  let peak=1,mdd=0,prod=1; const ix=[1];
  for(let i=0;i<len;i++){prod*=(1+P.eq[b+start+i]); ix.push(prod); if(prod>peak)peak=prod; mdd=Math.min(mdd,prod/peak-1);}
  const cagr=(a,n)=>Math.pow(a,1/n)-1, n10=Math.min(10,len);
  let worst5=Infinity; for(let i=0;i+5<=len;i++) worst5=Math.min(worst5,cagr(ix[i+5]/ix[i],5));
  let inf10=0; for(let i=0;i<n10;i++) inf10+=P.infl[b+start+i]; inf10/=n10;
  return {c10:cagr(ix[n10],n10),call:cagr(ix[len],len),worst5:isFinite(worst5)?worst5:NaN,mdd,inf10};
}
function rrrLasts(corpus,expense,r,age,endAge){
  if(expense<=0) return Infinity;
  let C=corpus;
  for(let a=age;a<=endAge;a++){ if(C<expense-1e-6) return a-1; C=(C-expense)*(1+r); }
  return Infinity;
}
function gompMedian(x,M,B){ B=B||GOMP_B; return x+B*Math.log(1+Math.log(2)*Math.exp((M-x)/B)); }

if(typeof module!=='undefined') module.exports={spendFactor,modalAge,slabRaw,genPaths,simulate,runAll,solve,solveRetAge,slabTax,taxPerson,taxCalc,horizon,pct,eqStats,rrrLasts,successOf,weights,gompMedian,OUTLOOK_MODE};
