/* shared by every page: theme toggle for the nav + footer year */
(function(){
  try{var t=localStorage.getItem("findia_theme"); if(t) document.documentElement.dataset.theme=t;}catch(e){}
  var b=document.getElementById("navTheme");
  if(b) b.addEventListener("click",function(){
    var r=document.documentElement, dark=r.dataset.theme?r.dataset.theme==="dark":matchMedia("(prefers-color-scheme: dark)").matches;
    r.dataset.theme=dark?"light":"dark"; try{localStorage.setItem("findia_theme",r.dataset.theme);}catch(e){}
    window.dispatchEvent(new Event("themechange"));
  });
})();
