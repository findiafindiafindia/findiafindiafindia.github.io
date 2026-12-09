/* My plan: keep a baseline, add check-ins over time, save/load a plan file. Everything stays in this browser. */
(function(){
  var KEY="findia_myplan_v1", FORM="findia_v6", SHEET="findia_sheet_v1", HEIR="findia_heir";
  var $=function(id){return document.getElementById(id);};
  var esc=function(s){return String(s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];});};
  function short(x){ var a=Math.abs(x); if(a>=1e7) return "₹"+(a/1e7).toFixed(2)+" Cr"; if(a>=1e5) return "₹"+(a/1e5).toFixed(2)+" L"; return "₹"+Math.round(a).toLocaleString("en-IN"); }
  function parseNum(s){ s=String(s==null?"":s).replace(/[₹,\s]/g,"").toLowerCase(); if(s==="") return 0; var m=s.match(/^(\d*\.?\d+)(k|l|lac|lakh|lakhs|cr|crore|crores)?$/); if(!m) return NaN;
    var v=parseFloat(m[1]), u=m[2]; if(u==="k") v*=1e3; else if(u&&u[0]==="l") v*=1e5; else if(u&&u.slice(0,2)==="cr") v*=1e7; return Math.round(v); }
  var iso=function(d){ return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); };
  var nice=function(s){ var d=new Date(s+"T00:00:00"); return d.toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"}); };
  var yearsBetween=function(a,b){ return (new Date(b+"T00:00:00")-new Date(a+"T00:00:00"))/(365.25*86400000); };
  function lsGet(k){ try{return localStorage.getItem(k);}catch(e){return null;} }
  function lsSet(k,v){ try{ if(v==null) localStorage.removeItem(k); else localStorage.setItem(k,v); }catch(e){} }

  function load(){ try{ var d=JSON.parse(lsGet(KEY)); if(d&&d.v===1){ d.checkins=Array.isArray(d.checkins)?d.checkins:[]; return d; } }catch(e){} return {v:1,baseline:null,checkins:[]}; }
  function save(d){ lsSet(KEY,JSON.stringify(d)); }
  var D=load();

  /* ---------- planned value at a date (linear between yearly points) ---------- */
  function planned(arr,t){ if(!arr||!arr.length) return null; if(t<=0) return arr[0]; var i=Math.floor(t); if(i>=arr.length-1) return arr[arr.length-1]; return arr[i]+(arr[i+1]-arr[i])*(t-i); }

  /* ---------- baseline card ---------- */
  function renderBase(){
    var b=D.baseline, el=$("mpBase");
    if(!b){ el.innerHTML='<p><b>No baseline yet.</b> Run the <a href="calculator-detailed.html">Detailed calculator</a> (or Simple / Expert), then press <b>“📌 Save as my plan”</b> under your results. That stores your plan here as the line to measure yourself against.</p>'; $("mpTrack").style.display="none"; return; }
    $("mpTrack").style.display="block";
    el.innerHTML='<p><b>Your baseline</b> — saved '+nice(b.date)+'</p><ul class="mpl"><li>Age <b>'+b.age+'</b>, retire at <b>'+b.retAge+'</b>, plan until <b>'+b.lifeAge+'</b></li><li>Spending <b>'+short(b.monthlyExp)+'</b> a month (today\'s money) · saving <b>'+short(b.sip)+'</b> a month</li><li>Set aside then: <b>'+short(b.start)+'</b> · chance of success then: <b>'+Math.round(b.success*100)+'%</b></li></ul>'+
      '<p class="sm">Want to change the plan itself? Edit it in the calculator and press “Save as my plan” again — your check-ins are kept.</p>';
  }

  /* ---------- check-ins ---------- */
  function totalOf(c){ return (c.inv||0)+(c.epf||0)+(c.ppf||0)+(c.nps||0); }
  function plannedAt(c){ var b=D.baseline; if(!b) return null; return planned(b.p50,yearsBetween(b.date,c.d)); }
  function renderTable(){
    var rows=D.checkins.slice().sort(function(a,b){return a.d<b.d?-1:1;}), b=D.baseline;
    if(!rows.length){ $("mpTable").innerHTML='<p class="sm">No check-ins yet. Add your first one above.</p>'; return; }
    $("mpTable").innerHTML='<table class="mpt"><thead><tr><th>Date</th><th>You have</th><th>Typical plan</th><th>Difference</th><th>Note</th><th></th></tr></thead><tbody>'+rows.map(function(c){
      var t=totalOf(c), p=plannedAt(c), diff=p?((t/p-1)*100):null;
      return '<tr><td>'+nice(c.d)+'</td><td><b>'+short(t)+'</b></td><td>'+(p?short(p):"–")+'</td><td class="'+(diff==null?"":diff>=0?"up":"dn")+'">'+(diff==null?"–":(diff>=0?"+":"")+diff.toFixed(1)+"%")+'</td><td>'+esc(c.note||"")+(c.sip?(c.note?" · ":"")+"saving "+short(c.sip)+"/mo":"")+'</td><td><button type="button" class="btn small ghost mpdel" data-id="'+c.id+'" aria-label="Delete this check-in">✕</button></td></tr>'; }).join("")+'</tbody></table>';
  }
  function renderStatus(){
    var b=D.baseline, el=$("mpStatus"); if(!b){ el.innerHTML=""; return; }
    var rows=D.checkins.slice().sort(function(a,b){return a.d<b.d?-1:1;}), last=rows[rows.length-1];
    if(!last){ el.innerHTML='<div class="mpmsg">Add a check-in to see how you are doing against your plan.</div>'; return; }
    var t=totalOf(last), yrs=yearsBetween(b.date,last.d), p50=planned(b.p50,yrs), p10=planned(b.p10,yrs), p90=planned(b.p90,yrs), cls, msg;
    if(t>=p90){ cls="good"; msg="🎉 <b>Well ahead.</b> You are above the top 10% of the plan's simulated paths."; }
    else if(t>=p50){ cls="good"; msg="✅ <b>Ahead of the typical path</b> by "+short(t-p50)+" ("+((t/p50-1)*100).toFixed(1)+"%)."; }
    else if(t>=p10){ cls="ok"; msg="🟡 <b>A little behind the typical path</b> ("+short(p50-t)+" below) but inside the normal range — markets move around a lot."; }
    else { cls="bad"; msg="⚠️ <b>Below the normal range.</b> You are "+short(p10-t)+" under the plan's lower band. Consider saving more, or update your plan below and see what it means."; }
    var ri=b.retAge-b.age, fin=b.p50[Math.min(b.p50.length-1,ri)], prog=fin>0?Math.min(100,t/fin*100):null;
    el.innerHTML='<div class="mpmsg '+cls+'">'+msg+(prog!=null?'<br><span class="sm">That is about <b>'+prog.toFixed(0)+'%</b> of the typical amount your plan expects you to have on the day you retire ('+short(fin)+').</span>':"")+'</div>';
  }
  var chart=null;
  function renderChart(){
    var b=D.baseline; if(!b||typeof Chart==="undefined") return;
    var x0=new Date(b.date+"T00:00:00"), yr=function(t){ return x0.getFullYear()+(x0.getMonth()+x0.getDate()/31)/12+t; };
    var lim=Math.min(b.p50.length-1,Math.max(1,b.retAge-b.age+3)), pts=function(a){ var o=[]; for(var i=0;i<=lim;i++) o.push({x:yr(i),y:a[i]}); return o; };
    var act=D.checkins.map(function(c){ var t=yearsBetween(b.date,c.d); return {x:yr(t),y:totalOf(c)}; }).sort(function(a,b){return a.x-b.x;});
    var css=getComputedStyle(document.body), tx=css.color, ln=css.getPropertyValue("--line").trim()||"#ccc", brand=css.getPropertyValue("--brand").trim()||"#2E865F";
    if(chart) chart.destroy();
    chart=new Chart($("mpChart"),{type:"line",data:{datasets:[
      {label:"Upper range (top 10%)",data:pts(b.p90),borderColor:"transparent",backgroundColor:"transparent",pointRadius:0,fill:false,order:4},
      {label:"Normal range",data:pts(b.p10),borderColor:"transparent",backgroundColor:brand+"33",pointRadius:0,fill:"-1",order:3},
      {label:"Typical plan",data:pts(b.p50),borderColor:brand,borderWidth:2,pointRadius:0,fill:false,order:2},
      {label:"You (check-ins)",data:act,type:"line",showLine:act.length>1,borderColor:"#e67e22",backgroundColor:"#e67e22",borderWidth:2,pointRadius:6,fill:false,order:1}]},
      options:{responsive:true,maintainAspectRatio:false,animation:false,parsing:false,
        plugins:{legend:{labels:{color:tx,filter:function(i){return i.text!=="Upper range (top 10%)";}}},tooltip:{callbacks:{label:function(c){return c.dataset.label+": "+short(c.parsed.y);}}}},
        scales:{x:{type:"linear",ticks:{color:tx,callback:function(v){return Math.round(v)===v?v:"";},maxTicksLimit:10},grid:{display:false}},
                y:{ticks:{color:tx,callback:function(v){return short(v);}},grid:{color:ln},title:{display:true,text:"Everything set aside for retirement (₹)",color:tx}}}}});
  }
  function renderAll(){ renderBase(); renderStatus(); renderTable(); renderChart(); renderUpdate(); renderFileInfo(); }

  $("mpAdd").addEventListener("click",function(){
    var c={id:"c"+Date.now().toString(36),d:$("mpDate").value||iso(new Date()),inv:parseNum($("mpInv").value),epf:parseNum($("mpEpf").value),ppf:parseNum($("mpPpf").value),nps:parseNum($("mpNps").value),sip:parseNum($("mpSip").value),note:$("mpNote").value.trim().slice(0,80)};
    if([c.inv,c.epf,c.ppf,c.nps,c.sip].some(function(x){return !isFinite(x)||x<0;})){ msg("Please type numbers, like 25L or 1.2cr."); return; }
    if(totalOf(c)<=0){ msg("Enter at least one amount."); return; }
    D.checkins.push(c); if(D.checkins.length>200) D.checkins.shift(); save(D); ["mpInv","mpEpf","mpPpf","mpNps","mpSip","mpNote"].forEach(function(i){$(i).value="";}); updTotal(); renderAll(); msg("Check-in added.");
  });
  $("mpTable").addEventListener("click",function(e){ var b=e.target.closest&&e.target.closest(".mpdel"); if(!b) return; D.checkins=D.checkins.filter(function(c){return c.id!==b.dataset.id;}); save(D); renderAll(); });
  function updTotal(){ var t=0; ["mpInv","mpEpf","mpPpf","mpNps"].forEach(function(i){ var v=parseNum($(i).value); if(isFinite(v)) t+=v; }); $("mpTotal").textContent=t>0?"Total: "+short(t):""; }
  ["mpInv","mpEpf","mpPpf","mpNps"].forEach(function(i){ $(i).addEventListener("input",updTotal); });
  $("mpDate").value=iso(new Date());
  var tm=null; function msg(m){ var el=$("mpToast"); el.textContent=m; el.classList.add("show"); clearTimeout(tm); tm=setTimeout(function(){el.classList.remove("show");},4000); }

  /* ---------- update calculator with the latest numbers ---------- */
  function lastCheck(){ var r=D.checkins.slice().sort(function(a,b){return a.d<b.d?-1:1;}); return r[r.length-1]||null; }
  function renderUpdate(){
    var b=D.baseline, last=lastCheck(), el=$("mpUpdate"); if(!b||!last){ el.style.display="none"; return; } el.style.display="block";
    var age=b.age+Math.round(yearsBetween(b.date,iso(new Date()))); if(!$("mpAge").value) $("mpAge").value=age;
    $("mpUpTxt").textContent="Uses your latest check-in ("+nice(last.d)+", "+short(totalOf(last))+") in place of the starting numbers.";
  }
  $("mpGo").addEventListener("click",function(){
    var last=lastCheck(); if(!last) return; var f={}; try{ f=JSON.parse(lsGet(FORM))||{}; }catch(e){}
    var age=parseInt($("mpAge").value,10); if(isFinite(age)&&age>=18&&age<=100) f.age=age;
    var simple=(f.mode||"detail")==="simple";
    if(simple) f.savings=totalOf(last);
    else{ f.savings=last.inv; if(last.epf||f.epfBal) f.epfBal=last.epf; if(last.ppf||f.ppfBal) f.ppfBal=last.ppf; if(last.nps||f.npsBal) f.npsBal=last.nps; }
    if(last.sip) f.sip=last.sip;
    lsSet(FORM,JSON.stringify(f));
    location.href=(simple?"calculator-simple.html":f.mode==="expert"?"calculator-expert.html":"calculator-detailed.html")+"?run=1";
  });

  /* ---------- plan file: download / load / clear ---------- */
  function bundle(){ var o={app:"findia",version:1,saved:new Date().toISOString(),myplan:D}; try{ o.form=JSON.parse(lsGet(FORM)); }catch(e){} try{ o.sheet=JSON.parse(lsGet(SHEET)); }catch(e){} o.heirs=lsGet(HEIR); return o; }
  function renderFileInfo(){ var s=lsGet("findia_myplan_saved"); $("mpFileInfo").textContent=s?"Last downloaded: "+new Date(s).toLocaleString("en-IN"):"You have not downloaded a copy yet."; }
  $("mpDown").addEventListener("click",function(){
    var a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([JSON.stringify(bundle(),null,1)],{type:"application/json"}));
    a.download="my-findia-plan-"+iso(new Date())+".json"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){URL.revokeObjectURL(a.href);},1500);
    lsSet("findia_myplan_saved",new Date().toISOString()); renderFileInfo(); msg("Plan file downloaded. Keep it somewhere safe (Drive, email to yourself).");
  });
  var num=function(x,lo,hi){ x=+x; return isFinite(x)?Math.min(hi,Math.max(lo,x)):null; };
  function cleanArr(a){ if(!Array.isArray(a)||a.length<2||a.length>130) return null; var o=a.map(function(x){return num(x,0,1e13);}); return o.some(function(x){return x==null;})?null:o; }
  function cleanPlan(m){
    if(!m||m.v!==1) return null; var b=null;
    if(m.baseline){ var q=m.baseline, p10=cleanArr(q.p10), p50=cleanArr(q.p50), p90=cleanArr(q.p90);
      if(p10&&p50&&p90&&/^\d{4}-\d{2}-\d{2}$/.test(q.date)) b={date:q.date,age:num(q.age,0,120),retAge:num(q.retAge,0,120),lifeAge:num(q.lifeAge,0,130),monthlyExp:num(q.monthlyExp,0,1e9)||0,sip:num(q.sip,0,1e9)||0,start:num(q.start,0,1e13)||0,success:num(q.success,0,1)||0,mode:String(q.mode||"detail").slice(0,8),p10:p10,p50:p50,p90:p90}; }
    var cs=(Array.isArray(m.checkins)?m.checkins:[]).slice(0,200).map(function(c,i){ if(!c||!/^\d{4}-\d{2}-\d{2}$/.test(c.d)) return null;
      return {id:"c"+i+Math.random().toString(36).slice(2,6),d:c.d,inv:num(c.inv,0,1e13)||0,epf:num(c.epf,0,1e13)||0,ppf:num(c.ppf,0,1e13)||0,nps:num(c.nps,0,1e13)||0,sip:num(c.sip,0,1e9)||0,note:String(c.note||"").slice(0,80)}; }).filter(Boolean);
    return {v:1,baseline:b,checkins:cs};
  }
  function cleanForm(f){ if(!f||typeof f!=="object"||Array.isArray(f)) return null; var o={}, n=0;
    Object.keys(f).forEach(function(k){ if(n>400||!/^[A-Za-z0-9_]{1,24}$/.test(k)) return; var v=f[k]; if(typeof v==="number"&&isFinite(v)||typeof v==="boolean") { o[k]=v; n++; } else if(typeof v==="string"&&v.length<=200){ o[k]=v; n++; } });
    return o; }
  $("mpFile").addEventListener("change",function(){
    var f=this.files[0]; this.value=""; if(!f) return; if(f.size>800000){ msg("That file is too big to be a Findia plan file."); return; }
    var r=new FileReader(); r.onload=function(){
      try{ var o=JSON.parse(r.result); if(!o||o.app!=="findia") throw 0;
        var m=cleanPlan(o.myplan), fm=cleanForm(o.form), sh=(typeof FSheet!=="undefined"&&o.sheet)?FSheet.sanitize(o.sheet):null;
        if(!m&&!fm) throw 0;
        if(!confirm("Load this plan file? It replaces the plan and check-ins stored in this browser.")) return;
        if(m){ D=m; save(D); } if(fm) lsSet(FORM,JSON.stringify(fm)); if(sh) FSheet.save(sh);
        if(typeof o.heirs==="string"&&isFinite(parseFloat(o.heirs))) lsSet(HEIR,o.heirs);
        renderAll(); msg("Plan file loaded."); }
      catch(e){ msg("That doesn't look like a Findia plan file."); } };
    r.readAsText(f);
  });
  $("mpClear").addEventListener("click",function(){ if(!confirm("Remove your baseline and all check-ins from this browser? (Download a plan file first if you want a copy.)")) return; D={v:1,baseline:null,checkins:[]}; save(D); renderAll(); });

  /* ---------- calendar reminder ---------- */
  $("mpIcs").addEventListener("click",function(){
    var m=parseInt($("mpFreq").value,10), d=new Date(); d.setMonth(d.getMonth()+m);
    var ymd=function(x){return x.getFullYear()+String(x.getMonth()+1).padStart(2,"0")+String(x.getDate()).padStart(2,"0");}, url=location.origin&&location.origin!=="null"?location.origin+"/my-plan.html":"https://findiafindiafindia.github.io/my-plan.html";
    var rule=m===12?"FREQ=YEARLY":"FREQ=MONTHLY;INTERVAL="+m;
    var ics=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Findia//My plan//EN","BEGIN:VEVENT","UID:findia-"+Date.now()+"@findiafindiafindia.github.io","DTSTAMP:"+new Date().toISOString().replace(/[-:]|\.\d{3}/g,""),"DTSTART;VALUE=DATE:"+ymd(d),"RRULE:"+rule,"SUMMARY:Update my retirement plan (Findia check-in)","DESCRIPTION:Two minutes: add today's numbers and see if you are on track. "+url,"URL:"+url,"END:VEVENT","END:VCALENDAR"].join("\r\n");
    var a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([ics],{type:"text/calendar"})); a.download="findia-check-in-reminder.ics"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){URL.revokeObjectURL(a.href);},1500);
    msg("Reminder file downloaded — open it to add it to your calendar.");
  });
  addEventListener("themechange",renderChart);
  renderAll();
})();
