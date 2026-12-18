export const zoho = String.raw`({
  name:'Zoho',
  matches:h=>['zohorecruit.com','zohorecruit.eu','zohorecruit.in','zohorecruit.com.au'].some(d=>host(h,d)),
  scope:()=>first(document,'#candidateForm,.careers-form,form[name="candidateForm"]'),
  label(el){
    const key=(el.name||el.id||'').toLowerCase().replace(/[_-]/g,'');
    return ({linkedin:'LinkedIn profile URL',linkedinurl:'LinkedIn profile URL',city:'City',country:'Country',mobile:'Mobile number',firstname:'First name',lastname:'Last name'})[key] ||
      near(el,'.form-group,.zpform-field-container','.field-label,label');
  },
  resume:f=>/^(?:resume|resume_attachment|curriculum_vitae)$/i.test(f.name||f.id),
  next:s=>action(s,'.next-button,#nextBtn',/^(next|continue|next page|التالي|متابعة)$/i),
  submit:s=>action(s,'.submit-button,#submitBtn',finalText),
  error:s=>message(s,'.field-error-message,.zpform-error,.form-error'),
  confirmed:()=>receipt('.form-success,#successMessage,.thank-you-message',/application (?:has been )?(?:submitted|received)|thank you for applying|تم استلام الطلب/i)
})`;
