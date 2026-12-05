/* CEYLVARON global interaction + local clock recovery */
(function(){
  'use strict';
  function init(){
    const toggle=document.querySelector('.ceyl-menu-toggle');
    const drawer=document.querySelector('.ceyl-drawer');
    const backdrop=document.querySelector('.ceyl-drawer-backdrop');
    const closeBtn=document.querySelector('.ceyl-drawer-close');
    if(toggle && drawer && backdrop){
      const open=()=>{
        backdrop.hidden=false;
        backdrop.style.display='block';
        requestAnimationFrame(()=>{backdrop.classList.add('open');drawer.classList.add('open');});
        drawer.setAttribute('aria-hidden','false');toggle.setAttribute('aria-expanded','true');
        toggle.setAttribute('aria-label','Close navigation menu');document.body.style.overflow='hidden';
      };
      const close=()=>{
        backdrop.classList.remove('open');drawer.classList.remove('open');
        drawer.setAttribute('aria-hidden','true');toggle.setAttribute('aria-expanded','false');
        toggle.setAttribute('aria-label','Open navigation menu');document.body.style.overflow='';
        window.setTimeout(()=>{backdrop.hidden=true;backdrop.style.display='';},320);
      };
      toggle.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();drawer.classList.contains('open')?close():open();});
      closeBtn?.addEventListener('click',e=>{e.preventDefault();close();});
      backdrop.addEventListener('click',close);
      drawer.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>close()));
      document.addEventListener('keydown',e=>{if(e.key==='Escape'&&drawer.classList.contains('open'))close();});
    }
    // Always show the visitor's device-local date and time on every page.
    let date=document.getElementById('ct-live-date');
    let time=document.getElementById('ct-live-time');
    if(date && time){
      const render=()=>{const now=new Date();
        try{
          date.textContent=new Intl.DateTimeFormat(undefined,{weekday:'short',day:'2-digit',month:'short',year:'numeric'}).format(now);
          time.textContent=new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(now);
        }catch(_){date.textContent=now.toLocaleDateString();time.textContent=now.toLocaleTimeString();}
      };
      render();window.setInterval(render,1000);
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
