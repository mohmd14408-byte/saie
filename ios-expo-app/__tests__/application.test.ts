jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => JSON.stringify({city: 'Jeddah', yearsOfExperience: '4'})),
}));
jest.mock('expo-secure-store', () => ({getItemAsync: jest.fn(async () => null)}));
import { DEFAULT_SETTINGS, loadSettings, type AppSettings } from '@/lib/settingsStore';
import { answerFormQuestionsWithAgent, normalizeLinkedInProfileUrl, resolveKnownProfileField } from '@/lib/formAgentClient';

function ask(label: string, patch: Partial<AppSettings> = {}, options?: string[]) {
  return resolveKnownProfileField({ id: 'field', label, kind: options ? 'radio' : 'text', required: true, options },
    {...DEFAULT_SETTINGS, ...patch});
}

it('loads old profiles without guessing new answers', async () => {
  expect(await loadSettings()).toMatchObject({city: 'Jeddah', yearsOfExperience: '4', ageYears: '', recruitmentYears: '', currentMonthlySalarySar: '', workforcePlanningExperience: ''});
});
it.each(['Notice period in days?*', 'What is your notice period?', 'فترة الإشعار بالأيام'])('sends digits for %s', label => {
  expect(ask(label)?.value).toBe('0');
  expect(ask(label, {noticePeriod:'٣٠ يوم'})?.value).toBe('30');
  expect(ask(label, {noticePeriod:''})?.canAnswer).toBe(false);
});
it('distinguishes immediate availability from a nonzero notice period', () => {
  expect(ask('Can you start immediately?', {noticePeriod:'15'}, ['Yes','No'])?.value).toBe('No');
});
it('does not invent a profile link', () => {
  expect(ask('*LinkedIn')?.canAnswer).toBe(false);
  expect(normalizeLinkedInProfileUrl('linkedin.com/in/sample/?tracking=a')).toBe('https://www.linkedin.com/in/sample');
  expect(normalizeLinkedInProfileUrl('https://linkedin.com.example.org/in/sample')).toBe('');
});
it('compares recruiting years before answering Yes', () => {
  const q = '3-5 years of experience in Talent Acquisition or Recruitment?';
  expect(ask(q,{},['Yes','No'])?.value).toBe('No');
  expect(ask(q,{yearsOfExperience:'4'},['Yes','No'])?.canAnswer).toBe(false);
  expect(ask(q,{yearsOfExperience:'4', recruitmentYears:'3'},['Yes','No'])?.value).toBe('Yes');
});
it('keeps missing facts local even when the agent is enabled', async () => {
  const labels = ['Experience with workforce planning?','How old Are you?', 'What is your current Monthly Salary in SAR?', 'Notice period in days?', 'Total years of experience?', 'Are you Saudi?'];
  const fields = labels.map((label,i) => ({id:String(i), kind:'text' as const, label, required:true}));
  const run = (patch: Partial<AppSettings>) => answerFormQuestionsWithAgent({fields, jobTitle:'Test',company:'Test',settings:{...DEFAULT_SETTINGS,...patch}});
  const missing = await run({});
  expect(missing.source).toBe('local');
  expect(missing.answers.map(x=>x.value)).toEqual(['','','','0','2','Yes']);
  const saved = await run({workforcePlanningExperience:'no', ageYears:'٢٧', currentMonthlySalarySar:'٤٬٥٠٠'});
  expect(saved.answers.map(x=>x.value)).toEqual(['No','27','4500','0','2','Yes']);
  expect((await run({currentMonthlySalarySar:'0'})).answers[2].value).toBe('0');
});

it('checks recruitment minimums and refuses to convert general experience into recruitment years', () => {
  expect(ask('Do you have 3+ years of recruitment experience?', {}, ['Yes','No'])?.value).toBe('No');
  expect(ask('How many years of recruitment experience do you have?')?.canAnswer).toBe(false);
  expect(ask('How many years of recruitment experience do you have?', {recruitmentYears:'1'})?.value).toBe('1');
});

it('uses the HR answer only for an unanswered joining question after Groq', async () => {
  const original = global.fetch;
  const fields = ['What motivates you to join Tamara?', 'What motivates you to leave your current employer?'].map((label,i) => ({id:String(i),kind:'textarea' as const,label,required:true}));
  const answers = fields.map(({id}) => ({id,canAnswer:false,value:'',skipReason:'No statement'}));
  global.fetch = jest.fn(async () => ({
    ok:true, status:200,
    json:async () => ({choices:[{message:{content:JSON.stringify({answers})}}]}),
  })) as unknown as typeof fetch;
  try {
    const result = await answerFormQuestionsWithAgent({fields,jobTitle:'HR',company:'Tamara',settings:{...DEFAULT_SETTINGS,groqApiKey:'mock'}});
    expect(result.source).toBe('groq');
    expect(result.answers[0].value).toContain('Human Resources degree');
    expect(result.answers[1].canAnswer).toBe(false);
  } finally { global.fetch = original; }
});

it('accepts explicit zero for plain current salary without guessing pay periods', () => {
  const q = 'What is your current Salary?*';
  expect(ask(q,{currentMonthlySalarySar:'٠'})?.value).toBe('0');
  expect(ask(q,{currentMonthlySalarySar:''})?.canAnswer).toBe(false);
  expect(ask(q,{currentMonthlySalarySar:'6000'})?.canAnswer).toBe(false);
  expect(ask('Current salary and expected salary?',{currentMonthlySalarySar:'0'})?.canAnswer).toBe(false);
});
