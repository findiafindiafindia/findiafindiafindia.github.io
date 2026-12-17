/* Grouped menu: click or tap opens a group; on a mouse the group also opens on hover (CSS). Escape or a click elsewhere closes it. */
(function(){
  var nav=document.querySelector(".sitenav"); if(!nav) return;
  var burger=document.getElementById("navBurger"), groups=[].slice.call(nav.querySelectorAll(".mg"));
  function closeGroups(except){ groups.forEach(function(g){ if(g!==except){ g.classList.remove("open"); var b=g.querySelector(".mb"); if(b) b.setAttribute("aria-expanded","false"); } }); }
  function closeAll(){ closeGroups(); nav.classList.add("nohover"); nav.classList.remove("open"); if(burger) burger.setAttribute("aria-expanded","false"); }
  groups.forEach(function(g){ var b=g.querySelector(".mb"); if(!b) return;
    b.addEventListener("click",function(e){ e.stopPropagation(); var o=!g.classList.contains("open"); closeGroups(g); g.classList.toggle("open",o); if(o) nav.classList.remove("nohover"); else nav.classList.add("nohover"); b.setAttribute("aria-expanded",o?"true":"false"); }); });
  if(burger) burger.addEventListener("click",function(e){ e.stopPropagation(); var o=!nav.classList.contains("open"); nav.classList.toggle("open",o); burger.setAttribute("aria-expanded",o?"true":"false"); });
  document.addEventListener("click",function(e){ if(!nav.contains(e.target)) closeAll(); });
  nav.addEventListener("mouseleave",function(){ nav.classList.remove("nohover"); });
  document.addEventListener("keydown",function(e){ if(e.key==="Escape") closeAll(); });
})();

/* Shared by every page: theme toggle for the nav + visit counter + like button + share strip.
   Counter service: Abacus (free, no account, no cookies). If it is ever down, the numbers simply hide and
   the buttons still work. To switch it off completely, set COUNTER.enabled = false below. */
