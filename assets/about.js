(function(){
  var $=function(i){return document.getElementById(i);};
  var TO=["findiafindiafindia","gm"+"ail.com"].join("@");
  function val(i){return ($(i).value||"").trim();}
  function build(){
    var co=val("abCo"), sub="Fractional product role"+(co?": "+co:"");
    var b=["Hello,","","I would like to talk about fractional product help.","",
      "Name: "+val("abName"),"Company or product: "+co,"Stage: "+$("abStage").value,
      "What we are building and where we are stuck:",val("abAbout"),"","How to reach me: "+val("abReach"),"","Thank you."].join("\n");
    return {sub:sub,body:b};
  }
  function ok(){ if(!val("abName")||!val("abAbout")){ $("abMsg").textContent="Please fill in your name and a few lines about what you are building."; return false; } $("abMsg").textContent=""; return true; }
  $("abMail").addEventListener("click",function(){ if(!ok()) return; var m=build(); location.href="mailto:"+TO+"?subject="+encodeURIComponent(m.sub)+"&body="+encodeURIComponent(m.body); $("abMsg").textContent="If nothing opened, use \u201COpen in Gmail\u201D or \u201CCopy the message\u201D."; });
  $("abGmail").addEventListener("click",function(){ if(!ok()) return; var m=build(); window.open("https://mail.google.com/mail/?view=cm&fs=1&to="+encodeURIComponent(TO)+"&su="+encodeURIComponent(m.sub)+"&body="+encodeURIComponent(m.body),"_blank","noopener"); $("abMsg").textContent="Gmail opened in a new tab with your message filled in."; });
  $("abCopy").addEventListener("click",function(){ if(!ok()) return; var m=build(), t="To: findiafindiafindia (Gmail)\nSubject: "+m.sub+"\n\n"+m.body;
    if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function(){$("abMsg").textContent="Copied. Paste it into an email to findiafindiafindia on Gmail.";},function(){$("abMsg").textContent="Could not copy. Please select the text yourself or use the email buttons.";});
    else $("abMsg").textContent="Copy is not available in this browser; please use the email buttons."; });
})();
