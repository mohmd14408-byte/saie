export const ashby = String.raw`({
  name:'Ashby',
  matches:h=>host(h,'ashbyhq.com'),
  scope:()=>first(document,'.ashby-job-posting-application-form-container,form.ashby-application-form'),
  label(el){
    const system=el.name||el.id;
    return ({_systemfield_name:'Full name',_systemfield_email:'Email',_systemfield_location:'City',_systemfield_phone:'Phone'})[system] ||
      near(el,'.ashby-application-form-field-entry,.ashby-application-form-question','label,legend');
  },
  resume:f=>f.name==='_systemfield_resume'||f.id==='_systemfield_resume'||!!f.closest('[data-field-type="Resume"]'),
  next:s=>action(s,'button[type="button"]',/^(next section|continue to next step|review application)$/i),
  submit:s=>action(s,'button[type="submit"]',finalText),
  error:s=>message(s,'.ashby-application-form-error,.ashby-application-form-field-error'),
  confirmed:()=>receipt('.ashby-application-form-success,.ashby-job-posting-application-success',/application (?:has been )?(?:submitted|received)|thanks for applying|thank you for applying/i)
})`;
