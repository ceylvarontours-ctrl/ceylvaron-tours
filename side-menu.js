(function(){
 if(document.querySelector('.ct-side-drawer'))return;
 const toggle=document.createElement('button');toggle.className='ct-side-toggle';toggle.type='button';toggle.setAttribute('aria-label','Open navigation menu');toggle.setAttribute('aria-expanded','false');toggle.innerHTML='<span class="ct-side-toggle-lines" aria-hidden="true"><i></i><i></i><i></i></span><span class="ct-side-toggle-label">MENU</span>';
 const scrim=document.createElement('div');scrim.className='ct-side-scrim';scrim.setAttribute('aria-hidden','true');
 const drawer=document.createElement('aside');drawer.className='ct-side-drawer';drawer.setAttribute('aria-label','Main navigation');drawer.setAttribute('aria-hidden','true');
 drawer.innerHTML='<div class="ct-side-head"><div class="ct-side-brand">CEYLVARON<small>TOURS · SRI LANKA</small></div><button class="ct-side-close" type="button" aria-label="Close navigation menu">×</button></div><nav class="ct-side-links"><a href="/tour-packages.html">TOUR PACKAGES <span>↗</span></a><a href="/wild-life-safari.html">WILD LIFE SAFARI <span>↗</span></a><a href="/gallery.html">GALLERY <span>↗</span></a><a href="/contact.html">CONTACT US <span>↗</span></a></nav><div class="ct-side-foot">DISCOVER SRI LANKA<br>BEYOND EXPECTATIONS</div>';
 document.body.append(toggle,scrim,drawer);
 const close=()=>{document.body.classList.remove('ct-side-open');toggle.setAttribute('aria-expanded','false');drawer.setAttribute('aria-hidden','true');toggle.setAttribute('aria-label','Open navigation menu');};
 const open=()=>{document.body.classList.add('ct-side-open');toggle.setAttribute('aria-expanded','true');drawer.setAttribute('aria-hidden','false');toggle.setAttribute('aria-label','Close navigation menu');};
 toggle.addEventListener('click',()=>document.body.classList.contains('ct-side-open')?close():open());
 drawer.querySelector('.ct-side-close').addEventListener('click',close);scrim.addEventListener('click',close);
 drawer.querySelectorAll('a').forEach(a=>a.addEventListener('click',close));document.addEventListener('keydown',e=>{if(e.key==='Escape')close();});
})();
