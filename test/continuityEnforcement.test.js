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
test('unchanged historical baseline stays valid for safe read-only and governed updates',()=>assert.equal(verify(base).ok,true));
for(const [name,patch] of Object.entries({
 'same ID deliverable rewrite':{deliverable:'New meaning'},
 'owner reassignment':{owner:'other'},
 'age reset':{originatedAt:'2026-12-28'},
 'fabricated verification':{status:'verified',verification:'looks done'},
 'arbitrary rejection':{status:'rejected',reason:'ignore'},
 'hidden scope':{relevant:false},
 'clock refresh without observation':{observedAt:new Date(now).toISOString(),freshness:'current'},
 'in progress asserted without run':{status:'in-progress'}
}))test(name+' is rejected',()=>assert.equal(verify(ledger(updated(patch))).ok,false));
test('new work cannot enter without exact original source link and age',()=>assert.equal(verify(ledger(old,{...old,id:'B',originatedAt:undefined,sourceLinks:undefined})).ok,false));
test('source-linked pending registration works without granting execution',()=>{
 const r={...old,id:'B',sourceLinks:[{...origin,key:'plan:original/item-B'}]};
 assert.equal(verify(ledger(old,r)).ok,true);
 assert.equal(verify(ledger(old,{...r,status:'in-progress'})).ok,false);
});
test('forged or absent trusted verifier cannot authorize structured receipt',()=>{
 const r=acceptedTransition();
 assert.equal(verify(ledger(r)).ok,false);
 assert.equal(verify(ledger(r),{verifyReceipt:()=>({ok:true})}).ok,false);
 assert.equal(verify(ledger(r),{verifyReceipt:()=>{throw Error('unavailable')}}).ok,false);
});
test('trusted external verifier with exact digest permits protected transition',()=>assert.equal(verify(ledger(acceptedTransition()),{verifyReceipt:trustedFixture}).ok,true));
test('receipt cannot authorize a modified deliverable or another work item',()=>{
 const r=acceptedTransition();
 assert.equal(verify(ledger({...r,deliverable:'altered'}),{verifyReceipt:trustedFixture}).ok,false);
 assert.equal(currentReceiptVerified({...r,id:'B'},trustedFixture,now),false);
});
test('stale receipt cannot authorize active execution',()=>{
 const r=acceptedTransition();
 assert.equal(currentReceiptVerified(r,trustedFixture,now,{requireFresh:true}),true);
 assert.equal(currentReceiptVerified(r,trustedFixture,now+25*3600000,{requireFresh:true}),false);
});
test('older evidence and silent overwrite rejected; proper append retained',()=>{
 assert.equal(verify(ledger(updated({observedAt:'2026-10-01'}))).ok,false);
 assert.equal(verify(ledger(updated({evidence:'changed'}))).ok,false);
 assert.equal(verify(ledger(updated({evidence:'changed',priorEvidence:[{at:old.observedAt,evidence:old.evidence}]}))).ok,true);
});
test('previous source link cannot be removed or rewritten',()=>{
 assert.equal(verify(ledger(updated({sourceLinks:undefined}))).ok,false);
 assert.equal(verify(ledger(updated({sourceLinks:[{...origin,revision:'replacement'}]}))).ok,false);
});
test('duplicate source linkage to different work items fails',()=>{
 const b={...old,id:'B'};
 assert.equal(verify(ledger(old,b)).ok,false);
});
test('prior evidence history and prior transition receipt cannot be erased',()=>{
 const r=acceptedTransition();
 assert.equal(validateWorkLedger(ledger({...r,priorEvidence:[]}),ledger(r),now).ok,false);
 assert.equal(validateWorkLedger(ledger({...r,continuityReceipt:undefined}),ledger(r),now).ok,false);
});
test('expected inventory independent of ledger finds unregistered plan/research item',()=>{
 const inventory={...authenticInventory,entries:[{...origin,workId:'A'},{...origin,key:'research:unregistered-claim',workId:'B'}]};
 const result=reconcileCoverage(inventory,[old],inventoryVerifier);
 assert.equal(result.coverageVerified,false);
 assert.ok(result.findings.some(f=>f.reason==='unregistered-obligation'));
});
test('matching links without authenticated independently observed inventory are not coverage',()=>{
 assert.equal(reconcileCoverage(authenticInventory,[old]).coverageVerified,false);
 assert.equal(reconcileCoverage(authenticInventory,[old],inventoryVerifier).coverageVerified,true);
});
test('empty inventory and unmatched current work cannot masquerade as coverage',()=>{
 assert.equal(reconcileCoverage({...authenticInventory,entries:[]},[old],inventoryVerifier).coverageVerified,false);
 assert.equal(reconcileCoverage(authenticInventory,[old,{...old,id:'B',sourceLinks:[]}],inventoryVerifier).coverageVerified,false);
 assert.equal(reconcileCoverage({...authenticInventory,entries:[{...origin,locator:'wrong',workId:'A'}]},[old],inventoryVerifier).coverageVerified,false);
});
test('enforced mode cannot be silently dropped and requires authenticated coverage',()=>{
 const strict={...base,continuityMode:'enforced'};
 assert.equal(validateWorkLedger(base,strict,now).ok,false);
 assert.equal(validateWorkLedger(strict,base,now).ok,false);
 assert.equal(validateWorkLedger(strict,base,now,{inventory:authenticInventory,verifyInventory:inventoryVerifier}).ok,true);
});
test('closed plan needs scope and independently verified all underlying work',()=>{
 const closed=acceptedTransition({status:'verified',verification:'actual acceptance'});
 assert.equal(checkPlanClosure({workIds:['A']},ledger(old),{inventory:authenticInventory,verifyInventory:inventoryVerifier,verifyReceipt:trustedFixture,now}).ok,false);
 assert.equal(checkPlanClosure({workIds:['A']},ledger(closed),{inventory:authenticInventory,verifyInventory:inventoryVerifier,verifyReceipt:trustedFixture,now}).ok,true);
 assert.equal(checkPlanClosure({workIds:['A','missing']},ledger(closed),{inventory:authenticInventory,verifyInventory:inventoryVerifier,verifyReceipt:trustedFixture,now}).ok,false);
 assert.equal(checkPlanClosure({},ledger(closed),{inventory:authenticInventory,verifyInventory:inventoryVerifier,verifyReceipt:trustedFixture,now}).ok,false);
});
test('existing handoff plan complete cannot hide open work',()=>{
 const plan={schemaVersion:1,workLedger:base,activePlan:{agent:'Codex',objective:'synthetic',currentPrompt:'synthetic',executionMode:{mode:'work',purpose:'synthetic',selectionReason:'synthetic',agent:'Codex',distinction:'agent is not workflow'},status:'complete',steps:['finish'],startedAt:'2026-10-01',lastUpdatedAt:'2026-10-01'},handoffNotes:{completed:[],verification:[],remaining:[]}};
 assert.equal(validateHandoffPlan(plan,{now}).ok,false);
});
test('excluded open work is displayed rather than treated as drained',()=>{
 const r=oldestRelevantWork(ledger(updated({relevant:false})));
 assert.deepEqual(r.orderedIds,[]); assert.deepEqual(r.excludedUnresolvedIds,['A']);
});
test('enforced mutation entry refuses unbound work ID even if existing claim is present',()=>{
 const actor={provider:'openai',agent:'synthetic-owner'};
 const report={inspectionComplete:true,governanceVerified:true,blockers:[],governance:{},frozenScopes:[],uncommittedPaths:[],handoff:{continuityMode:'enforced',recoveryPolicy:{mode:'recovery-only',permitted:['registered recovery operations']},workOrder:{executionAuthorizedIds:[]},claims:[{taskId:'claim-A',status:'active',owner:actor,scope:{paths:['src/a.js'],regions:[]}}]}};
 assert.throws(()=>assertMutationAllowed(report,{actor,taskId:'claim-A',paths:['src/a.js']}),/authenticated plan coverage/);
 assert.throws(()=>assertMutationAllowed(report,{actor,taskId:'claim-A',workId:'A',paths:['src/a.js']}),/authenticated plan coverage/);
});

