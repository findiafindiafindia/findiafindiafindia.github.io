/* Findia expense sheet — shared by the Expense builder page and the Detailed / Expert calculators.
   The sheet is a list of categories; each has yearly amounts by age (today's money). It is stored in this browser only. */
var FSheet=(function(){
  var KEY="findia_sheet_v1", BANDS=[60,65,70,75,80];
  var GROUPS={
    living:{label:"Living costs",short:"Living",color:"#2E865F",help:"Recurring costs that make up your monthly household expense"},
    health:{label:"Health insurance & medical",short:"Health",color:"#c0392b",help:"Replaces the premium and routine-medical boxes in the calculator"},
    edu:{label:"Education",short:"Education",color:"#007BFF",help:"Kept separate from living costs"},
    vac:{label:"Vacation & travel",short:"Vacation",color:"#d9a21b",help:"Kept separate from living costs"},
    lump:{label:"Big purchases / other",short:"Big items",color:"#8e44ad",help:"Car, appliances, renovation, weddings, anything lumpy"}
  };
  function load(){ try{ var s=JSON.parse(localStorage.getItem(KEY)); if(s&&Array.isArray(s.rows)) return s; }catch(e){} return null; }
  function save(s){ try{ if(s) localStorage.setItem(KEY,JSON.stringify(s)); else localStorage.removeItem(KEY); }catch(e){} }
  function cellsOf(row){ var c={}; (row.runs||[]).forEach(function(r){ for(var a=r[0];a<=r[1];a++) c[a]=(c[a]||0)+r[2]; }); return c; }
  function runsOf(c){
    var ages=Object.keys(c).map(Number).filter(function(a){return c[a]>0;}).sort(function(a,b){return a-b;}), runs=[];
    ages.forEach(function(a){ var l=runs[runs.length-1];
      if(l&&l[1]===a-1&&l[2]===c[a]) l[1]=a; else runs.push([a,a,c[a]]); });
    return runs;
  }
  /* what the engine reads */
  function expand(s){
    var rows=[], hasHealth=false;
    s.rows.forEach(function(r){
      var c=cellsOf(r); if(!Object.keys(c).some(function(a){return c[a]>0;})) return;
      if(r.g==="health") hasHealth=true;
      rows.push({grp:r.g,ex:+r.ex||0,amt:c});
    });
    return {rows:rows,hasHealth:hasHealth};
  }
  /* living cost per month, in today's money, in the first year of retirement */
  function baseMonthly(s,age,retAge){
    var a=Math.max(retAge,age), t=0;
    s.rows.forEach(function(r){ if(r.g!=="living") return; var c=cellsOf(r); if(c[a]) t+=c[a]*Math.pow(1+(+r.ex||0)/100,a-age); });
    return t/12;
  }
  function summary(s,age,retAge){
    var o={monthly:baseMonthly(s,age,retAge),edu:0,vac:0,lumpTotal:0,lumpCount:0,health:false,rows:s.rows.length};
    s.rows.forEach(function(r){ var c=cellsOf(r);
      Object.keys(c).forEach(function(a){ var v=c[a]; if(!(v>0)) return;
        if(r.g==="edu") o.edu+=v; else if(r.g==="vac") o.vac+=v; else if(r.g==="lump"){ o.lumpTotal+=v; o.lumpCount++; } else if(r.g==="health") o.health=true; }); });
    return o;
  }
  /* clean data that came from a share link or an imported file */
  function sanitize(s){
    if(!s||!Array.isArray(s.rows)) return null;
    var num=function(x,lo,hi,d){x=+x; return isFinite(x)?Math.min(hi,Math.max(lo,x)):d;};
    var rows=s.rows.slice(0,40).map(function(r,i){
      var runs=(Array.isArray(r.runs)?r.runs:[]).slice(0,400).map(function(q){return [Math.round(num(q[0],0,120,0)),Math.round(num(q[1],0,120,0)),Math.round(num(q[2],0,1e9,0))];})
        .filter(function(q){return q[1]>=q[0]&&q[2]>0;});
      return {id:"r"+i+Math.random().toString(36).slice(2,6),n:String(r.n||"Category").slice(0,40),g:GROUPS[r.g]?r.g:"living",ex:num(r.ex,-10,20,0),runs:runs,src:/^[gr][1-4]$/.test(r.src)?r.src:undefined};
    });
    return {v:1,on:!!s.on,rows:rows};
  }

  /* the goal and recurring-cost boxes of the calculator, expressed as sheet rows (so nothing is typed — or counted — twice) */
  function guessGroup(n){ n=String(n||"").toLowerCase(); if(/educat|school|college|tuition|fee|univers|mba|study/.test(n)) return "edu"; if(/vacat|travel|trip|holiday|tour/.test(n)) return "vac"; return "lump"; }
  function importRows(raw,f){
    raw=raw||{}; var rows=[], mean=f.inflMean==null?6:f.inflMean, age=f.age||0;
    var exOf=function(nominalPct){ return Math.max(-10,Math.min(20,Math.round(((1+nominalPct/100)/(1+mean/100)-1)*1000)/10)); };
    [1,2,3,4].forEach(function(j){
      var amt=parseFloat(raw["g"+j+"a"]), at=Math.round(parseFloat(raw["g"+j+"age"])); if(!(amt>0)||!isFinite(at)||at<age||at>120) return;
      var inf=parseFloat(raw["g"+j+"inf"]), c={}; c[at]=Math.round(amt);
      rows.push({id:newId(),n:String(raw["g"+j+"n"]||("Goal "+j)).slice(0,40),g:guessGroup(raw["g"+j+"n"]),ex:isFinite(inf)?exOf(inf):0,runs:runsOf(c),src:"g"+j}); });
    [1,2].forEach(function(j){
      var amt=parseFloat(raw["r"+j+"a"]), from=Math.round(parseFloat(raw["r"+j+"from"])), to=Math.round(parseFloat(raw["r"+j+"to"]));
      if(!(amt>0)||!isFinite(from)||!isFinite(to)) return; from=Math.max(from,age); if(to<from) return;
      var c={}; for(var a=from;a<=to;a++) c[a]=Math.round(amt);
      rows.push({id:newId(),n:String(raw["r"+j+"n"]||("Recurring cost "+j)).slice(0,40),g:guessGroup(raw["r"+j+"n"]),ex:raw["r"+j+"inf"]==="fixed"?exOf(0):0,runs:runsOf(c),src:"r"+j}); });
    return rows;
  }
  /* goals/recurring typed in the calculator that the sheet does not contain yet */
  function missingFromSheet(raw,s){
    var have={}; (s.rows||[]).forEach(function(r){ if(r.src) have[r.src]=1; }); raw=raw||{}; var m=[];
    [1,2,3,4].forEach(function(j){ if(parseFloat(raw["g"+j+"a"])>0&&!have["g"+j]) m.push("g"+j); });
    [1,2].forEach(function(j){ if(parseFloat(raw["r"+j+"a"])>0&&!have["r"+j]) m.push("r"+j); });
    return m;
  }
  var _id=0; function newId(){ return "r"+Date.now().toString(36)+(_id++); }
  function fill(c,from,to,amt){ for(var a=from;a<=to;a++){ if(amt>0) c[a]=amt; else delete c[a]; } }
  /* an amount that comes back every N years, zero in between */
  function repeat(c,amt,first,every,last){ fill(c,first,last,0); for(var a=first;a<=last;a+=Math.max(1,every)) c[a]=amt; }
  function rnd(x,step){ return Math.round(x/step)*step; }
  function endAge(f){ return Math.min(110,Math.max(100,f.lifeAge||85,f.couple?f.age+(f.spLife-f.spAge):0)); }
  /* first sheet, pre-filled from what the person already typed in the calculator */
  function makeDefault(f){
    f=f||{}; var age=f.age||40, end=endAge({age:age,lifeAge:f.lifeAge,couple:f.couple,spLife:f.spLife,spAge:f.spAge});
    var annual=(f.monthlyExp>0?f.monthlyExp:75000)*12, rows=[], used=0;
    var shares=[["Groceries & food",30],["Utilities, phone & internet",10],["Transport & fuel",10],["Household help & upkeep",12],["Lifestyle, dining out & clothes",18],["Motor & home insurance",5],["Gifts, festivals & miscellaneous",15]];
    shares.forEach(function(sh,i){
      var amt=i===shares.length-1?Math.max(0,annual-used):rnd(annual*sh[1]/100,500); used+=amt;
      var c={}; fill(c,age,end,amt);
      rows.push({id:newId(),n:sh[0],g:"living",ex:0,runs:runsOf(c)});
    });
    var prem=f.premium||0, med=f.health||0;
    if(prem>0||med>0){
      var c={}, jump=(f.premJump==null?15:f.premJump)/100, b0=BANDS.filter(function(b){return age>=b;}).length;
      for(var a=age;a<=end;a++){ var bands=BANDS.filter(function(b){return a>=b;}).length-b0; c[a]=rnd(prem*Math.pow(1+jump,bands)+med,100); }
      rows.push({id:newId(),n:"Health insurance & routine medical",g:"health",ex:(f.healthInfl==null?9:f.healthInfl)-(f.inflMean==null?6:f.inflMean),runs:runsOf(c)});
    }
    if(f.raw) importRows(f.raw,{age:age,inflMean:f.inflMean}).forEach(function(r){ rows.push(r); });
    return {v:1,on:false,rows:rows};
  }
  return {KEY:KEY,GROUPS:GROUPS,load:load,save:save,cellsOf:cellsOf,runsOf:runsOf,expand:expand,baseMonthly:baseMonthly,summary:summary,
          newId:newId,sanitize:sanitize,importRows:importRows,missingFromSheet:missingFromSheet,fill:fill,repeat:repeat,makeDefault:makeDefault,endAge:endAge,rnd:rnd};
})();
