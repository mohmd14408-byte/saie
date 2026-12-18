export const workday = String.raw`({
  name:'Workday',
  matches:h=>host(h,'myworkdayjobs.com')||host(h,'myworkdaysite.com'),
  scope:()=>first(document,'[data-automation-id="applicationForm"],[data-automation-id="jobApplicationPage"]'),
  label(el){
    const group=el.closest('[data-automation-id^="formField-"]');
    const key=(group?.getAttribute('data-automation-id')||'').slice(10);
    return ({legalName_firstName:'First name',legalName_lastName:'Last name',phoneNumber:'Phone',addressSection_city:'City',country:'Country'})[key] ||
      near(el,'[data-automation-id^="formField-"]','label,legend');
  },
  resume:f=>!!f.closest('[data-automation-id="resumeSection"],[data-automation-id="resumeUpload"]'),
  next:s=>action(s,'[data-automation-id="bottom-navigation-next-button"]',/^(next|save (?:and|&) continue|review|حفظ ومتابعة|التالي)$/i),
  // Workday reuses one navigation control for review and submission.
  submit:s=>action(s,'[data-automation-id="bottom-navigation-next-button"],[data-automation-id="submitButton"]',finalText),
  error:s=>message(s,'[data-automation-id="errorMessage"],[data-automation-id="errorSummary"]'),
  confirmed:()=>receipt('[data-automation-id="applicationConfirmation"], [data-automation-id="thankYouPage"]',/application (?:was |has been )?(?:successfully )?(?:submitted|received)|thank you for applying|تم تقديم طلبك/i)
})`;
