(function(){
  var $=function(i){return document.getElementById(i);};
  var TO=["findiafindiafindia","gm"+"ail.com"].join("@");
  function val(i){return ($(i).value||"").trim();}
  function build(){
    var tp=[].map.call(document.querySelectorAll('input[name=topic]:checked'),function(x){return x.value;});
    var org=val("trOrg"), sub="Complimentary personal finance session"+(org?" for "+org:"");
    var b=["Hello,","","We would like to request a complimentary online personal-finance session.","",
      "Name: "+val("trName"),"Company: "+org,"Role: "+val("trRole"),"Approx. attendees: "+val("trSize"),
      "Topics: "+(tp.length?tp.join("; "):"(to discuss)"),"Preferred dates/time: "+val("trWhen"),"Platform: "+$("trPlat").value,
      "Contact: "+val("trPhone"),"","Notes: "+val("trNote"),"","Thank you."].join("\n");
    return {sub:sub,body:b};
  }
  function ok(){ if(!val("trName")||!val("trOrg")){ $("trMsg").textContent="Please fill in your name and company first."; return false; } $("trMsg").textContent=""; return true; }
  $("trMail").addEventListener("click",function(){ if(!ok()) return; var m=build(); location.href="mailto:"+TO+"?subject="+encodeURIComponent(m.sub)+"&body="+encodeURIComponent(m.body); $("trMsg").textContent="If nothing opened, use “Open in Gmail” or “Copy the request”."; });
  $("trGmail").addEventListener("click",function(){ if(!ok()) return; var m=build(); window.open("https://mail.google.com/mail/?view=cm&fs=1&to="+encodeURIComponent(TO)+"&su="+encodeURIComponent(m.sub)+"&body="+encodeURIComponent(m.body),"_blank","noopener"); });
  $("trCopy").addEventListener("click",function(){ if(!ok()) return; var m=build(), t="To: findiafindiafindia (Gmail)\nSubject: "+m.sub+"\n\n"+m.body;
    if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function(){$("trMsg").textContent="Copied. Paste it into an email to findiafindiafindia on Gmail.";},function(){$("trMsg").textContent="Could not copy. Please select the form details and email us.";});
    else $("trMsg").textContent="Copy is not available in this browser; please use the email buttons."; });
})();