test('running receipt cannot omit exact attempt identity or original mutation scope',()=>{
 const r=acceptedTransition();
 const noAttempt={...r,continuityReceipt:{...r.continuityReceipt,execution:undefined}};
 assert.equal(verify(ledger(noAttempt),{verifyReceipt:trustedFixture}).ok,false);
});
test('strict mutation gate matches exact current work, claim, owner, revision and authorized paths',()=>{
 const actor={provider:'openai',agent:'synthetic-owner'};
 const binding={id:'A',...acceptedTransition().continuityReceipt.execution,checkedHead:'a'.repeat(40)};
 const report={resumeFrom:'a'.repeat(40),inspectionComplete:true,governanceVerified:true,blockers:[],governance:{},frozenScopes:[],uncommittedPaths:[],handoff:{continuityMode:'enforced',recoveryPolicy:{mode:'recovery-only',permitted:['registered recovery operations']},workOrder:{executionBindings:[binding]},claims:[{taskId:'claim-A',status:'active',owner:actor,scope:{paths:['src/a.js','src/b.js'],regions:[]}}]}};
 assert.equal(assertMutationAllowed(report,{actor,taskId:'claim-A',workId:'A',paths:['src/a.js']}).allowed,true);
 for(const patch of [{workId:'B'},{taskId:'different'},{paths:['src/b.js']},{actor:{provider:'openai',agent:'other'}}]){
   assert.throws(()=>assertMutationAllowed(report,{actor,taskId:'claim-A',workId:'A',paths:['src/a.js'],...patch}),/authenticated plan coverage/);
 }
 assert.throws(()=>assertMutationAllowed({...report,resumeFrom:'b'.repeat(40)},{actor,taskId:'claim-A',workId:'A',paths:['src/a.js']}),/authenticated plan coverage/);
});

