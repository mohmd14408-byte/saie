export const lever = String.raw`({
  name:'Lever',
  matches:h=>host(h,'lever.co'),
  scope:()=>first(document,'form.application-form, #application-form, form[action$="/apply"]'),
  label(el){
    const name=el.name||'';
    if (/^urls\[linkedin\]$/i.test(name)) return 'LinkedIn profile URL';
    return ({name:'Full name',org:'Current company',phone:'Phone',email:'Email',location:'City'})[name] ||
      near(el,'.application-question','.application-label, .text');
  },
  resume:f=>f.name==='resume' || !!f.closest('.resume-upload'),
  next:s=>action(s,'.application-form button, .application-next',/^(next|continue to questions)$/i),
  submit:s=>action(s,'#btn-submit,.application-submit button',/^(submit application|send application|submit my application|submit)$/i),
  error:s=>message(s,'.application-error,.application-question .error,.resume-upload-error'),
  confirmed:()=>receipt('.application-confirmation, .confirmation, .posting-confirmation',/application (?:has been )?(?:sent|submitted|received)|thanks for applying|thank you for applying/i)
})`;
