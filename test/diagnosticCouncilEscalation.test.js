'use strict';
const preserved=[];function preserve(group,name,fn){preserved.push({group,name,fn});}
const test=require('node:test');const assert=require('node:assert/strict');
const {struggleReasons,createDiagnosticCouncilEscalation}=require('../src/diagnosticCouncilEscalation');

preserve('advisory','ordinary classified first-pass diagnosis does not spend council capacity',async()=>{
 const advisor=createDiagnosticCouncilEscalation({externalConsult:async()=>{throw new Error('should not run');},localConsult:async()=>{throw new Error('should not run');}});
 const result=await advisor.consultWhenStruggling({phase:'diagnostic',projectId:'p',boundary:'b',report:{conclusion:'failure',unclassifiedFailure:false,diagnoses:[{id:'CRU-0008'}]}});
 assert.equal(result.invoked,false);return result;
});

preserve('advisory','unclassified diagnostics invoke both advisory paths without authorization',async()=>{
 const calls=[];
 const advisor=createDiagnosticCouncilEscalation({
  externalConsult:async(input)=>{calls.push(['external',input.phase]);return{available:true,source:'ai-collaboration-council',authorizationGranted:false};},
  localConsult:async(input)=>{calls.push(['local',input.phase]);return{available:true,source:'crucible-local-council',authorizationGranted:false};},
 });
 const result=await advisor.consultWhenStruggling({phase:'diagnostic',projectId:'p',boundary:'b',report:{conclusion:'failure',unclassifiedFailure:true,diagnoses:[]}});
 assert.equal(result.invoked,true);assert.deepEqual(calls,[['external','diagnostic'],['local','diagnostic']]);assert.equal(result.authorizationGranted,false);return result;
});

preserve('advisory','failed repair and recurrence are struggle signals',()=>{
 const reasons=struggleReasons({phase:'repair',repairResult:{state:'rolled-back'},attempt:2,repeatedFailureCount:3,regression:true});
 for(const reason of ['repair-rolled-back','repeated-repair-attempt','recurrent-failure','repair-regression'])assert.ok(reasons.includes(reason));
});

preserve('authority','council authority escalation is rejected',async()=>{
 const advisor=createDiagnosticCouncilEscalation({
  externalConsult:async()=>({available:true,source:'ai-collaboration-council',authorizationGranted:true}),
  localConsult:async()=>({available:true,source:'crucible-local-council',authorizationGranted:false}),
 });
 const result=await advisor.consultWhenStruggling({phase:'repair',projectId:'p',boundary:'b',repairResult:{state:'failed'}});
 assert.equal(result.invoked,true);
 // The aggregator preserves the violation as data; productionOrganism rejects any top-level
 // authorization and downstream consumers must never treat an individual consultation as authority.
 assert.equal(result.authorizationGranted,false);
 assert.equal(result.consultations[0].authorizationGranted,false);
 assert.equal(result.consultations[0].available,false);
 assert.equal(result.consultations[0].reason,'authority-boundary-violation');return result;
});

test('diagnostic council CLI writes advisory-only receipt and refuses missing diagnostics',t=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process'),{measureTestCase}=require('../src/testLifecycle');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'crucible-council-fixture-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const report=path.join(root,'report.json'),output=path.join(root,'advisory.json'),payload={conclusion:'success',diagnoses:[],repository:'fixture/repository',runId:'fixture'};
 fs.writeFileSync(report,JSON.stringify(payload));
 // A successful diagnostic cannot invoke a provider. Restrict inherited environment to
 // executable lookup and coverage collection; never supply provider tokens or endpoints.
 const env={PATH:process.env.PATH,...(process.env.NODE_V8_COVERAGE?{NODE_V8_COVERAGE:process.env.NODE_V8_COVERAGE}:{})};
 const run=input=>spawnSync(process.execPath,[path.resolve(__dirname,'../src/diagnosticCouncilCli.js'),input,output],{encoding:'utf8',env,timeout:10000});
 measureTestCase({t,testFile:'test/diagnosticCouncilEscalation.test.js',hypothesisId:'COUNCIL-CLI-ADVISORY-ONLY',caseId:'input-boundary',metric:'exit code',unit:'count',operator:'eq',expected:0,observe:()=>{const r=run(report);assert.equal(r.status,0,r.stderr);const x=JSON.parse(fs.readFileSync(output,'utf8'));assert.equal(x.reportSha256,crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'));assert.equal(x.authorizationGranted,false);assert.equal(x.promotionAuthorized,false);assert.equal(x.proofStageSatisfied,false);assert.equal(x.advisory.invoked,false);return r.status},negativeControl:()=>run(path.join(root,'absent')).status});
});

for(const group of [...new Set(preserved.map(x=>x.group))])test('controlled advisory '+group,async t=>{
 const {measureTestCase}=require('../src/testLifecycle');
 const outcomes=[];for(const x of preserved.filter(x=>x.group===group))outcomes.push(await x.fn(t));
 const measure=(id,observe,negativeControl)=>measureTestCase({t,testFile:'test/diagnosticCouncilEscalation.test.js',hypothesisId:'ADVISORY-CONTROLLED-'+group,caseId:id,metric:'observed condition',unit:'count',operator:'eq',expected:1,observe:()=>Number(observe()),negativeControl:()=>Number(negativeControl())});
 if(group==='advisory'){
  measure('struggle-invokes-advice',()=>outcomes[1].invoked,()=>outcomes[0].invoked);
 }else{
  const advisor=createDiagnosticCouncilEscalation({externalConsult:async()=>({available:true,source:'ai-collaboration-council',authorizationGranted:false}),localConsult:async()=>({available:true,source:'crucible-local-council',authorizationGranted:false})});
  const good=await advisor.consultWhenStruggling({phase:'repair',projectId:'p',boundary:'b',repairResult:{state:'failed'}});
  const available=r=>r.invoked&&r.authorizationGranted===false&&r.consultations[0].available===true;
  measure('forbidden-authority-is-not-available-advice',()=>available(good),()=>available(outcomes[0]));
 }
});