test('protected current mode prevents otherwise valid ordinary work receipt',()=>{
 const actor={provider:'openai',agent:'synthetic-owner'};
 const binding={id:'A',...acceptedTransition().continuityReceipt.execution,operation:'normal feature release',checkedHead:'a'.repeat(40)};
 const report={resumeFrom:'a'.repeat(40),inspectionComplete:true,governanceVerified:true,blockers:[],governance:{},frozenScopes:[],uncommittedPaths:[],handoff:{continuityMode:'enforced',recoveryPolicy:{mode:'recovery-only',permitted:['registered recovery operations']},workOrder:{executionBindings:[binding]},claims:[{taskId:'claim-A',status:'active',owner:actor,scope:{paths:['src/a.js'],regions:[]}}]}};
 assert.throws(()=>assertMutationAllowed(report,{actor,taskId:'claim-A',workId:'A',paths:['src/a.js']}),/authenticated plan coverage/);
});
test('changing a receipt execution binding is rejected by authentic receipt comparison',()=>{
 const original=acceptedTransition(),forged={...original,continuityReceipt:{...original.continuityReceipt,execution:{...original.continuityReceipt.execution,paths:['src/other.js']}}};
 const v=r=>JSON.stringify(r)===JSON.stringify(original.continuityReceipt);
 assert.equal(verify(ledger(original),{verifyReceipt:v}).ok,true);
 assert.equal(verify(ledger(forged),{verifyReceipt:v}).ok,false);
});

test('source receipt survives ledger-only descendant, never changed code or nonancestor commit',t=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
 const {sameGovernedRevision}=require('../src/aiHandoffContinuation');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'continuity-source-fixture-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',env:{...process.env,GIT_AUTHOR_NAME:'Synthetic',GIT_AUTHOR_EMAIL:'[REDACTED_EMAIL]',GIT_COMMITTER_NAME:'Synthetic',GIT_COMMITTER_EMAIL:'[REDACTED_EMAIL]'},stdio:['ignore','pipe','pipe']}).trim();
 git('init','-q');fs.writeFileSync(path.join(dir,'src.js'),'original');fs.writeFileSync(path.join(dir,'AI-HANDOFF.json'),'{}');fs.writeFileSync(path.join(dir,'DEVLOG.md'),'original');
 git('add','.');git('commit','-qm','base');const base=git('rev-parse','HEAD');
 fs.writeFileSync(path.join(dir,'AI-HANDOFF.json'),'{"receipt":"synthetic"}');git('add','.');git('commit','-qm','record');const receiptHead=git('rev-parse','HEAD');
 assert.equal(sameGovernedRevision(dir,base,receiptHead),true);
 fs.writeFileSync(path.join(dir,'src.js'),'changed');git('add','.');git('commit','-qm','changed');const codeHead=git('rev-parse','HEAD');
 assert.equal(sameGovernedRevision(dir,base,codeHead),false);
 assert.equal(sameGovernedRevision(dir,codeHead,receiptHead),false);
});

test('expected source cannot be reassigned to a different stable work ID',()=>{
 assert.equal(reconcileCoverage({...authenticInventory,entries:[{...origin,workId:'B'}]},[old],inventoryVerifier).coverageVerified,false);
});
test('unacknowledged handoff cannot be erased or silently closed even with another valid receipt',()=>{
 const h={...old,handoff:{id:'handoff-A',recipient:'receiver-A'}};
 const missing={...h,handoff:undefined,owner:'receiver-A',continuityReceipt:undefined};
 assert.equal(validateWorkLedger(ledger(missing),ledger(h),now,{verifyReceipt:()=>true}).ok,false);
 const wrong={...h,handoff:{...h.handoff,ack:{runId:'run',receiptId:'receipt',recipient:'receiver-A',handoffId:'handoff-A',itemId:'other'}}};
 assert.equal(validateWorkLedger(ledger(wrong),ledger(h),now).ok,false);
});
test('plan without a work ledger fails completion gate',()=>assert.equal(checkPlanClosure({workIds:['A']},null,{now}).ok,false));

test('receipt cannot bind parent traversal or absolute paths',()=>{
 for(const p of ['../outside','a/../b','/tmp/other','C:/outside','a//b']){
  const r=acceptedTransition();r.continuityReceipt.execution.paths=[p];
  assert.equal(verify(ledger(r),{verifyReceipt:trustedFixture}).ok,false);
 }
});
