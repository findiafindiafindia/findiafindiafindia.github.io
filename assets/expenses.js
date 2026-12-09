/* Expense builder: a year-by-year sheet (categories as columns, ages as rows) that feeds the Detailed / Expert calculators. */
(function(){
  var $=function(id){return document.getElementById(id);}, G=FSheet.GROUPS;
  var F={age:40,retAge:55,lifeAge:85,monthlyExp:75000,premium:30000,health:15000,healthInfl:9,inflMean:6,premJump:15,couple:false,spAge:40,spLife:85};
  try{ var raw=JSON.parse(localStorage.getItem("findia_v6")); if(raw){
    Object.keys(F).forEach(function(k){ var x=parseFloat(raw[k]); if(isFinite(x)) F[k]=x; }); F.couple=!!raw.couple; F.raw=raw; } }catch(e){}
  var back=(new URLSearchParams(location.search).get("back")||"");
  if(!/^calculator-(detailed|expert)\.html$/.test(back)) back="calculator-detailed.html";
  var A0=Math.round(F.age), A1=FSheet.endAge(F), RET=Math.max(Math.round(F.retAge),A0), YR=new Date().getFullYear();
  var esc=function(s){return String(s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];});};
  function short(x){ var a=Math.abs(x); if(a>=1e7) return "₹"+(a/1e7).toFixed(2)+" Cr"; if(a>=1e5) return "₹"+(a/1e5).toFixed(2)+" L"; return "₹"+Math.round(a).toLocaleString("en-IN"); }
  function parseNum(s){
    s=String(s==null?"":s).replace(/[₹,\s]/g,"").toLowerCase(); if(s==="") return 0;
    var m=s.match(/^(\d*\.?\d+)(k|l|lac|lakh|lakhs|cr|crore)?$/); if(!m) return NaN;
    var v=parseFloat(m[1]), u=m[2]; if(u==="k") v*=1e3; else if(u&&u[0]==="l") v*=1e5; else if(u==="cr"||u==="crore") v*=1e7; return Math.round(v);
  }
  var fmt=function(v){return v>0?Math.round(v).toLocaleString("en-IN"):"";};

  /* ---- state ---- */
  var S, hist=[], sel=null;
  function fromStore(st){ return {on:!!st.on,rows:st.rows.map(function(r){return {id:r.id,n:r.n,g:r.g,ex:+r.ex||0,src:r.src,c:FSheet.cellsOf(r)};})}; }
  function serialize(){ return {v:1,on:S.on,rows:S.rows.map(function(r){return {id:r.id,n:r.n,g:r.g,ex:r.ex,src:r.src,runs:FSheet.runsOf(r.c)};})}; }
  function persist(){ FSheet.save(serialize()); }
  function snap(){ hist.push(JSON.stringify(serialize())); if(hist.length>40) hist.shift(); $("xpUndo").disabled=false; }
  S=fromStore(FSheet.load()||FSheet.makeDefault(F));
  if(S.rows.length) sel=S.rows[0].id;
  var byId=function(id){return S.rows.filter(function(r){return r.id===id;})[0];};
  var real=function(r,a){return (r.c[a]||0)*Math.pow(1+r.ex/100,a-A0);};
  function rowTotals(a){
    var liv=0, oth=0;
    S.rows.forEach(function(r){ var v=real(r,a); if(!v) return; if(r.g==="living"){ if(a>=RET) liv+=v; } else oth+=v; });
    return {liv:liv,oth:oth};
  }

  /* ---- context + categories ---- */
  function renderCtx(){
    var sm=FSheet.summary(serialize(),A0,RET), c=$("xpCtx");
    c.innerHTML='<div><b>Your plan:</b> age '+A0+', retire at '+RET+', plan till '+Math.round(F.lifeAge)+' <span class="sm">(taken from your calculator — change them there)</span></div>'+
      '<div class="xpmain"><span class="big">'+short(sm.monthly)+'<small>/month</small></span> <span class="sm">living cost in your first retirement year, today\'s money (this is what the calculator\'s monthly-expense box will show)</span></div>'+
      '<div class="xpstate '+(S.on?"on":"off")+'">'+(S.on?"✅ The calculator is using this sheet.":"This sheet is saved but the calculator is <b>not using it yet</b> — press “Use in calculator”.")+'</div>';
  }
  function exHint(r){ var g=F.inflMean+r.ex; return "≈ "+(Math.round(g*10)/10)+"% a year (general "+F.inflMean+"% + "+r.ex+"%)"; }
  function renderCats(){
    var h='<table class="xpcats"><thead><tr><th>Category</th><th>Type</th><th title="Inflation on top of the general inflation the simulation uses">Extra inflation %</th><th></th></tr></thead><tbody>';
    S.rows.forEach(function(r){
      h+='<tr><td><input class="cn" data-id="'+r.id+'" value="'+esc(r.n)+'" maxlength="40" aria-label="Category name"></td>'+
        '<td><select class="cg" data-id="'+r.id+'" aria-label="Type">'+Object.keys(G).map(function(k){return '<option value="'+k+'"'+(k===r.g?" selected":"")+'>'+G[k].label+'</option>';}).join("")+'</select></td>'+
        '<td><input class="ce" type="number" step="0.5" min="-10" max="20" data-id="'+r.id+'" value="'+r.ex+'" aria-label="Extra inflation"> <span class="sm" id="exh-'+r.id+'">'+exHint(r)+'</span></td>'+
        '<td><button type="button" class="btn small cd" data-id="'+r.id+'" title="Delete this category">✕</button></td></tr>';
    });
    $("xpCatBody").innerHTML=h+'</tbody></table>';
    var opts=S.rows.map(function(r){return '<option value="'+r.id+'">'+esc(r.n)+'</option>';}).join("");
    ["tsCat","trCat","tzCat"].forEach(function(id){ var el=$(id), v=el.value; el.innerHTML=(id==="tzCat"?'<option value="*">All categories</option>':"")+opts; if(v&&Array.prototype.some.call(el.options,function(o){return o.value===v;})) el.value=v; else if(sel&&id!=="tzCat") el.value=sel; });
  }

  /* ---- grid ---- */
  function renderGrid(){
    var mx={}; S.rows.forEach(function(r){ var m=0; for(var a=A0;a<=A1;a++) m=Math.max(m,r.c[a]||0); mx[r.id]=m; });
    var h='<table class="xpgrid"><thead><tr><th class="corner">Age<br><small>Year</small></th>';
    S.rows.forEach(function(r){ h+='<th class="gh g-'+r.g+(r.id===sel?" sel":"")+'" data-id="'+r.id+'" title="Click to select this category for the tools above"><span class="dot" style="background:'+G[r.g].color+'"></span>'+esc(r.n)+'<small>'+G[r.g].short+'</small></th>'; });
    h+='<th class="tt">Living<br><small>per month</small></th><th class="tt">Everything else<br><small>per year</small></th><th class="tt">Total<br><small>per year</small></th></tr></thead><tbody>';
    for(var a=A0;a<=A1;a++){
      var T=rowTotals(a);
      h+='<tr class="'+(a<RET?"pre":"")+(a===RET?" ret":"")+'"><th class="ah" scope="row"><b>'+a+'</b><small>'+(YR+a-A0)+(a===RET?" · retire":"")+'</small></th>';
      S.rows.forEach(function(r){
        var v=r.c[a]||0, al=mx[r.id]>0&&v>0?(0.1+0.5*v/mx[r.id]):0, col=G[r.g].color;
        h+='<td class="g-'+r.g+'"><input inputmode="numeric" data-id="'+r.id+'" data-a="'+a+'" value="'+fmt(v)+'" style="background:'+(al?col+Math.round(al*255).toString(16).padStart(2,"0"):"transparent")+'" aria-label="'+esc(r.n)+' at age '+a+'"></td>';
      });
      h+='<td class="tt" id="tl'+a+'">'+(a>=RET&&T.liv?fmt(T.liv/12):"–")+'</td><td class="tt" id="to'+a+'">'+(T.oth?fmt(T.oth):"–")+'</td><td class="tt" id="ta'+a+'"><b>'+fmt((a>=RET?T.liv:0)+T.oth)+'</b></td></tr>';
    }
    $("xpGrid").innerHTML=h+'</tbody></table>';
  }
  function paintCell(inp){
    var r=byId(inp.dataset.id), a=+inp.dataset.a, v=r.c[a]||0, m=0; for(var x=A0;x<=A1;x++) m=Math.max(m,r.c[x]||0);
    var al=m>0&&v>0?(0.1+0.5*v/m):0; inp.style.background=al?G[r.g].color+Math.round(al*255).toString(16).padStart(2,"0"):"transparent";
  }
  function updateTotals(){
    for(var a=A0;a<=A1;a++){ var T=rowTotals(a), q=function(id){return $(id);};
      q("tl"+a).textContent=a>=RET&&T.liv?fmt(T.liv/12):"–"; q("to"+a).innerHTML=T.oth?fmt(T.oth):"–"; q("ta"+a).innerHTML="<b>"+fmt((a>=RET?T.liv:0)+T.oth)+"</b>"; }
  }

  /* ---- chart ---- */
  var chart=null;
  function renderChart(){
    if(typeof Chart==="undefined") return;
    var labels=[], ds=Object.keys(G).map(function(k){return {label:G[k].label,backgroundColor:G[k].color,data:[],stack:"s"};});
    for(var a=A0;a<=A1;a++){ labels.push(a);
      Object.keys(G).forEach(function(k,i){ var t=0; S.rows.forEach(function(r){ if(r.g===k&&!(k==="living"&&a<RET)) t+=real(r,a); }); ds[i].data.push(Math.round(t)); }); }
    var css=getComputedStyle(document.body), tx=css.color, ln=css.getPropertyValue("--line").trim()||"#ccc";
    if(chart) chart.destroy();
    chart=new Chart($("xpChart"),{type:"bar",data:{labels:labels,datasets:ds},options:{responsive:true,maintainAspectRatio:false,animation:false,
      plugins:{legend:{labels:{color:tx}},tooltip:{callbacks:{label:function(c){return c.dataset.label+": "+short(c.parsed.y);}}}},
      scales:{x:{stacked:true,ticks:{color:tx,maxTicksLimit:14},grid:{display:false},title:{display:true,text:"Your age",color:tx}},
              y:{stacked:true,ticks:{color:tx,callback:function(v){return short(v);}},grid:{color:ln},title:{display:true,text:"₹ per year, today's money (after each category's extra inflation)",color:tx}}}}});
  }
  function refreshAll(){ renderCtx(); updateTotals(); renderChart(); }
  function fullRender(){ renderCats(); renderGrid(); refreshAll(); }

  /* ---- edits ---- */
  function mutate(fn,full){ snap(); fn(); persist(); if(full) fullRender(); else refreshAll(); }
  $("xpGrid").addEventListener("focusin",function(e){ if(e.target.tagName==="INPUT") e.target.select(); });
  $("xpGrid").addEventListener("change",function(e){
    var t=e.target; if(t.tagName!=="INPUT") return; var r=byId(t.dataset.id), a=+t.dataset.a, v=parseNum(t.value);
    if(!isFinite(v)||v<0){ t.value=fmt(r.c[a]||0); toast("Please type a number, like 8000 or 1.5L."); return; }
    mutate(function(){ if(v>0) r.c[a]=v; else delete r.c[a]; });
    t.value=fmt(v); paintCell(t);
  });
  $("xpGrid").addEventListener("keydown",function(e){
    if(e.key!=="Enter"||e.target.tagName!=="INPUT") return; e.preventDefault(); e.target.blur();
    var n=document.querySelector('#xpGrid input[data-id="'+e.target.dataset.id+'"][data-a="'+(+e.target.dataset.a+1)+'"]'); if(n) n.focus();
  });
  $("xpGrid").addEventListener("click",function(e){ var th=e.target.closest&&e.target.closest("th.gh"); if(!th) return; sel=th.dataset.id; ["tsCat","trCat"].forEach(function(id){ $(id).value=sel; });
    Array.prototype.forEach.call(document.querySelectorAll("#xpGrid th.gh"),function(x){x.classList.toggle("sel",x.dataset.id===sel);}); toast("Selected: "+byId(sel).n+" — use the tools above to fill it."); });
  $("xpCatBody").addEventListener("change",function(e){
    var t=e.target, r=byId(t.dataset.id); if(!r) return;
    if(t.classList.contains("cn")) mutate(function(){ r.n=t.value.trim()||"Category"; },true);
    else if(t.classList.contains("cg")) mutate(function(){ r.g=t.value; },true);
    else if(t.classList.contains("ce")){ var x=parseFloat(t.value); if(!isFinite(x)) x=0; x=Math.max(-10,Math.min(20,x)); mutate(function(){ r.ex=x; }); t.value=x; $("exh-"+r.id).textContent=exHint(r); }
  });
  $("xpCatBody").addEventListener("click",function(e){
    var b=e.target.closest&&e.target.closest("button.cd"); if(!b) return; var r=byId(b.dataset.id);
    if(!confirm("Delete the category “"+r.n+"” and all its years?")) return;
    mutate(function(){ S.rows=S.rows.filter(function(x){return x!==r;}); if(sel===r.id) sel=S.rows[0]?S.rows[0].id:null; },true);
  });

  /* add category from a template */
  var mid=Math.min(A1,A0+12);
  var TPL=[
    ["rent","Rent","living",0,function(c){FSheet.fill(c,A0,A1,240000);}],
    ["maint","Home maintenance & society charges","living",0,function(c){FSheet.fill(c,A0,A1,60000);}],
    ["help","Domestic help","living",0,function(c){FSheet.fill(c,A0,A1,60000);}],
    ["pets","Pets (ends after a few years)","living",0,function(c){FSheet.fill(c,A0,mid,36000);}],
    ["dep","Parents / dependents","living",0,function(c){FSheet.fill(c,A0,Math.min(A1,A0+15),120000);}],
    ["health","Health insurance & medical","health",3,function(c){FSheet.fill(c,A0,A1,45000);}],
    ["edu","Children's education","edu",3,function(c){FSheet.fill(c,A0+5,Math.min(A1,A0+8),300000);}],
    ["vac","Vacations","vac",1,function(c){FSheet.fill(c,A0,Math.min(A1,85),150000);}],
    ["app","Home appliances (replace every 10 years)","lump",0,function(c){FSheet.repeat(c,80000,A0,10,A1);}],
    ["car","New car (every 12 years)","lump",1,function(c){FSheet.repeat(c,900000,Math.min(A1,A0+3),12,A1);}],
    ["reno","Home renovation (every 15 years)","lump",1,function(c){FSheet.repeat(c,600000,Math.min(A1,A0+5),15,A1);}],
    ["custom","My own category","living",0,function(c){}]
  ];
  $("xpTpl").innerHTML=TPL.map(function(t){return '<option value="'+t[0]+'">'+t[1]+'</option>';}).join("");
  $("xpAdd").addEventListener("click",function(){
    var t=TPL.filter(function(x){return x[0]===$("xpTpl").value;})[0];
    if(S.rows.length>=30){ toast("That's plenty — delete a category first."); return; }
    var r={id:FSheet.newId(),n:t[1].replace(/ \(.*\)$/,""),g:t[2],ex:t[3],c:{}}; t[4](r.c);
    mutate(function(){ S.rows.push(r); sel=r.id; },true);
    toast("Added “"+r.n+"”. Change the amounts in the sheet below or with the tools.");
  });

  /* bring the calculator's goal / recurring-cost boxes into the sheet (replaces earlier imports; never duplicates) */
  function importGoals(quiet){
    var rows=FSheet.importRows(F.raw,{age:A0,inflMean:F.inflMean});
    if(!rows.length){ if(!quiet) toast("No goals or recurring costs are typed in the calculator's box 4."); return; }
    mutate(function(){ S.rows=S.rows.filter(function(r){return !r.src;}); rows.forEach(function(r){ r.c=FSheet.cellsOf(r); S.rows.push(r); }); },true);
    toast("Brought in "+rows.length+" goal"+(rows.length>1?"s":"")+" / recurring cost"+(rows.length>1?"s":"")+" from the calculator. Those boxes switch off while the sheet is in use, so nothing is counted twice.");
  }
  $("xpImport").addEventListener("click",function(){ importGoals(false); });
  if(/[?&]import=1/.test(location.search)) importGoals(true);

  /* tools */
  var tab="set";
  Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"),function(b){ b.addEventListener("click",function(){ tab=b.dataset.tab;
    Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"),function(x){x.setAttribute("aria-pressed",x===b);});
    Array.prototype.forEach.call(document.querySelectorAll("[data-pane]"),function(p){p.hidden=p.dataset.pane!==tab;}); }); });
  function ageVal(id,def){ var v=parseInt($(id).value,10); return isFinite(v)?v:def; }
  function amtVal(id){ var v=parseNum($(id).value); return v; }
  function clampRange(a,b){ a=Math.max(A0,a); b=Math.min(A1,b); return a<=b?[a,b]:null; }
  $("tsGo").addEventListener("click",function(){
    var r=byId($("tsCat").value), rg=clampRange(ageVal("tsFrom",A0),ageVal("tsTo",A1)), v=amtVal("tsAmt");
    if(!r||!rg||!isFinite(v)||v<0){ toast("Choose a category, an age range and an amount."); return; }
    var yr=$("tsUnit").value==="m"?v*12:v;
    mutate(function(){ FSheet.fill(r.c,rg[0],rg[1],yr); },true); toast(r.n+": ₹"+fmt(yr)+" a year for ages "+rg[0]+"–"+rg[1]+".");
  });
  $("trGo").addEventListener("click",function(){
    var r=byId($("trCat").value), first=ageVal("trFirst",A0), every=ageVal("trEvery",10), last=ageVal("trLast",A1), v=amtVal("trAmt");
    if(!r||!isFinite(v)||v<=0||every<1||first<A0||first>A1){ toast("Enter an amount, a first age inside your plan and a gap of 1 year or more."); return; }
    last=Math.min(A1,Math.max(first,last));
    mutate(function(){ FSheet.repeat(r.c,v,first,every,last); },true);
    var ages=[]; for(var a=first;a<=last;a+=every) ages.push(a); toast(r.n+": ₹"+fmt(v)+" at ages "+ages.join(", ")+", zero in between.");
  });
  $("tcGo").addEventListener("click",function(){
    var src=ageVal("tcFrom",RET), rg=clampRange(ageVal("tcA",src+1),ageVal("tcB",src+10));
    if(src<A0||src>A1||!rg){ toast("Pick a source age and a range of ages to copy it to."); return; }
    mutate(function(){ S.rows.forEach(function(r){ var v=r.c[src]; for(var a=rg[0];a<=rg[1];a++){ if(a===src) continue; if(v>0) r.c[a]=v; else delete r.c[a]; } }); },true);
    toast("Copied age "+src+" to ages "+rg[0]+"–"+rg[1]+" for every category.");
  });
  $("tzGo").addEventListener("click",function(){
    var id=$("tzCat").value, rg=clampRange(ageVal("tzFrom",A0),ageVal("tzTo",A1)); if(!rg){ toast("Pick an age range."); return; }
    mutate(function(){ S.rows.forEach(function(r){ if(id==="*"||r.id===id) FSheet.fill(r.c,rg[0],rg[1],0); }); },true);
    toast("Cleared ages "+rg[0]+"–"+rg[1]+".");
  });
  $("tsFrom").value=Math.max(A0,RET); $("tsTo").value=A1; $("trFirst").value=Math.min(A1,A0+3); $("trLast").value=A1; $("tcFrom").value=RET; $("tcA").value=Math.min(A1,RET+1); $("tcB").value=Math.min(A1,RET+10); $("tzFrom").value=A0; $("tzTo").value=A0;

  /* bottom bar */
  $("xpUndo").addEventListener("click",function(){ if(!hist.length) return; var st=JSON.parse(hist.pop()); S=fromStore(st); persist(); if(!hist.length) $("xpUndo").disabled=true; if(!byId(sel)) sel=S.rows[0]?S.rows[0].id:null; fullRender(); toast("Undone."); });
  function use(on){ S.on=on; persist(); renderCtx(); }
  Array.prototype.forEach.call(document.querySelectorAll(".xpUse"),function(b){ b.addEventListener("click",function(){ use(true); location.href=back; }); });
  Array.prototype.forEach.call(document.querySelectorAll(".xpOff"),function(b){ b.addEventListener("click",function(){ use(false); toast("The calculator will use your single monthly number again. The sheet stays saved."); }); });
  $("xpReset").addEventListener("click",function(){ if(!confirm("Rebuild the sheet from the numbers in your calculator? Your current sheet will be replaced (you can Undo).")) return;
    snap(); var on=S.on; S=fromStore(FSheet.makeDefault(F)); S.on=on; sel=S.rows[0].id; persist(); fullRender(); });
  $("xpCsv").addEventListener("click",function(){
    var q=function(x){x=String(x); return /[",\n]/.test(x)?'"'+x.replace(/"/g,'""')+'"':x;};
    var out=[["Age","Year"].concat(S.rows.map(function(r){return r.n+" ["+G[r.g].short+", +"+r.ex+"% infl]";}))];
    for(var a=A0;a<=A1;a++) out.push([a,YR+a-A0].concat(S.rows.map(function(r){return r.c[a]||0;})));
    var blob=new Blob(["﻿"+out.map(function(r){return r.map(q).join(",");}).join("\n")],{type:"text/csv"}), u=URL.createObjectURL(blob), a=document.createElement("a");
    a.href=u; a.download="findia-expense-sheet.csv"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){URL.revokeObjectURL(u);},1000);
  });
  var tt=null; function toast(m){ var el=$("xpToast"); el.textContent=m; el.classList.add("show"); clearTimeout(tt); tt=setTimeout(function(){el.classList.remove("show");},4500); }
  addEventListener("themechange",renderChart);
  $("xpUndo").disabled=true;
  persist();           // first visit: keep the pre-filled sheet (still switched off until the user presses "Use")
  fullRender();
})();
