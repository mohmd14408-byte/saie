// This source runs in WKWebView, not in the React Native runtime.
export const greenhouse = String.raw`({
  name:'Greenhouse',
  matches:h=>host(h,'greenhouse.io'),
  scope:()=>first(document,'#application-form, #application_form, form#application'),
  label(el){
    const id=el.id.replace(/^candidate_/,'');
    return ({first_name:'First name',last_name:'Last name',email:'Email',phone:'Phone',candidate_location:'City',country:'Country'})[id] ||
      near(el,'.select__container, .field, .input-wrapper','label,.field-label');
  },
  resume:f=>f.matches('#resume, [name="job_application[resume]"]') || !!f.closest('#resume_container'),
  next:s=>action(s,'button[data-testid="next-step"]',/^(continue|next|review application)$/i),
  submit:s=>action(s,'#submit_app, [data-testid="submit-application"]',finalText),
  error:s=>message(s,'#application_errors, .field_with_errors .error, .input-error'),
  confirmed:()=>receipt('#confirmation, #application_confirmation, [data-testid="application-confirmation"]',/application (?:has been )?(?:received|submitted)|thanks for applying|thank you for applying/i)
})`;
