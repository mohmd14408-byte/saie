import type {AppSettings} from './settingsStore';
import type {DiscoveredJob} from './linkedinApplyScript';
import {searchTitles,requirementMismatch} from './automation';

const sources = {
  greenhouse:['job-boards.greenhouse.io','boards.greenhouse.io'],
  lever:['jobs.lever.co','jobs.eu.lever.co'],
  ashby:['jobs.ashbyhq.com']
};
type Source=keyof typeof sources;
export function parseBoard(raw:string) {
  try {
    const u=new URL(raw.trim());
    const source=(Object.keys(sources) as Source[]).find(k=>sources[k].includes(u.hostname));
    const slug=u.pathname.split('/')[1];
    if (!source || u.protocol!=='https:' || u.username || u.password || u.port || !/^[a-z0-9_-]{1,90}$/i.test(slug)) return;
    const endpoint=source==='greenhouse'?'https://boards-api.greenhouse.io/v1/boards/'+slug+'/jobs?content=true':
      source==='ashby'?'https://api.ashbyhq.com/posting-api/job-board/'+slug:
      'https://api.'+(u.hostname==='jobs.eu.lever.co'?'eu.':'')+'lever.co/v0/postings/'+slug+'?mode=json';
    return {source,slug,endpoint,host:u.hostname};
  } catch {return;}
}
export const norm=(v:string)=>String(v||'').normalize('NFKC').toLowerCase().replace(/[أإآ]/g,'ا').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function companyKey(v:string) {
  const key=norm(v).replace(/^(?:شركة|مؤسسة) /,'').replace(/ (?:llc|inc|ltd|limited|المحدودة)$/,'').trim();
  return /^(?:شركة على لنكد ان|confidential|unknown|غير محدد)$/.test(norm(v))?'':key;
}
export function fingerprint(j:Pick<DiscoveredJob,'company'|'title'|'city'>) {
  const co=companyKey(j.company);
  return co && norm(j.title) ? [co,norm(j.title),cityKey(j.city)].join('|'):'';
}
function cityKey(v:string) {
  const t=norm(v);
  if (/الرياض|\briyadh\b/.test(t)) return 'riyadh';
  if (/جدة|جده|\bjeddah\b/.test(t)) return 'jeddah';
  if (/الدمام|\bdammam\b/.test(t)) return 'dammam';
  return t;
}
export function titleMatch(title:string,titles:string[]) {
  const t=' '+norm(title)+' ';
  return titles.some(a=>norm(a) && t.includes(' '+norm(a)+' '));
}
export function rankJob(j:DiscoveredJob,p:AppSettings) {
  const company=companyKey(j.company);
  const blocked=searchTitles(p.blockedCompanies||'').some(v=>company && companyKey(v)===company);
  if (blocked) return -1;
  const target=searchTitles(p.targetCompanies||'').some(v=>company && companyKey(v)===company);
  const match=titleMatch(j.title,searchTitles(p.jobTitle));
  const city=cityKey(j.city);
  const fresh=j.published && Date.now()-j.published<7*86400000 && Date.now()>=j.published;
  return (target?30:0)+(match?40:0)+(city && city===cityKey(p.city)?20:0)+(fresh?10:0);
}
type Board=NonNullable<ReturnType<typeof parseBoard>>;
export function readBoard(b:Board,body:any,p:AppSettings):DiscoveredJob[] {
  const rows=b.source==='lever'?body:body?.jobs;
  const titles=searchTitles(p.jobTitle);
  if (!Array.isArray(rows)) throw Error('invalid feed');
  const jobs:DiscoveredJob[]=[];
  for (const r of rows) {
    if (!r || r.isListed===false) continue;
    const title=String(r.title||r.text||'').trim();
    const city=String(r.location?.name||r.categories?.location||r.location||'').trim();
    if (!titleMatch(title,titles) || !cityKey(city) || cityKey(city)!==cityKey(p.city)) continue;
    const desc=String(r.descriptionPlain||r.descriptionPlainText||r.content||'').replace(/&lt;.*?&gt;|<[^>]*>/g,' ').replace(/\s+/g,' ');
    if (p.smartFilter && requirementMismatch(desc,p.yearsOfExperience)) continue;
    const id=String((b.source==='ashby' ? String(r.applyUrl||'').split('/')[4] : '')||r.id||'');
    if (!/^[a-z0-9_-]{1,120}$/i.test(id)) continue;
    const path='/'+b.slug+(b.source==='greenhouse'?'/jobs/':'/')+id;
    const jobUrl='https://'+b.host+path+(b.source==='greenhouse'?'':'/apply');
    jobs.push({jobExternalId:b.source+':'+b.slug+':'+id,company:b.slug,title,city,jobUrl,
      published:Date.parse(r.publishedAt||'')||undefined});
  }
  return jobs;
}
export async function discover(p:AppSettings,stop:()=>boolean) {
  const jobs:DiscoveredJob[]=[];
  let errors=0;
  const seen=new Set<string>();
  for (const input of (p.boardUrls||'').split(/[,،\s]+/)) {
    const b=parseBoard(input);
    if (!b || seen.has(b.endpoint)) continue;
    if (stop() || seen.size>=20) break;
    seen.add(b.endpoint);
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),8000);
    try {
      const response=await fetch(b.endpoint,{signal:controller.signal,credentials:'omit'});
      if(!response.ok) throw Error('board');
      jobs.push(...readBoard(b,await response.json(),p));
    } catch {errors++;}
    finally {clearTimeout(timer);}
  }
  return {jobs,errors};
}

export function safeCheckpoint(raw:string) {
  try {
    const u=new URL(raw);
    if (u.protocol!=='https:' || u.search || u.hash || u.username || u.password || u.port) return '';
    const board=parseBoard(raw);
    if (!board || !/^\/[\w-]+\/(?:jobs\/)?[\w-]+(?:\/apply)?\/?$/.test(u.pathname)) return '';
    if (/\/(?:login|verify|confirm|submit|otp|auth|token)\b/i.test(u.pathname)) return '';
    return u.href;
  } catch {return '';}
}

// Link a LinkedIn handoff to the same posting found through an official board.
export function postingIdentity(raw:string) {
  const board=parseBoard(raw);
  if(!board) return '';
  const parts=new URL(raw).pathname.split('/').filter(Boolean);
  const id=parts[board.source==='greenhouse'?2:1];
  if(board.source==='greenhouse' && (parts[1]!=='jobs'||!/^\d+$/.test(id))) return '';
  if(!id || !/^[a-z0-9_-]{6,120}$/i.test(id) || /^(?:application|register|confirm|verify|careers|candidate|login|account)$/i.test(id)) return '';
  return board.source+':'+board.slug+':'+id;
}
