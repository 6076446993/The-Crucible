'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {validateWorkLedger,validateHandoffPlan}=require('../src/handoffPolicy');
const {validateTransition,workDigest,reconcileCoverage,checkPlanClosure,currentReceiptVerified}=require('../src/continuityAudit');
const {oldestRelevantWork,assertMutationAllowed}=require('../src/aiHandoffContinuation');
const now=Date.parse('2026-12-28T08:40:00Z');
const origin={key:'plan:original/item-A',revision:'revision-1',locator:'private-plan:synthetic'};
const old={id:'A',deliverable:'Preserve original',owner:'original-owner',nextAction:'verify',evidence:'original evidence',status:'pending',originatedAt:'2026-10-01',observedAt:'2026-12-26T08:00:00Z',maxEvidenceAgeHours:24,freshness:'historical',sourceLinks:[origin]};
const ledger=(...items)=>({schemaVersion:1,items});
const base=ledger(old);
const verify=(current,options={})=>validateWorkLedger(current,base,now,options);
const updated=(patch={})=>({...old,...patch});
const authenticInventory={sourceRef:'canonical intake',revision:'inventory revision',receiptRef:'independent inventory proof',entries:[{...origin,workId:'A'}]};
function acceptedTransition(patch={}) {
 const a=updated({observedAt:new Date(now).toISOString(),freshness:'current',status:'in-progress',evidence:'actual trace',priorEvidence:[{at:old.observedAt,evidence:old.evidence}],...patch});
 a.continuityReceipt={id:'receipt-A',workId:a.id,beforeDigest:workDigest(old),afterDigest:workDigest(a),status:a.status,evidenceRef:'private:run-A',verifierRef:'independent:test-fixture',issuedAt:new Date(now).toISOString(),execution:{attemptId:'attempt-A',runId:'run-A',claimTaskId:'claim-A',operation:'registered recovery operations',actor:{provider:'openai',agent:'synthetic-owner'},sourceRevision:'a'.repeat(40),paths:['src/a.js']}};
 return a;
}
// Fixture verifier simulates an already authenticated external verdict. It is not a signer,
// not part of repository configuration and cannot be used as live proof.
const trustedFixture=(r,{after})=>r.id==='receipt-A'&&r.workId===after.id&&r.evidenceRef==='private:run-A'&&r.verifierRef==='independent:test-fixture';
const inventoryVerifier=i=>i.receiptRef==='independent inventory proof';
// Each control calls the actual decision function, not an assertion-count proxy.
// Distinct original protections remain, grouped by the same acceptance boundary.
const {measureTestCase}=require('../src/testLifecycle');
const measure=(t,caseId,observe,negativeControl,hypothesisId='CONTINUITY-ENFORCEMENT')=>measureTestCase({t,testFile:'test/continuityEnforcement.test.js',hypothesisId,caseId,metric:'decision accepted',unit:'count',operator:'eq',expected:1,observe:()=>Number(observe()),negativeControl:()=>Number(negativeControl())});
const valid=()=>verify(base).ok;
const trusted=()=>verify(ledger(acceptedTransition()),{verifyReceipt:trustedFixture}).ok;
test('historical ledger integrity rejects eight distinct unauthorized changes',t=>{
 for(const [caseId,patch] of Object.entries({
  'deliverable-rewrite':{deliverable:'New meaning'},'owner-reassignment':{owner:'other'},'age-reset':{originatedAt:'2026-12-28'},
  'fabricated-verification':{status:'verified',verification:'looks done'},'arbitrary-rejection':{status:'rejected',reason:'ignore'},
  'hidden-scope':{relevant:false},'clock-refresh':{observedAt:new Date(now).toISOString(),freshness:'current'},'unbound-in-progress':{status:'in-progress'}
 }))measure(t,caseId,valid,()=>verify(ledger(updated(patch))).ok);
});
test('new work requires original source, age, and non-execution registration',t=>{
 const r={...old,id:'B',sourceLinks:[{...origin,key:'plan:original/item-B'}]};
 const v=()=>verify(ledger(old,r)).ok;
 measure(t,'missing-source-age',v,()=>verify(ledger(old,{...r,originatedAt:undefined,sourceLinks:undefined})).ok);
 measure(t,'missing-source',v,()=>verify(ledger(old,{...r,sourceLinks:undefined})).ok);
 measure(t,'missing-age',v,()=>verify(ledger(old,{...r,originatedAt:undefined})).ok);
 measure(t,'unbound-new-execution',v,()=>verify(ledger(old,{...r,status:'in-progress'})).ok);
});
test('receipt verification requires an affirmative, authentic verifier and exact binding',t=>{
 const r=acceptedTransition();
 for(const [caseId,options] of [['absent-verifier',{}],['nonboolean-verifier',{verifyReceipt:()=>({ok:true})}],['unavailable-verifier',{verifyReceipt:()=>{throw Error('unavailable')}}],['declined-verifier',{verifyReceipt:()=>false}]])
  measure(t,caseId,trusted,()=>verify(ledger(r),options).ok);
 measure(t,'altered-deliverable',trusted,()=>verify(ledger({...r,deliverable:'altered'}),{verifyReceipt:trustedFixture}).ok);
 measure(t,'different-item',()=>currentReceiptVerified(r,trustedFixture,now),()=>currentReceiptVerified({...r,id:'B'},trustedFixture,now));
 measure(t,'stale-receipt',()=>currentReceiptVerified(r,trustedFixture,now,{requireFresh:true}),()=>currentReceiptVerified(r,trustedFixture,now+25*3600000,{requireFresh:true}));
});
test('evidence history is append-only and preserves original source links',t=>{
 const append=()=>verify(ledger(updated({evidence:'changed',priorEvidence:[{at:old.observedAt,evidence:old.evidence}]}))).ok;
 measure(t,'older-evidence',valid,()=>verify(ledger(updated({observedAt:'2026-10-01'}))).ok);
 measure(t,'silent-evidence-overwrite',append,()=>verify(ledger(updated({evidence:'changed'}))).ok);
 measure(t,'removed-source-link',valid,()=>verify(ledger(updated({sourceLinks:undefined}))).ok);
 measure(t,'rewritten-source-link',valid,()=>verify(ledger(updated({sourceLinks:[{...origin,revision:'replacement'}]}))).ok);
 measure(t,'duplicate-source-link',valid,()=>verify(ledger(old,{...old,id:'B'})).ok);
 const r=acceptedTransition();
 measure(t,'erased-prior-evidence',()=>validateWorkLedger(ledger(r),ledger(r),now).ok,()=>validateWorkLedger(ledger({...r,priorEvidence:[]}),ledger(r),now).ok);
 measure(t,'erased-prior-receipt',()=>validateWorkLedger(ledger(r),ledger(r),now).ok,()=>validateWorkLedger(ledger({...r,continuityReceipt:undefined}),ledger(r),now).ok);
});
test('independent expected inventory distinguishes missing, unauthenticated and mismatched work',t=>{
 const good=()=>reconcileCoverage(authenticInventory,[old],inventoryVerifier).coverageVerified;
 const inventory={...authenticInventory,entries:[{...origin,workId:'A'},{...origin,key:'research:unregistered-claim',workId:'B'}]};
 measure(t,'unregistered-obligation',good,()=>{const result=reconcileCoverage(inventory,[old],inventoryVerifier);assert.ok(result.findings.some(f=>f.reason==='unregistered-obligation'));return result.coverageVerified});
 measure(t,'unauthenticated-inventory',good,()=>reconcileCoverage(authenticInventory,[old]).coverageVerified);
 measure(t,'empty-inventory',good,()=>reconcileCoverage({...authenticInventory,entries:[]},[old],inventoryVerifier).coverageVerified);
 measure(t,'unmatched-work',good,()=>reconcileCoverage(authenticInventory,[old,{...old,id:'B',sourceLinks:[]}],inventoryVerifier).coverageVerified);
 measure(t,'wrong-locator',good,()=>reconcileCoverage({...authenticInventory,entries:[{...origin,locator:'wrong',workId:'A'}]},[old],inventoryVerifier).coverageVerified);
 measure(t,'wrong-stable-work-id',good,()=>{const result=reconcileCoverage({...authenticInventory,entries:[{...origin,workId:'B'}]},[old],inventoryVerifier);assert.ok(result.findings.some(x=>x.reason==='incorrect-work-mapping'));return result.coverageVerified});
});
test('enforced mode requires authenticated coverage and cannot silently roll back',t=>{
 const strict={...base,continuityMode:'enforced'},opts={inventory:authenticInventory,verifyInventory:inventoryVerifier};
 const good=()=>validateWorkLedger(strict,base,now,opts).ok;
 measure(t,'enforcement-dropped',good,()=>validateWorkLedger(base,strict,now).ok);
 measure(t,'enforcement-without-coverage',good,()=>validateWorkLedger(strict,base,now).ok);
});
test('plan closure requires independently verified original scope and a live work ledger',t=>{
 const closed=acceptedTransition({status:'verified',verification:'actual acceptance'}),opts={inventory:authenticInventory,verifyInventory:inventoryVerifier,verifyReceipt:trustedFixture,now};
 const good=()=>checkPlanClosure({workIds:['A']},ledger(closed),opts).ok;
 measure(t,'open-work',good,()=>checkPlanClosure({workIds:['A']},ledger(old),opts).ok);
 measure(t,'missing-work',good,()=>checkPlanClosure({workIds:['A','missing']},ledger(closed),opts).ok);
 measure(t,'missing-scope',good,()=>checkPlanClosure({},ledger(closed),opts).ok);
 measure(t,'no-work-ledger',good,()=>checkPlanClosure({workIds:['A']},null,{now}).ok);
 const plan={schemaVersion:1,workLedger:base,activePlan:{agent:'Codex',objective:'synthetic',currentPrompt:'synthetic',executionMode:{mode:'work',purpose:'synthetic',selectionReason:'synthetic',agent:'Codex',distinction:'agent is not workflow'},status:'complete',workIds:['A'],steps:['finish'],startedAt:'2026-10-01',lastUpdatedAt:'2026-10-01'},handoffNotes:{completed:[],verification:[],remaining:[]}};
 // Preserve the existing exact real plan validation rejection; changing only its
 // declared status provides an explicit control for false completion.
 measure(t,'handoff-false-completion',()=>validateHandoffPlan({...plan,activePlan:{...plan.activePlan,status:'active'}},opts).ok,()=>validateHandoffPlan(plan,opts).ok);
});
test('excluded open work remains visible and never counts as drained',t=>{
 const included=()=>{const r=oldestRelevantWork(ledger(old));assert.deepEqual(r.orderedIds,['A']);return r.excludedUnresolvedIds.length===0};
 const excluded=()=>{const r=oldestRelevantWork(ledger(updated({relevant:false})));assert.deepEqual(r.orderedIds,[]);assert.deepEqual(r.excludedUnresolvedIds,['A']);return r.excludedUnresolvedIds.length===0};
 measure(t,'excluded-open',included,excluded);
});
function mutationFixture(operation='registered recovery operations'){
 const actor={provider:'openai',agent:'synthetic-owner'};
 const binding={id:'A',...acceptedTransition().continuityReceipt.execution,operation,checkedHead:'a'.repeat(40)};
 const report={resumeFrom:'a'.repeat(40),inspectionComplete:true,governanceVerified:true,blockers:[],governance:{},frozenScopes:[],uncommittedPaths:[],handoff:{continuityMode:'enforced',recoveryPolicy:{mode:'recovery-only',permitted:['registered recovery operations']},workOrder:{executionBindings:[binding]},claims:[{taskId:'claim-A',status:'active',owner:actor,scope:{paths:['src/a.js','src/b.js'],regions:[]}}]}};
 const req={actor,taskId:'claim-A',workId:'A',paths:['src/a.js']};
 return {report,req};
}
function mutationAllowed(report,req){
 try{return assertMutationAllowed(report,req).allowed}
 catch(e){assert.match(e.message,/authenticated plan coverage/);return false}
}
test('mutation requires exact work, attempt, owner, revision and operation under existing claim',t=>{
 const {report,req}=mutationFixture(),good=()=>mutationAllowed(report,req);
 const unbound={...report,handoff:{...report.handoff,workOrder:{executionAuthorizedIds:[]}}};
 const {workId,...noWork}=req;
 measure(t,'no-work-id',good,()=>mutationAllowed(unbound,noWork));
 measure(t,'no-execution-binding',good,()=>mutationAllowed(unbound,req));
 for(const [caseId,patch] of Object.entries({'other-work':{workId:'B'},'other-task':{taskId:'different'},'other-path':{paths:['src/b.js']},'other-owner':{actor:{provider:'openai',agent:'other'}}}))
  measure(t,caseId,good,()=>mutationAllowed(report,{...req,...patch}));
 measure(t,'changed-revision',good,()=>mutationAllowed({...report,resumeFrom:'b'.repeat(40)},req));
 const feature=mutationFixture('normal feature release');
 measure(t,'forbidden-operation',good,()=>mutationAllowed(feature.report,feature.req));
});
test('running receipt cannot omit or forge attempt and original mutation scope',t=>{
 const r=acceptedTransition(),forged={...r,continuityReceipt:{...r.continuityReceipt,execution:{...r.continuityReceipt.execution,paths:['src/other.js']}}};
 const v=receipt=>JSON.stringify(receipt)===JSON.stringify(r.continuityReceipt);
 measure(t,'missing-attempt',trusted,()=>verify(ledger({...r,continuityReceipt:{...r.continuityReceipt,execution:undefined}}),{verifyReceipt:trustedFixture}).ok);
 measure(t,'forged-execution-scope',()=>verify(ledger(r),{verifyReceipt:v}).ok,()=>verify(ledger(forged),{verifyReceipt:v}).ok);
 for(const [i,p] of ['../outside','a/../b','/tmp/other','C:/outside','a//b'].entries()){
  const bad=acceptedTransition();bad.continuityReceipt.execution.paths=[p];
  measure(t,'invalid-path-'+i,trusted,()=>verify(ledger(bad),{verifyReceipt:trustedFixture}).ok);
 }
});

