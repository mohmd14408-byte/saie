import {postingIdentity,parseBoard,readBoard,safeCheckpoint,fingerprint,rankJob} from '../lib/discovery';
import type {AppSettings} from '../lib/settingsStore';
const p={jobTitle:'HR Assistant، أخصائي',city:'الرياض',smartFilter:true,yearsOfExperience:'2',targetCompanies:'Acme'} as AppSettings;
const item={id:'abc',title:'HR Assistant',location:'Riyadh'};
it.each(['https://jobs.lever.co.fake.test/abc','http://jobs.lever.co/site','https://foo@jobs.ashbyhq.com/abc','https://jobs.lever.co/'])('rejects %s',url=>expect(parseBoard(url)).toBeUndefined());
it('maps listed Ashby jobs and does not include hidden or senior posts',()=>{
 const b=parseBoard('https://jobs.ashbyhq.com/acme')!;
 const jobs=readBoard(b,{jobs:[{...item,id:undefined,applyUrl:'https://jobs.ashbyhq.com/acme/abc/apply'},{...item,isListed:false},{...item,descriptionPlain:'Minimum 7 years of experience'}]},p);
 expect(jobs.map(j=>j.jobUrl)).toEqual(['https://jobs.ashbyhq.com/acme/abc/apply']);
 expect(rankJob(jobs[0],p)).toBe(90);
 expect(rankJob(jobs[0],{...p,blockedCompanies:'ACME Ltd'})).toBe(-1);
 expect(fingerprint(jobs[0])).toBe(fingerprint({...jobs[0],company:'Acme Ltd',city:'الرياض'}));
});
it('accepts only matching Greenhouse and Lever roles',()=>{
 const g=parseBoard('https://job-boards.greenhouse.io/team')!;
 const l=parseBoard('https://jobs.lever.co/team')!;
 expect(readBoard(g,{jobs:[{...item,location:{name:'Riyadh, KSA'}}]},p)[0].jobUrl).toBe('https://job-boards.greenhouse.io/team/jobs/abc');
 expect(readBoard(l,[{id:'123',text:'HR Assistant',categories:{location:'Riyadh'}},{...item,location:'Dubai'}],p)[0].jobUrl).toBe('https://jobs.lever.co/team/123/apply');
});
it('does not restore sensitive links',()=>{
 const root='https://jobs.lever.co/team/123/apply';
 expect(safeCheckpoint(root)).toBe(root);
 for(const url of [root+'?token=test',root+'#otp','https://jobs.lever.co/team/verify','https://example.com/team/123']) expect(safeCheckpoint(url)).toBe('');
});

it('matches tracked links and application routes without using tokens as identifiers',()=>{
  const job='https://jobs.lever.co/Team/abcd-1234';
  expect(postingIdentity(job+'?src=linkedin')).toBe(postingIdentity(job+'/apply'));
  expect(postingIdentity('https://job-boards.greenhouse.io/team/jobs/12345678?ref=foo')).toBe('greenhouse:team:12345678');
  expect(postingIdentity('https://jobs.lever.co/Team/account')).toBe('');
});
