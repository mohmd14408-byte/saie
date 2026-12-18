export const workable = String.raw`({
  name:'Workable',
  matches:h=>host(h,'workable.com'),
  scope:()=>first(document,'[data-ui="application-form"],form[data-ui="application"]'),
  label(el){
    const key=(el.getAttribute('data-ui')||'').replace(/-input$/,'');
    return ({firstname:'First name',lastname:'Last name',linkedin:'LinkedIn profile URL',address:'Address',phone:'Phone',email:'Email'})[key] ||
      near(el,'[data-ui="question"],[data-ui="field"]','[data-ui="label"],label');
  },
  resume:f=>f.name==='resume'||!!f.closest('[data-ui="resume"],[data-ui="resume-upload"]'),
  next:s=>action(s,'[data-ui="next-step"],[data-ui="continue"]',/^(next|continue|review your application|التالي)$/i),
  submit:s=>action(s,'[data-ui="submit-application"]',finalText),
  error:s=>message(s,'[data-ui="field-error"],[data-ui="form-error"]'),
  confirmed:()=>receipt('[data-ui="application-success"],[data-ui="thank-you"]',/application (?:has been )?(?:submitted|received)|thanks for applying|thank you for applying/i)
})`;
