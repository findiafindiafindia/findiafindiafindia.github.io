(function(){
  var $=function(i){return document.getElementById(i);};
  var TO=["findiafindiafindia","gm"+"ail.com"].join("@");
  function val(i){return ($(i).value||"").trim();}
  function build(){
    var co=val("abCo"), sub="Fractional product role: "+val("abWho")+(co?", "+co:"");
    var b=["Hello,","","I would like to talk about fractional product help.","",
      "I am a: "+val("abWho"),"Name: "+val("abName"),"Role: "+val("abRole"),"Company or product: "+co,"Website or LinkedIn page: "+val("abWeb"),"Stage: "+$("abStage").value,"",
      "What we are building and where we are stuck:",val("abAbout"),"","What I need from you, and how much time:",val("abAsk"),"","Phone (optional): "+val("abReach"),"","Thank you."].join("\n");
    return {sub:sub,body:b};
  }
  function ok(){
    var m="";
    if(!val("abName")||!val("abRole")||!val("abCo")) m="Please fill in your name, your role and your company or product.";
    else if(!/[a-z0-9-]+\.[a-z]{2,}/i.test(val("abWeb"))) m="Please add your company website or LinkedIn page, for example www.example.com.";
    else if(val("abAbout").length<40) m="Please write a few lines about what you are building and where you are stuck.";
    else if(val("abAsk").length<15) m="Please say what you need from me and roughly how much time.";
    $("abMsg").textContent=m; return !m;
  }
  $("abMail").addEventListener("click",function(){ if(!ok()) return; var m=build(); location.href="mailto:"+TO+"?subject="+encodeURIComponent(m.sub)+"&body="+encodeURIComponent(m.body); $("abMsg").textContent="If nothing opened, use \u201COpen in Gmail\u201D or \u201CCopy the message\u201D."; });
  $("abGmail").addEventListener("click",function(){ if(!ok()) return; var m=build(); window.open("https://mail.google.com/mail/?view=cm&fs=1&to="+encodeURIComponent(TO)+"&su="+encodeURIComponent(m.sub)+"&body="+encodeURIComponent(m.body),"_blank","noopener"); $("abMsg").textContent="Gmail opened in a new tab with your message filled in."; });
  $("abCopy").addEventListener("click",function(){ if(!ok()) return; var m=build(), t="To: findiafindiafindia (Gmail)\nSubject: "+m.sub+"\n\n"+m.body;
    if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function(){$("abMsg").textContent="Copied. Paste it into an email to findiafindiafindia on Gmail.";},function(){$("abMsg").textContent="Could not copy. Please select the text yourself or use the email buttons.";});
    else $("abMsg").textContent="Copy is not available in this browser; please use the email buttons."; });

  /* Verified work email check. The profile link is never in this page; the server returns it only after the right code. */
  (function(){
    var card=$("vfCard"); if(!card) return;
    var url=card.getAttribute("data-url")||"";
    if(!url){ $("vfOn").hidden=true; $("vfOff").hidden=false; return; }
    var msg=$("vfMsg"), busy=false;
    function say(t,bad){ msg.textContent=t; msg.style.color=bad?"var(--bad,#b3261e)":""; }
    function call(o){
      return fetch(url,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(o)})
        .then(function(r){return r.json();});
    }
    function need(id){return ($(id).value||"").trim();}
    $("vfSend").addEventListener("click",function(){
      if(busy) return;
      if(!need("vfName")||!need("vfCo")||!need("vfRole")) return say("Please fill in your name, company and role.",true);
      if(!/[a-z0-9-]+\.[a-z]{2,}/i.test(need("vfWeb"))) return say("Please add your company website, for example www.example.com.",true);
      if(!/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(need("vfEmail"))) return say("Please type one work email address.",true);
      busy=true; say("Sending the code…");
      call({action:"request",name:need("vfName"),company:need("vfCo"),role:need("vfRole"),web:need("vfWeb"),who:$("vfWho").value,email:need("vfEmail"),hp:$("vfHp").value})
        .then(function(r){ busy=false;
          if(r&&r.ok){ $("vfStep2").hidden=false; $("vfCode").focus(); say("A code has been sent to "+need("vfEmail").toLowerCase()+". It is valid for ten minutes. Check your spam folder if it does not arrive."); }
          else say((r&&r.msg)||"That did not work. Please try again later, or use the form below.",true); })
        .catch(function(){ busy=false; say("Could not reach the check. Please try again later, or use the form below.",true); });
    });
    $("vfCheck").addEventListener("click",function(){
      if(busy) return;
      var c=need("vfCode"); if(!/^\d{6}$/.test(c)) return say("The code has six digits.",true);
      busy=true; say("Checking…");
      call({action:"verify",email:need("vfEmail"),code:c})
        .then(function(r){ busy=false;
          if(r&&r.ok){
            $("vfForm").hidden=true; $("vfStep2").hidden=true; msg.textContent=""; $("vfNote").hidden=true;
            if(r.link){ $("vfLink").href=r.link; $("vfOut").hidden=false; }
            else { msg.textContent="Thank you. You are verified. I will share my profile when I reply to you."; }
          } else say((r&&r.msg)||"That code did not work.",true); })
        .catch(function(){ busy=false; say("Could not reach the check. Please try again.",true); });
    });
  })();
})();
