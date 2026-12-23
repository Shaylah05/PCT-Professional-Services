// A user action copies only the public office number. No message, case data or consent.
(function(){
  'use strict';
  const contact=document.querySelector('[data-pct-portal-contact]');
  if(contact){
    let preference;
    try{preference=sessionStorage.getItem('pctIntakeLanguageV1');}catch(e){}
    const es=preference==='es'||(!preference&&/^es\b/i.test(navigator.language));
    contact.dataset.officeLanguage=es?'es':'en';
  }
  for(const button of document.querySelectorAll('[data-pct-copy-office]')){
    button.addEventListener('click',async function(){
      const status=button.parentElement.querySelector('[role="status"]');
      const es=contact?contact.dataset.officeLanguage==='es':document.documentElement.lang==='es';
      try{
        await navigator.clipboard.writeText('(943) 271-7169');
        status.textContent=es?'Número copiado':'Number copied';
      }catch(_){
        status.textContent=es?'Copia el número manualmente.':'Please copy the number manually.';
      }
      window.setTimeout(()=>{status.textContent='';},3500);
    });
  }
})();
