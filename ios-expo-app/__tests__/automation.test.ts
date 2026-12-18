import {approvedHost,assessJob,bankKey,requirementMismatch,searchTitles} from '../lib/automation';
import {answerWithBank} from '../lib/answerBank';
import {bankLookup,writeBank} from '../db/client';
import {DEFAULT_SETTINGS} from '../lib/settingsStore';
jest.mock('../db/client',()=>({bankLookup:jest.fn(),writeBank:jest.fn()}));
jest.mock('@react-native-async-storage/async-storage',()=>({}));
jest.mock('expo-secure-store',()=>({}));
const f={id:'x',label:'Which software package is your favourite?',kind:'text' as const, required:true};
it('searches once per normalized title',()=>{
  expect(searchTitles('HR Assistant، HR   assistant, مسؤول توظيف\nHR')).toEqual(['HR Assistant','مسؤول توظيف','HR']);
});
it('only sends a CV to an exact approved HTTPS host',()=>{
  const allow='jobs.lever.co، job-boards.greenhouse.io';
  expect(approvedHost('https://jobs.lever.co/example',allow)).toBe(true);
  for(const u of ['http://jobs.lever.co','https://jobs.lever.co.other.com','https://jobs.lever.co@other.com','https://jobs.lever.co:9000']) expect(approvedHost(u,allow)).toBe(false);
});
it('handles minimums without turning preferences or company age into requirements',async()=>{
  for(const l of ['يشترط خبرة ٧ سنوات','Minimum 7+ years experience','Master’s degree required']) expect(requirementMismatch(l,'2')).toBeTruthy();
  for(const l of ['We have 20 years of experience','2–5 years experience','Masters preferred','Bachelor or master required','ماجستير ميزة إضافية']) expect(requirementMismatch(l,'2')).toBe('');
  expect(await assessJob('HR Manager','',DEFAULT_SETTINGS)).toBeTruthy();
  expect(await assessJob('HR Manager','',{...DEFAULT_SETTINGS,smartFilter:false})).toBe('');
});
it('separates employer questions and excludes authentication secrets',()=>{
  expect(bankKey(f,'a','t')).toEqual(bankKey(f,'b','r'));
  const why={...f,label:'Why join our company?'};
  expect(bankKey(why,'a','t')).not.toEqual(bankKey(why,'b','r'));
  expect(bankKey({...f,label:'Verification code'},'a','t')).toBe('');
});
it('records missing questions and reuses a validated Groq answer on a new job',async()=>{
  const orig=global.fetch;
  const mock=jest.fn(async()=>({ok:true,status:200,json:async()=>({choices:[{message:{content:JSON.stringify({answers:[{id:'x',canAnswer:true,value:'Excel'},{id:'y',canAnswer:false,value:'',skipReason:'unknown'}]})}}]})}));
  global.fetch=mock as unknown as typeof fetch;
  try{
    const params={jobTitle:'HR',company:'a',settings:{...DEFAULT_SETTINGS,groqApiKey:'mock'},fields:[f,{...f,id:'y',label:'Which charity do you support?'}]};
    const learn=jest.fn();
    await answerWithBank(params,learn);
    expect(learn).toHaveBeenCalledWith(expect.objectContaining({source:'groq',answer:'Excel'}),'x');
    expect(writeBank).toHaveBeenCalledWith(expect.objectContaining({source:'pending',question:params.fields[1].label}));
    (bankLookup as jest.Mock).mockReturnValue(learn.mock.calls[0][0]);
    const result=await answerWithBank({...params,fields:[f],company:'another'},learn);
    expect(result.source).toBe('local');
    expect(result.answers[0].value).toBe('Excel');
    expect(mock).toHaveBeenCalledTimes(1);
  } finally {global.fetch=orig;}
});
