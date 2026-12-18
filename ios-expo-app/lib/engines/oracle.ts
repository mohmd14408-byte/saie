export const oracle = String.raw`({
  name:'Oracle',
  matches:h=>host(h,'oraclecloud.com'),
  scope:()=>first(document,'.apply-flow, .candidate-application, [data-qa="apply-flow"]'),
  label(el){
    if (el.matches('[autocomplete="country-name"]')) return 'Country';
    return near(el,'.input-row,.apply-flow-input,.oj-form-control','.input-row__label,oj-label,label');
  },
  resume:f=>/resume/i.test(f.id)||!!f.closest('.apply-flow-resume,[data-qa="resume-upload"]'),
  next:s=>action(s,'.apply-flow-navigation button,[data-qa="next"]',/^(next|continue|save and continue|review details|التالي|مراجعة الطلب)$/i),
  submit:s=>action(s,'.apply-flow-navigation button,[data-qa="submit"]',finalText),
  error:s=>message(s,'.oj-message-error,.apply-flow-error,.input-row__error'),
  confirmed:()=>receipt('.apply-flow-confirmation,.application-success,[data-qa="confirmation"]',/application (?:was |has been )?(?:submitted|received)|thank you for applying|تم استلام طلبك/i)
})`;