(function(){
  /* ---------------- settings you may change ---------------- */
  var COUNTER={
    enabled:true,
    api:"https://abacus.jasoncameron.dev",            // counter service
    namespace:"findiafindiafindia.github.io",          // your private "folder" of counters (3-64 letters, digits, - _ .)
    visitsKey:"visits", likesKey:"likes",
    prodHosts:["findiafindiafindia.github.io"],        // only these hosts ADD to the counts; elsewhere (previews, tests) numbers are only read
    site:"https://findiafindiafindia.github.io/",      // link people share
    shareText:"Free retirement calculator for India: thousands of market futures, Indian tax rules, EPF/PPF/NPS. No signup."
  };

  /* ---------------- theme (unchanged) ---------------- */
  try{var t=localStorage.getItem("findia_theme"); if(t) document.documentElement.dataset.theme=t;}catch(e){}
  var b=document.getElementById("navTheme");
  if(b) b.addEventListener("click",function(){
    var r=document.documentElement, dark=r.dataset.theme?r.dataset.theme==="dark":matchMedia("(prefers-color-scheme: dark)").matches;
    r.dataset.theme=dark?"light":"dark"; try{localStorage.setItem("findia_theme",r.dataset.theme);}catch(e){}
    window.dispatchEvent(new Event("themechange"));
  });

  if(!COUNTER.enabled) return;

  /* ---------------- helpers ---------------- */
  function ls(k,v){ try{ if(v===undefined) return localStorage.getItem(k); localStorage.setItem(k,v);}catch(e){} return null; }
  function ss(k,v){ try{ if(v===undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k,v);}catch(e){} return null; }
  var PROD=COUNTER.prodHosts.indexOf(location.hostname)>-1;
  function call(kind,key){                              // kind: "hit" (adds 1) or "get" (reads). Resolves a number, or null if unavailable
    var ctl=("AbortController" in window)?new AbortController():null, to=setTimeout(function(){ctl&&ctl.abort();},6000);
    return fetch(COUNTER.api+"/"+kind+"/"+COUNTER.namespace+"/"+key,{signal:ctl?ctl.signal:undefined})
      .then(function(r){ clearTimeout(to); if(r.status===404) return 0; if(!r.ok) throw 0; return r.json(); })
      .then(function(j){ return typeof j==="number"?j:(j&&typeof j.value==="number"?j.value:null); })
      .catch(function(){ clearTimeout(to); return null; });
  }
  function fmt(n){ return n==null?"–":Number(n).toLocaleString("en-IN"); }
  function today(){ var d=new Date(); return d.getFullYear()+"-"+(d.getMonth()+1)+"-"+d.getDate(); }

  /* ---------------- state ---------------- */
  var S={visits:null,likes:null,liked:ls("findia_liked")==="1"};

  /* ---------------- styles ---------------- */
  var css=document.createElement("style");
  css.textContent=
  ".fc-pill{position:fixed;right:14px;bottom:14px;z-index:40;display:flex;align-items:stretch;background:var(--card,#fff);color:var(--text,#222);border:1px solid var(--line,#ddd);border-radius:999px;box-shadow:0 4px 18px rgba(0,0,0,.18);font:600 14px/1 system-ui,Segoe UI,Arial,sans-serif;overflow:hidden;transition:transform .15s}"+
  ".fc-pill:hover{transform:translateY(-2px)}"+
  ".fc-pill span.v{padding:10px 12px 10px 14px;display:flex;align-items:center;gap:6px;border-right:1px solid var(--line,#ddd);white-space:nowrap}"+
  ".fc-pill button.lk,.fc-strip button.lk{font:inherit;border:0;cursor:pointer;background:transparent;color:inherit;display:flex;align-items:center;gap:6px;padding:10px 14px}"+
  ".fc-pill button.lk:hover{background:var(--brand-soft,#e6f5ee)}"+
  ".fc-pill .x{border:0;background:transparent;color:var(--muted,#777);cursor:pointer;padding:0 10px 0 2px;font:inherit;font-size:16px}"+
  ".fc-pill.liked button.lk,.fc-strip.liked button.lk{color:var(--brand,#2E865F)}"+
  ".fc-pop{position:absolute;right:0;bottom:calc(100% + 8px);background:var(--brand,#2E865F);color:#fff;padding:7px 11px;border-radius:10px;font-size:13px;white-space:nowrap;opacity:0;transform:translateY(4px);pointer-events:none;transition:.2s}"+
  ".fc-pill:hover .fc-pop,.fc-pill:focus-within .fc-pop,.fc-pop.show{opacity:1;transform:none}"+
  ".fc-strip{max-width:1180px;margin:34px auto 0;padding:20px 16px;text-align:center;border-top:1px solid var(--line,#ddd)}"+
  ".fc-strip h3{margin:0 0 4px;font-size:20px}.fc-strip p{margin:0 0 12px;color:var(--muted,#777);font-size:14px}"+
  ".fc-row{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}"+
  ".fc-row a,.fc-row button{font:600 14px/1 system-ui,Segoe UI,Arial,sans-serif;display:inline-flex;align-items:center;gap:6px;text-decoration:none;cursor:pointer;background:var(--card,#fff);color:var(--text,#222);border:1px solid var(--line,#ddd);border-radius:999px;padding:11px 16px}"+
  ".fc-row a:hover,.fc-row button:hover{border-color:var(--brand,#2E865F);color:var(--brand,#2E865F)}"+
  ".fc-strip button.lk{background:var(--brand,#2E865F);color:#fff;border:0;border-radius:999px;padding:11px 18px}"+
  ".fc-strip.liked button.lk{background:var(--brand-soft,#e6f5ee);color:var(--brand,#2E865F)}"+
  ".fc-note{font-size:12px;color:var(--muted,#777);margin-top:10px}"+
  "footer{padding-bottom:78px}"+
  "@keyframes fcpop{0%{transform:scale(1)}40%{transform:scale(1.35)}100%{transform:scale(1)}}.fc-bump{animation:fcpop .45s}"+
  "@media(max-width:560px){.fc-pill{right:10px;bottom:10px;font-size:13px}.fc-pill span.v,.fc-pill button.lk{padding:9px 10px}}"+
  "@media print{.fc-pill,.fc-strip{display:none!important}}"+
  "@media(prefers-reduced-motion:reduce){.fc-pill,.fc-pop{transition:none}.fc-bump{animation:none}}";
  document.head.appendChild(css);

  /* ---------------- floating pill ---------------- */
  var pill=document.createElement("div"); pill.className="fc-pill"+(S.liked?" liked":""); pill.setAttribute("role","group"); pill.setAttribute("aria-label","Visits and likes");
  pill.innerHTML='<span class="fc-pop" id="fcPop">Thanks for visiting! Tap 👍 if this helped.</span>'+
    '<span class="v" id="fcVisits" title="Visits (counted once per person per day)">👁 <b id="fcVN">…</b></span>'+
    '<button class="lk" type="button" id="fcLike" aria-label="Like this site"><span class="em">👍</span> <b id="fcLN">…</b></button>'+
    '<button class="x" type="button" id="fcX" aria-label="Hide this counter" title="Hide">×</button>';
  if(ss("findia_hide_pill")!=="1") document.body.appendChild(pill);

  /* ---------------- end-of-page strip ---------------- */
  var strip=document.createElement("section"); strip.className="fc-strip"+(S.liked?" liked":""); strip.setAttribute("aria-label","Like and share");
  var u=encodeURIComponent(COUNTER.site), tx=encodeURIComponent(COUNTER.shareText);
  strip.innerHTML='<h3>Found this useful?</h3><p id="fcLine">Give it a 👍 and share it with someone who is planning for retirement.</p>'+
    '<div class="fc-row"><button class="lk" type="button" id="fcLike2" aria-label="Like this site"><span class="em">👍</span> <span id="fcL2t">Like</span> <b id="fcLN2"></b></button>'+
    '<a href="https://www.linkedin.com/sharing/share-offsite/?url='+u+'" target="_blank" rel="noopener">in&nbsp;Share on LinkedIn</a>'+
    '<a href="https://wa.me/?text='+tx+'%20'+u+'" target="_blank" rel="noopener">💬&nbsp;WhatsApp</a>'+
    '<button type="button" id="fcCopy">🔗&nbsp;Copy link</button></div>'+
    '<div class="fc-note">Visit and like counts come from a free public counter. Your browser asks it to add one; it never receives anything you type into the calculator.</div>';
  var foot=document.querySelector("footer"); if(foot&&foot.parentNode) foot.parentNode.insertBefore(strip,foot); else document.body.appendChild(strip);

  /* ---------------- render ---------------- */
  function render(){
    var vn=document.getElementById("fcVN"), ln=document.getElementById("fcLN"), ln2=document.getElementById("fcLN2");
    if(vn){ vn.textContent=fmt(S.visits); var vs=document.getElementById("fcVisits"); if(vs) vs.style.display=S.visits==null?"none":""; }
    if(ln) ln.textContent=S.likes==null?"":fmt(S.likes);
    if(ln2) ln2.textContent=S.likes==null?"":"· "+fmt(S.likes);
    pill.classList.toggle("liked",S.liked); strip.classList.toggle("liked",S.liked);
    var t2=document.getElementById("fcL2t"); if(t2) t2.textContent=S.liked?"Liked, thank you!":"Like";
    var line=document.getElementById("fcLine");
    if(line&&S.visits!=null) line.textContent=fmt(S.visits)+" visits so far. Give it a 👍 and share it with someone who is planning for retirement.";
  }
  render();

  /* ---------------- actions ---------------- */
  function bump(el){ if(!el) return; el.classList.remove("fc-bump"); void el.offsetWidth; el.classList.add("fc-bump"); }
  function like(){
    if(S.liked){ var p=document.getElementById("fcPop"); if(p){p.textContent="You already liked this. Thank you! 💚"; p.classList.add("show"); setTimeout(function(){p.classList.remove("show");},2200);} return; }
    S.liked=true; ls("findia_liked","1"); if(S.likes!=null) S.likes+=1; render();
    bump(document.querySelector("#fcLike .em")); bump(document.querySelector("#fcLike2 .em"));
    var p=document.getElementById("fcPop"); if(p){p.textContent="Thank you! 💚"; p.classList.add("show"); setTimeout(function(){p.classList.remove("show");},2200);}
    if(PROD) call("hit",COUNTER.likesKey).then(function(n){ if(n!=null){ S.likes=n; render(); } });
  }
  var l1=document.getElementById("fcLike"), l2=document.getElementById("fcLike2");   // the pill may have been hidden by the visitor
  if(l1) l1.addEventListener("click",like); if(l2) l2.addEventListener("click",like);
  var x=document.getElementById("fcX"); if(x) x.addEventListener("click",function(){ ss("findia_hide_pill","1"); pill.remove(); });
  document.getElementById("fcCopy").addEventListener("click",function(){
    var btn=this, done=function(){ btn.innerHTML="✅&nbsp;Copied!"; setTimeout(function(){btn.innerHTML="🔗&nbsp;Copy link";},1800); };
    if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(COUNTER.site).then(done,function(){ window.prompt("Copy this link:",COUNTER.site); });
    else window.prompt("Copy this link:",COUNTER.site);
  });

  /* ---------------- load counts (a visit is counted once per browser per day) ---------------- */
  var addVisit=PROD && ls("findia_visit_day")!==today();
  call(addVisit?"hit":"get",COUNTER.visitsKey).then(function(n){ if(n!=null){ S.visits=n; if(addVisit) ls("findia_visit_day",today()); } else if(!addVisit){ /* hide */ } render(); });
  call("get",COUNTER.likesKey).then(function(n){ if(n!=null){ S.likes=n; } render(); });
})();
