/* Registered investment advisers on a map of India. Data: SEBI's public list (snapshot, see page). Runs in your browser only. */
(function(){
"use strict";
var D=window.RIA; if(!D) return;
var $=function(id){return document.getElementById(id)};
var SEBI='https://www.sebi.gov.in/sebiweb/other/OtherAction.do?doRecognisedFpi=yes&intmId=13';
var NS='http://www.w3.org/2000/svg';
var X0=68,X1=98,Y0=6,Y1=37.6,K=Math.cos(22*Math.PI/180);
function px(lon){return (lon-X0)*K} function py(lat){return Y1-lat}
var W=(X1-X0)*K, H=Y1-Y0, VB0={x:0,y:0,w:W,h:H}, vb={x:0,y:0,w:W,h:H};
var rows=D.rows.map(function(r){return{name:r[0],reg:r[1],city:r[2],state:r[3],lat:r[4],lon:r[5],since:r[6]||''}});
/* fresh random order on every visit, so no firm always sits at the top (the data file itself is A-Z). Fisher-Yates with crypto randomness where available. */
(function(){function rnd(n){try{var u=new Uint32Array(1);crypto.getRandomValues(u);return u[0]%n}catch(e){return Math.floor(Math.random()*n)}}
  for(var i=rows.length-1;i>0;i--){var j=rnd(i+1),t=rows[i];rows[i]=rows[j];rows[j]=t}})();
var sel={state:'',city:'',q:''}, shown=30, stateCount={}, cityAgg={}, geo=null, pathByState={}, normMap={};
function norm(s){return String(s||'').toLowerCase().replace(/&/g,'and').replace(/[^a-z]/g,'')}
rows.forEach(function(r){ var s=r.state||'(address not listed)'; stateCount[s]=(stateCount[s]||0)+1;
  if(r.lat!=null){ var k=r.city+'|'+r.state; var c=cityAgg[k]||(cityAgg[k]={city:r.city,state:r.state,lat:r.lat,lon:r.lon,n:0}); c.n++; }});
var cities=Object.keys(cityAgg).map(function(k){return cityAgg[k]}).sort(function(a,b){return b.n-a.n});
var svg=$('rmap'), gS, gC, tip=$('rtip');
function el(n,a,p){var e=document.createElementNS(NS,n);for(var k in a)e.setAttribute(k,a[k]);if(p)p.appendChild(e);return e}
function setVB(){svg.setAttribute('viewBox',vb.x+' '+vb.y+' '+vb.w+' '+vb.h)}
function scale(){return vb.w/W}
/* ----- colour scale (light to dark green by state count) ----- */
var maxState=0; Object.keys(stateCount).forEach(function(s){ if(s.charAt(0)!=='(') maxState=Math.max(maxState,stateCount[s]) });
function shade(n){ if(!n) return 'var(--rm-none)'; var t=Math.log(1+n)/Math.log(1+maxState); return 'hsl(150,'+(30+35*t)+'%,'+(88-52*t)+'%)'; }
/* ----- boundary (optional file assets/india-states.js defines window.INDIA_GEO) ----- */
function ring(c){var d='';for(var i=0;i<c.length;i++)d+=(i?'L':'M')+px(c[i][0]).toFixed(3)+','+py(c[i][1]).toFixed(3);return d+'Z'}
function geomPath(g){var d='';if(g.type==='Polygon')g.coordinates.forEach(function(r){d+=ring(r)});else if(g.type==='MultiPolygon')g.coordinates.forEach(function(p){p.forEach(function(r){d+=ring(r)})});return d}
function featName(f){var p=f.properties||{};return p.name||p.NAME||p.st_nm||p.ST_NM||p.state||p.STATE||p.NAME_1||p.title||''}
function drawStates(){
  if(!window.INDIA_GEO||!INDIA_GEO.features) return false;
  geo=INDIA_GEO; var miss=[];
  geo.features.forEach(function(f){
    var nm=featName(f), s=stateOf(nm); var p=el('path',{d:geomPath(f.geometry),class:'rst','data-state':s||nm,'vector-effect':'non-scaling-stroke'},gS);
    if(s&&stateCount[s]==null) stateCount[s]=0;
    var n=s?stateCount[s]||0:0; p.style.fill=shade(n); p.setAttribute('tabindex','0'); p.setAttribute('role','button');
    p.setAttribute('aria-label',(s||nm)+': '+n+' registered advisers');
    pathByState[s||nm]=p; p._n=n; p._s=s||nm;
    p.addEventListener('mousemove',function(e){showTip(e,'<b>'+esc(p._s)+'</b><br>'+p._n+' registered adviser'+(p._n===1?'':'s'))});
    p.addEventListener('mouseleave',hideTip);
    p.addEventListener('click',function(){pickState(p._s)});
    p.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();pickState(p._s)}});
  });
  return true;
}
function stateOf(name){var k=norm(name);if(normMap[k])return normMap[k];
  // Ladakh is part of Jammu and Kashmir in older data; Telangana may be inside Andhra Pradesh in older data
  return name||null}
