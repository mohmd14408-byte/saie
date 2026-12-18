import {greenhouse} from './greenhouse';
import {lever} from './lever';
import {workday} from './workday';
import {zoho} from './zoho';
import {oracle} from './oracle';
import {workable} from './workable';
import {ashby} from './ashby';

// Use static source strings so Metro/Hermes never has to serialize native functions.
// The common driver retains the only click, upload and submission boundaries.
export const ENGINE_RUNTIME = String.raw`
var engine=(function(){
  const host=(h,d)=>h===d||h.endsWith('.'+d);
  const visible=n=>n && n.getClientRects().length && getComputedStyle(n).visibility!=='hidden' && !n.closest('[hidden],[inert],[aria-hidden="true"]');
  const first=(root,sel)=>Array.from(root.querySelectorAll(sel)).find(visible);
  const near=(el,group,sel)=>{
    const parent=el.closest(group);
    if(!parent||parent.querySelectorAll('input:not([type="hidden"]),textarea,select').length!==1) return '';
    return (parent.querySelector(sel)?.innerText||'').trim().slice(0,160);
  };
  const finalText=/^(?:submit|submit (?:my )?application|send application|complete application|إرسال الطلب|تقديم الطلب|تقديم الاستمارة)$/i;
  const action=(root,sel,re)=>Array.from(root.querySelectorAll(sel)).find(el=>{
    if(!visible(el)||!el.matches('button,input[type="submit"],input[type="button"],[role="button"]')||
      el.disabled||el.matches(':disabled,[aria-disabled="true"]')||el.closest('nav,[role="navigation"]'))return false;
    const label=(el.innerText||el.value||el.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ');
    const aria=el.getAttribute('aria-label')||'';
    return !/resend|sign in|login|with linkedin|with google|إعادة إرسال/i.test(aria) &&
      !(re!==finalText && finalText.test(aria)) && re.test(label);
  });
  const message=(s,sel)=>(first(s,sel)?.innerText||'').trim().slice(0,160);
  const receipt=(sel,re)=>!!document.querySelectorAll && re.test(message(document,sel));
  const engines=[${[greenhouse,lever,workday,zoho,oracle,workable,ashby].join(',\n')}];
  return engines.find(e=>e.matches(String(location.hostname||'').toLowerCase())) ||
    {name:'Generic',scope:()=>null,label:()=>'',resume:()=>false,next:()=>null,submit:()=>null,error:()=>'',confirmed:()=>false};
})();
`;
