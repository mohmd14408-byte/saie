import {bankLookup,writeBank,type BankRow} from '@/db/client';
import {bankKey} from './automation';
import {answerFormQuestionsWithAgent,resolveKnownProfileField,validateAnswer,type FormAgentResult,type FormQuestionField} from './formAgentClient';

type Params=Parameters<typeof answerFormQuestionsWithAgent>[0];
export async function answerWithBank(p:Params, learn:(row:BankRow,id:string)=>void):Promise<FormAgentResult> {
  const saved=new Map<string,FormAgentResult['answers'][number]>();
  const entries=new Map<string,BankRow>();
  const remaining:FormQuestionField[]=[];
  for(const f of p.fields) {
    const key=bankKey(f,p.company,p.jobTitle);
    const local=resolveKnownProfileField(f,p.settings);
    if(key && !local?.canAnswer) {
      const row:BankRow={key,question:f.label,kind:f.kind,choices:JSON.stringify(f.options||[]),
        source:'pending',answer:'',context:JSON.parse(key)[4]?.filter(Boolean).join(' · ')||''};
      entries.set(f.id,row);
      try {
        const cached=bankLookup(key);
        if(cached?.answer && (!local || cached.source==='user')) {
          const a=validateAnswer(f,{canAnswer:true,value:cached.answer});
          if(a.canAnswer && !(f.errorText && cached.source==='groq')) { if(cached.source==='groq') learn(cached,f.id); saved.set(f.id,a); continue; }
        }
      } catch { /* The form still works when storage is unavailable. */ }
    }
    remaining.push(f);
  }
  const result:FormAgentResult=remaining.length?await answerFormQuestionsWithAgent({...p,fields:remaining}):{source:'local',answers:[]};
  for(const a of result.answers) {
    saved.set(a.id,a);
    const row=entries.get(a.id);
    if(!row) continue;
    if(!a.canAnswer) {
      try { writeBank(row); } catch { /* Do not abandon an application for a cache failure. */ }
    } else if(result.learnedIds?.includes(a.id) && !/@|https?:|\d{8}|gsk_/.test(a.value)) {
      learn({...row,source:'groq',answer:a.value},a.id);
    }
  }
  return {...result,answers:p.fields.map(f=>saved.get(f.id)!).filter(Boolean)};
}
