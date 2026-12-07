/* Weekly YouTube thumbnails. Reads videos.json (a plain list of links) and shows thumbnails that open on YouTube. No API key, no tracking embeds. */
var FindiaVideos=(function(){
  var CHANNEL="https://www.youtube.com/@Findia-FinancialIndependence";
  function idOf(u){
    if(!u) return null; u=String(u).trim();
    if(/^[\w-]{11}$/.test(u)) return u;
    var m=u.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/|\/v\/)([\w-]{11})/);
    return m?m[1]:null;
  }
  function el(t,c,h){var e=document.createElement(t); if(c) e.className=c; if(h!=null) e.innerHTML=h; return e;}
  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]});}
  function fdate(d){ if(!d) return ""; var x=new Date(d); return isNaN(x)?esc(d):x.toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"}); }
  function card(v,big){
    var a=el("a","vcard"); a.href="https://www.youtube.com/watch?v="+v.id; a.target="_blank"; a.rel="noopener";
    var th=el("div","vthumb"); var img=new Image(); img.alt=""; img.loading="lazy"; img.src="https://i.ytimg.com/vi/"+v.id+"/hqdefault.jpg";
    img.onerror=function(){img.style.display="none";}; th.appendChild(img); th.appendChild(el("div","play","<i></i>"));
    var info=el("div","vinfo"); var t=el("p","vt",esc(v.title||"Watch on YouTube")); info.appendChild(t); info.appendChild(el("div","vd",fdate(v.date)));
    a.appendChild(th); a.appendChild(info);
    if(!v.title){ try{ fetch("https://www.youtube.com/oembed?format=json&url="+encodeURIComponent("https://www.youtube.com/watch?v="+v.id)).then(function(r){return r.ok?r.json():null}).then(function(j){ if(j&&j.title) t.textContent=j.title; }).catch(function(){}); }catch(e){} }
    return a;
  }
  function parse(data){
    var list=Array.isArray(data)?data:(data&&data.videos)||[], out=[];
    list.forEach(function(x){ var o=typeof x==="string"?{url:x}:x; var id=idOf(o.url||o.id||o.link); if(id) out.push({id:id,title:o.title,date:o.date}); });
    var dated=out.length&&out.every(function(v){return v.date&&!isNaN(new Date(v.date))});
    if(dated) out.sort(function(a,b){return new Date(b.date)-new Date(a.date)});
    return out;
  }
  function render(target,opt){
    opt=opt||{}; var box=document.getElementById(target); if(!box) return;
    fetch("videos.json",{cache:"no-cache"}).then(function(r){ if(!r.ok) throw 0; return r.json(); }).then(function(d){
      var vids=parse(d); box.innerHTML="";
      if(!vids.length){ box.appendChild(el("div","vempty","<b>The first video is coming soon.</b><br>Subscribe on <a href=\""+CHANNEL+"\" target=\"_blank\" rel=\"noopener\">YouTube</a> so you don’t miss it.")); return; }
      var rest=vids;
      if(opt.featured){ var f=vids[0], wrap=el("div","vfeat"); wrap.appendChild(card(f,true)); 
        var side=el("div",""); side.innerHTML="<h2 style=\"margin:0 0 6px\">Latest video</h2><p style=\"color:var(--muted);margin:0 0 10px\">Fresh every week. Tap the thumbnail to watch on YouTube.</p><a class=\"btn green\" target=\"_blank\" rel=\"noopener\" href=\"https://www.youtube.com/watch?v="+f.id+"\">▶ Watch now</a>";
        wrap.appendChild(side); box.appendChild(wrap); rest=vids.slice(1); }
      if(opt.limit) rest=rest.slice(0,Math.max(0,opt.limit-(opt.featured?1:0)));
      if(rest.length){ var g=el("div","vgrid"); if(opt.featured) g.style.marginTop="16px"; rest.forEach(function(v){g.appendChild(card(v));}); box.appendChild(g); }
    }).catch(function(){ box.innerHTML=""; box.appendChild(el("div","vempty","Videos are loading from <b>videos.json</b>. If you are viewing this file directly from a folder, open the site through GitHub Pages or a local web server.<br><a href=\""+CHANNEL+"\" target=\"_blank\" rel=\"noopener\">Watch on YouTube →</a>")); });
  }
  return {render:render,idOf:idOf};
})();