test('source receipt survives ledger-only descendant, never changed code or nonancestor commit',t=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
 const {sameGovernedRevision}=require('../src/aiHandoffContinuation');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'continuity-source-fixture-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',env:{...process.env,GIT_AUTHOR_NAME:'Synthetic',GIT_AUTHOR_EMAIL:'[REDACTED_EMAIL]',GIT_COMMITTER_NAME:'Synthetic',GIT_COMMITTER_EMAIL:'[REDACTED_EMAIL]'},stdio:['ignore','pipe','pipe']}).trim();
 git('init','-q');fs.writeFileSync(path.join(dir,'src.js'),'original');fs.writeFileSync(path.join(dir,'AI-HANDOFF.json'),'{}');fs.writeFileSync(path.join(dir,'DEVLOG.md'),'original');
 git('add','.');git('commit','-qm','base');const base=git('rev-parse','HEAD');
 fs.writeFileSync(path.join(dir,'AI-HANDOFF.json'),'{"receipt":"synthetic"}');git('add','.');git('commit','-qm','record');const receiptHead=git('rev-parse','HEAD');

 fs.writeFileSync(path.join(dir,'src.js'),'changed');git('add','.');git('commit','-qm','changed');const codeHead=git('rev-parse','HEAD');
 measure(t,'changed-code',()=>sameGovernedRevision(dir,base,receiptHead),()=>sameGovernedRevision(dir,base,codeHead));
 measure(t,'nonancestor',()=>sameGovernedRevision(dir,base,receiptHead),()=>sameGovernedRevision(dir,codeHead,receiptHead));
});

test('unacknowledged handoff cannot be erased or falsely acknowledged',t=>{
 const h={...old,handoff:{id:'handoff-A',recipient:'receiver-A'}};
 const missing={...h,handoff:undefined,owner:'receiver-A',continuityReceipt:undefined};
 const wrong={...h,handoff:{...h.handoff,ack:{runId:'run',receiptId:'receipt',recipient:'receiver-A',handoffId:'handoff-A',itemId:'other'}}};
 const good=()=>validateWorkLedger(ledger(h),ledger(h),now).ok;
 measure(t,'missing-handoff',good,()=>validateWorkLedger(ledger(missing),ledger(h),now,{verifyReceipt:()=>true}).ok);
 measure(t,'wrong-acknowledged-id',good,()=>validateWorkLedger(ledger(wrong),ledger(h),now).ok);
});