Object.keys(stateCount).forEach(function(s){normMap[norm(s)]=s});
normMap[norm('NCT of Delhi')]='Delhi';normMap[norm('Delhi NCT')]='Delhi';normMap[norm('Orissa')]='Odisha';normMap[norm('Pondicherry')]='Puducherry';
normMap[norm('Dadra and Nagar Haveli')]='Dadra and Nagar Haveli and Daman and Diu';normMap[norm('Daman and Diu')]='Dadra and Nagar Haveli and Daman and Diu';
normMap[norm('Andaman & Nicobar')]='Andaman and Nicobar Islands';
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function showTip(e,h){var r=svg.getBoundingClientRect();tip.innerHTML=h;tip.style.display='block';
  var x=e.clientX-r.left+12,y=e.clientY-r.top+12; if(x>r.width-170)x-=180; tip.style.left=x+'px';tip.style.top=y+'px'}
function hideTip(){tip.style.display='none'}
/* ----- city bubbles ----- */
function drawCities(){
  gC.innerHTML='';
  cities.forEach(function(c){
    var on=(!sel.state||c.state===sel.state)&&(!sel.city||(c.city===sel.city));
    var base=0.10+0.05*Math.sqrt(c.n); base=Math.min(base,0.85);
    var g=el('circle',{cx:px(c.lon).toFixed(3),cy:py(c.lat).toFixed(3),r:(base*Math.max(.45,scale())).toFixed(3),class:'rct'+(on?'':' dim')+(sel.city===c.city&&sel.state===c.state?' act':''),tabindex:0,role:'button','aria-label':c.city+', '+c.state+': '+c.n+' advisers'},gC);
    g.addEventListener('mousemove',function(e){showTip(e,'<b>'+esc(c.city)+'</b>, '+esc(c.state)+'<br>'+c.n+' registered adviser'+(c.n===1?'':'s'))});
    g.addEventListener('mouseleave',hideTip);
    g.addEventListener('click',function(e){e.stopPropagation();pickCity(c.city,c.state)});
    g.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();pickCity(c.city,c.state)}});
  });
}
/* ----- selection + zoom ----- */
function bboxState(s){
  var pts=[]; cities.forEach(function(c){if(c.state===s)pts.push([px(c.lon),py(c.lat)])});
  if(pathByState[s]){var b=pathByState[s].getBBox();return{x:b.x,y:b.y,w:b.width,h:b.height}}
  if(!pts.length) return null;
  var x0=Math.min.apply(null,pts.map(function(p){return p[0]})),x1=Math.max.apply(null,pts.map(function(p){return p[0]})),y0=Math.min.apply(null,pts.map(function(p){return p[1]})),y1=Math.max.apply(null,pts.map(function(p){return p[1]}));
  return{x:x0,y:y0,w:Math.max(x1-x0,1.2),h:Math.max(y1-y0,1.2)};
}
function fit(b){ if(!b){vb={x:VB0.x,y:VB0.y,w:VB0.w,h:VB0.h};return}
  var pad=Math.max(b.w,b.h)*.18+.3, w=b.w+2*pad, h=b.h+2*pad, ar=VB0.w/VB0.h;
  if(w/h<ar) w=h*ar; else h=w/ar; vb={x:b.x+b.w/2-w/2,y:b.y+b.h/2-h/2,w:w,h:h}; }
