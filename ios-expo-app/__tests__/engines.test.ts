import {ENGINE_RUNTIME} from '../lib/engines';
import {buildAutoFillExternalCareerScript,buildConfirmSubmittedScript,buildProcessCurrentJobScript} from '../lib/linkedinApplyScript';

const load=new Function('location','document',ENGINE_RUNTIME+';return engine;');
describe('external application engines',()=>{
  it.each([
    ['job-boards.greenhouse.io','Greenhouse'],['jobs.eu.lever.co','Lever'],
    ['tenant.wd5.myworkdayjobs.com','Workday'],['careers.zohorecruit.eu','Zoho'],
    ['careers.oraclecloud.com','Oracle'],['apply.workable.com','Workable'],
    ['jobs.ashbyhq.com','Ashby'],['jobs.lever.co.example.org','Generic'],
    ['notgreenhouse.io','Generic'],['unrelated.test','Generic']
  ])('routes %s', (hostname,expected)=>{
    const adapter=load({hostname},{});
    expect(adapter.name).toBe(expected);
    for(const hook of ['scope','label','resume','next','submit','error','confirmed']) expect(typeof adapter[hook]).toBe('function');
  });
  it('maps distinct field metadata without crossing hosts',()=>{
    const lever=load({hostname:'jobs.lever.co'},{});
    const ashby=load({hostname:'jobs.ashbyhq.com'},{});
    expect(lever.label({name:'urls[LinkedIn]'})).toBe('LinkedIn profile URL');
    expect(ashby.label({name:'_systemfield_location'})).toBe('City');
    expect(lever.resume({name:'resume'})).toBe(true);
    expect(lever.resume({name:'coverLetter',closest:()=>null})).toBe(false);
  });
  it('keeps platform logic outside LinkedIn Easy Apply and checks redirected pages without clicking',()=>{
    const opts={runId:'test',dryRun:true,aiFormAgentEnabled:true,excludedKeywords:[]};
    expect(buildProcessCurrentJobScript(opts)).not.toContain('engine.scope()');
    const script=buildAutoFillExternalCareerScript(opts);
    expect(script).toContain('engine.next(scope)');
    const confirm=buildConfirmSubmittedScript('test');
    expect(confirm).toContain('engine.confirmed()');
    expect(confirm).not.toContain('humanTap(');
    expect(()=>new Function(script)).not.toThrow();
  });
});