function anim(to){var from={x:vb.x,y:vb.y,w:vb.w,h:vb.h},t0=null,reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(reduce){vb=to;setVB();drawCities();return}
  function step(t){if(!t0)t0=t;var k=Math.min(1,(t-t0)/380);k=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
    vb={x:from.x+(to.x-from.x)*k,y:from.y+(to.y-from.y)*k,w:from.w+(to.w-from.w)*k,h:from.h+(to.h-from.h)*k};setVB();if(k<1)requestAnimationFrame(step);else drawCities()}
  requestAnimationFrame(step)}
function view(){fit(sel.state?bboxState(sel.state):null);var t={x:vb.x,y:vb.y,w:vb.w,h:vb.h};anim(t)}
function pickState(s){ if(sel.state===s&&!sel.city){clearAll();return} sel.state=s;sel.city='';shown=30;$('rstate').value=s;sync();view() }
function pickCity(c,s){ if(sel.city===c&&sel.state===s){sel.city='';} else {sel.state=s;sel.city=c;} shown=30;$('rstate').value=sel.state;sync();if(sel.city&&!sel.q){} view() }
function clearAll(){sel={state:'',city:'',q:''};shown=30;$('rstate').value='';$('rq').value='';sync();view()}
/* ----- list ----- */
function matches(){
  var q=sel.q.trim().toLowerCase();
  return rows.filter(function(r){
    if(sel.state==='(address not listed)'){ if(r.state) return false }
    else if(sel.state&&r.state!==sel.state) return false;
    if(sel.city&&r.city!==sel.city) return false;
    if(q&&r.name.toLowerCase().indexOf(q)<0&&r.reg.toLowerCase().indexOf(q)<0&&r.city.toLowerCase().indexOf(q)<0&&(r.state||'').toLowerCase().indexOf(q)<0) return false;
    return true; });
}
function sync(){
  if(window.__peekStop&&window.__peekReady)window.__peekStop();
  Object.keys(pathByState).forEach(function(s){pathByState[s].classList.toggle('sel',s===sel.state)});
  drawCities();
  var m=matches(), box=$('rlist'), more=$('rmore');
  var label=[sel.city,sel.state].filter(Boolean).join(', ')||'All India';
  $('rhead').innerHTML='<b>'+esc(label)+'</b> — '+m.length+' registered adviser'+(m.length===1?'':'s')+(sel.q?' matching “'+esc(sel.q)+'”':'');
  $('rclear').style.display=(sel.state||sel.city||sel.q)?'inline-block':'none';
  var h='';m.slice(0,shown).forEach(function(r){
    h+='<li><div class="rn">'+esc(r.name)+'</div><div class="rm"><button type="button" class="rreg rcopy" data-reg="'+esc(r.reg)+'" title="Copy this registration number, then paste it into SEBI\u2019s search">'+esc(r.reg)+' \u29C9</button><span>'+(r.city?esc(r.city)+', ':'')+esc(r.state||'address not listed')+'</span>'+(r.since?'<span>on list since '+esc(r.since)+'</span>':'')+'</div></li>'});
  box.innerHTML=h||'<li class="rempty">No registered advisers match this selection.</li>';
  more.style.display=m.length>shown?'inline-block':'none'; more.textContent='Show '+Math.min(30,m.length-shown)+' more ('+(m.length-shown)+' left)';
}
/* ----- init ----- */
function init(){
  svg.innerHTML=''; setVB();
  gS=el('g',{class:'gs'},svg); gC=el('g',{class:'gc'},svg);
  var hasGeo=drawStates();
  if(!hasGeo){ $('rnogeo').style.display='block'; var f=el('rect',{x:0,y:0,width:W,height:H,class:'rframe'}); svg.insertBefore(f,svg.firstChild); }
  var sel_=$('rstate'), names=Object.keys(stateCount).sort(function(a,b){ if(a.charAt(0)==='(')return 1; if(b.charAt(0)==='(')return -1; return a<b?-1:1});
  sel_.innerHTML='<option value="">All India ('+rows.length+')</option>'+names.map(function(s){return '<option value="'+esc(s)+'">'+esc(s)+' ('+stateCount[s]+')</option>'}).join('');
  sel_.addEventListener('change',function(){sel.state=this.value;sel.city='';shown=30;sync();view()});
  var t=null; $('rq').addEventListener('input',function(){var v=this.value;clearTimeout(t);t=setTimeout(function(){sel.q=v;shown=30;sync()},180)});
  $('rlist').addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.rcopy');if(!b)return;var v=b.getAttribute('data-reg'),old=b.getAttribute('data-l')||b.textContent;b.setAttribute('data-l',old);
    function done(){b.textContent=v+' \u2713 copied \u2013 paste it into SEBI\u2019s search';setTimeout(function(){b.textContent=old},2600)}
    try{navigator.clipboard.writeText(v).then(done,function(){window.prompt('Copy this registration number:',v)})}catch(err){window.prompt('Copy this registration number:',v)}});
  /* one-time slow "peek" scroll so people see the list is long. Runs once, never loops, stops on any touch or interaction. It is not a ranking: the order is random on every visit. */
  (function(){
    var box=$('rlist'),on=false,raf=0,done=false,last=0,phase=0,ready=false,pos=0;
    try{if(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches)return}catch(e){}
    function stop(){on=false;done=true;if(raf)cancelAnimationFrame(raf);raf=0}
    window.__peekStop=stop;
    ['pointerdown','wheel','touchstart','keydown','focusin','mouseenter'].forEach(function(ev){box.addEventListener(ev,stop,{passive:true})});
    ['rq','rstate'].forEach(function(id){var n=$(id);if(n){n.addEventListener('focus',stop);n.addEventListener('pointerdown',stop)}});
    function tick(t){
      if(!on)return;var dt=last?Math.min(64,t-last):16;last=t;
      if(phase===0){pos+=dt*0.035;box.scrollTop=pos;if(pos+box.clientHeight>=box.scrollHeight-2)phase=1}
      else{pos-=dt*0.5;box.scrollTop=Math.max(0,pos);if(pos<=0){box.scrollTop=0;stop();return}}
      raf=requestAnimationFrame(tick)}
    function begin(){if(done||on||box.scrollHeight<=box.clientHeight)return;on=true;last=0;pos=box.scrollTop;raf=requestAnimationFrame(tick)}
    if('IntersectionObserver' in window){var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting&&e.intersectionRatio>=0.6){setTimeout(function(){if(!done)begin()},900);io.disconnect()}})},{threshold:[0.6]});io.observe(box)}
    ready=true;setTimeout(function(){window.__peekReady=true},0);
  })();
  $('rclear').addEventListener('click',clearAll); $('rmore').addEventListener('click',function(){shown+=30;sync()});
  svg.addEventListener('click',function(e){ if(e.target===svg||e.target.classList.contains('rframe')) { if(sel.state||sel.city) clearAll(); } });
  $('rreset').addEventListener('click',clearAll);
  var days=Math.floor((Date.now()-new Date(D.collectedISO+'T00:00:00+05:30').getTime())/864e5); if(!(days>=0)) days=0;
  $('rdays').textContent=days<=0?'copied today':'copied '+days+' day'+(days===1?'':'s')+' ago';
  var ab=$('rage'); ab.classList.toggle('old',days>30);
  $('rageText').textContent=days>30?'This list is now '+days+' days old, so some registrations may have changed. Please check SEBI before you rely on any entry.':'Registrations can change at any time. Please check SEBI before you rely on any entry.';
  $('rdate1').textContent=D.asOn; $('rdate2').textContent=D.collected;
  $('rasof').textContent=D.asOn; $('rcol').textContent=D.collected; $('rn1').textContent=D.distinct.toLocaleString('en-IN'); $('rn2').textContent=D.listed.toLocaleString('en-IN');
  $('rn3').textContent=rows.filter(function(r){return r.lat!=null}).length.toLocaleString('en-IN');
  sync();
}
document.addEventListener('DOMContentLoaded',init);
})();
