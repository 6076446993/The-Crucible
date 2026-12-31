'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {evaluatePipeline,CRU,receiptDigest,runGithubMonitor}=require('../src/learningPipelineMonitor');
const {measureTestCase}=require('../src/testLifecycle');
const r=(id,t,conclusion='success',status='completed',head='a')=>({id,run_attempt:1,head_sha:head.repeat(40),created_at:t,updated_at:t,conclusion,status});
const w=r(1,'2026-10-04T12:08:00Z','success','completed','a'),o=r(2,'2026-10-04T12:12:00Z','success','completed','b'),p=r(3,'2026-10-04T12:14:00Z','success','completed','c');
const projectId='github:6076446993/The-Crucible',policy={repository:'6076446993/The-Crucible',branch:'development',mode:'normal',independentRecoveryAccepted:true,normalWorkResumptionAuthorized:true};
const held={...policy,mode:'recovery-only',independentRecoveryAccepted:false,normalWorkResumptionAuthorized:false,firstUnresolvedPrerequisite:'versioned-escrow'};
const population={workerRuns:[w],oversightRuns:[o],proofRuns:[p],policy,now:Date.parse('2026-10-04T12:15:00Z')};
const identity=x=>({id:x.id,attempt:x.run_attempt,headSha:x.head_sha});
function signedFixtures(){
 const create=id=>{
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519');
  const keyFingerprint=crypto.createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex');
  const sign=payload=>({...payload,verifierId:id,signature:crypto.sign(null,Buffer.from(receiptDigest({...payload,verifierId:id}),'hex'),privateKey).toString('base64')});
  const verify=receipt=>{const {signature,...body}=receipt;return crypto.verify(null,Buffer.from(receiptDigest(body),'hex'),publicKey,Buffer.from(signature||'','base64'));};
  return {id,sign,adapter:{authorityId:id,keyFingerprint,verify}};
 };
 const own=create('fixture-orchestrator'),independent=create('fixture-oversight');
 const orchestration=own.sign({schemaVersion:1,stage:'orchestration-process',projectId,run:identity(w),processVerified:true,inputVettedSha:'d'.repeat(40),workerExportSha256:'e'.repeat(64)});
 const oversight=independent.sign({schemaVersion:1,stage:'independent-oversight',projectId,run:identity(o),decision:'accepted',independent:true,orchestrationReceiptSha256:receiptDigest(orchestration),workerExportSha256:orchestration.workerExportSha256,vettedOutputSha256:'f'.repeat(64)});
 const proof=own.sign({schemaVersion:1,stage:'orchestration-proof',projectId,run:identity(p),processVerified:true,oversightReceiptSha256:receiptDigest(oversight),vettedInputSha256:oversight.vettedOutputSha256});
 return {evidence:{orchestration,oversight,proof},authenticators:{orchestration:own.adapter,oversight:independent.adapter,proof:own.adapter},own,independent};
}
const measured=(t,id,actual,negative,expected=1)=>measureTestCase({t,testFile:'test/learningPipelineMonitor.test.js',hypothesisId:'LEARNING-ORCHESTRATION-INDEPENDENT-PROOF',caseId:id,metric:'verified pipeline or hold observation',unit:'count',operator:'eq',expected,observe:()=>actual,negativeControl:()=>negative});
test('chronological successes are not evidence; exact process proof and separate signed Oversight must bind the same lineage',t=>{
 const fixture=signedFixtures(),complete={...population,evidence:fixture.evidence,authenticators:fixture.authenticators};
 const good=evaluatePipeline(complete);assert.equal(good.state,'healthy');assert.equal(good.orchestrationVerified,true);assert.equal(good.oversightVerified,true);assert.equal(good.proofVerified,true);assert.equal(good.authorizesDispatch,false);assert.equal(good.authorizesPromotion,false);
 const noReceipts=evaluatePipeline(population);assert.equal(noReceipts.state,'verification-required');assert.equal(noReceipts.pipelineHealthy,false);
 const {signature:ignoredOversight,verifierId:ignoredOversightId,...oversightBody}=fixture.evidence.oversight;
 const {signature:ignoredProof,verifierId:ignoredProofId,...proofBody}=fixture.evidence.proof;
 const wrongLineage=fixture.independent.sign({...oversightBody,orchestrationReceiptSha256:'0'.repeat(64)});
 const wrongInput=fixture.own.sign({...proofBody,vettedInputSha256:'0'.repeat(64)});
 const bads=[
  ['missing-authenticators',{...complete,authenticators:{}}],
  ['different-worker-commit',{...complete,workerRuns:[{...w,head_sha:'d'.repeat(40)}]}],
  ['different-worker-attempt',{...complete,workerRuns:[{...w,run_attempt:2}]}],
  ['different-oversight-run',{...complete,oversightRuns:[{...o,id:99}]}],
  ['different-proof-run',{...complete,proofRuns:[{...p,id:99}]}],
  ['altered-worker-export',{...complete,evidence:{...fixture.evidence,orchestration:{...fixture.evidence.orchestration,workerExportSha256:'0'.repeat(64)}}}],
  ['altered-oversight-output',{...complete,evidence:{...fixture.evidence,oversight:{...fixture.evidence.oversight,vettedOutputSha256:'0'.repeat(64)}}}],
  ['wrong-proof-vetted-input',{...complete,evidence:{...fixture.evidence,proof:{...fixture.evidence.proof,vettedInputSha256:'0'.repeat(64)}}}],
  ['same-signer-oversight',{...complete,authenticators:{...fixture.authenticators,oversight:fixture.own.adapter}}],
  ['same-key-fingerprint',{...complete,authenticators:{...fixture.authenticators,oversight:{...fixture.independent.adapter,keyFingerprint:fixture.own.adapter.keyFingerprint}}}],
  ['signed-other-cycle',{...complete,evidence:{...fixture.evidence,oversight:wrongLineage}}],
  ['signed-other-vetted-input',{...complete,evidence:{...fixture.evidence,proof:wrongInput}}],
  ['missing-independent-signature',{...complete,evidence:{...fixture.evidence,oversight:{...fixture.evidence.oversight,signature:''}}}],
 ];
 for(const [id,input] of bads){const bad=evaluatePipeline(input);assert.equal(bad.pipelineHealthy,false,id);assert.notEqual(bad.state,'healthy',id);assert.equal(bad.authorizesDispatch,false);measured(t,id,Number(good.pipelineHealthy),Number(bad.pipelineHealthy));}
 const alien=evaluatePipeline({...complete,proofRuns:[],evidence:{...fixture.evidence,oversight:wrongLineage}});assert.equal(alien.orchestrationVerified,true);assert.equal(alien.oversightVerified,false);assert.equal(alien.stage,'oversight-lineage');
 const wrongProof=evaluatePipeline({...complete,evidence:{...fixture.evidence,proof:wrongInput}});assert.equal(wrongProof.oversightVerified,true);assert.equal(wrongProof.proofVerified,false);
 measured(t,'signed-wrong-cycle-cannot-pass-oversight',Number(good.oversightVerified),Number(alien.oversightVerified));
 measured(t,'signed-wrong-input-cannot-pass-proof',Number(good.proofVerified),Number(wrongProof.proofVerified));
 measured(t,'no-chronological-false-green',Number(good.pipelineHealthy),Number(noReceipts.pipelineHealthy));
 const ready=evaluatePipeline({...complete,proofRuns:[]});assert.equal(ready.state,'ready-for-orchestration-review');assert.equal(ready.authorizesDispatch,false);
});
test('recovery hold reports every organ independently and never dispatches proof, including after apparent successful runs',async t=>{
 const f=signedFixtures(),complete={...population,evidence:f.evidence,authenticators:f.authenticators};
 const actual=evaluatePipeline({...complete,policy:held,workerRuns:[{...w,conclusion:'failure'}],oversightRuns:[{...o,conclusion:'failure'}],proofRuns:[{...p,conclusion:'failure'}]});
 assert.equal(actual.state,'recovery-held');assert.equal(actual.code,'OPS-0049');assert.equal(actual.firstUnresolvedPrerequisite,'versioned-escrow');assert.equal(actual.observations.worker.conclusion,'failure');assert.equal(actual.observations.independentOversight.conclusion,'failure');assert.equal(actual.observations.proof.conclusion,'failure');assert.equal(actual.independentOversightNeedsReview,true);
 const successWhileHeld=evaluatePipeline({...complete,policy:held,proofRuns:[]});
 assert.equal(successWhileHeld.state,'recovery-held');assert.equal(successWhileHeld.pipelineHealthy,false);assert.equal(successWhileHeld.authorizesDispatch,false);
 const unknown=evaluatePipeline({...complete,policy:null});assert.equal(unknown.state,'recovery-held');assert.equal(unknown.authorizesDispatch,false);
 measured(t,'held-policy-precedes-apparent-success',Number(actual.state==='recovery-held'),Number(evaluatePipeline(complete).state==='recovery-held'));
 measured(t,'independent-failure-not-hidden',Number(actual.independentOversightNeedsReview),Number(evaluatePipeline({...complete,policy:held}).independentOversightNeedsReview));
 const calls=[],logs=[];
 const result=await runGithubMonitor('synthetic-token',{policyLoader:()=>held,report:x=>logs.push(JSON.parse(x)),apiClient:async(url,options)=>{calls.push({url,options:Object.keys(options)});if(url.includes('Learning-Worker'))throw Error('metadata unavailable');return {workflow_runs:[url.includes('oversite')?{...o,conclusion:'failure'}:{...p,conclusion:'failure'}]};}});
 assert.equal(result.state,'recovery-held');assert.equal(result.observations.worker.status,'missing');assert.equal(result.observations.independentOversight.conclusion,'failure');assert.equal(result.observations.proof.conclusion,'failure');assert.equal(result.readErrors.worker,'metadata unavailable');assert.equal(calls.length,3);assert.ok(calls.every(c=>c.url.includes('/runs?')&&c.options.length===1&&c.options[0]==='token'));assert.equal(logs.length,1);assert.equal(result.authorizesDispatch,false);
 const missingBoth=await runGithubMonitor('synthetic-token',{policyLoader:()=>held,report:()=>{},apiClient:async url=>{if(url.includes('Learning-Worker'))return {workflow_runs:[w]};throw Error('metadata unavailable');}});
 const observed=x=>['independentOversight','proof'].filter(k=>x.observations[k].status==='completed').length;
 measured(t,'separate-observations-even-on-missing-worker',observed(result),observed(missingBoth),2);
 const normalCalls=[];await assert.rejects(()=>runGithubMonitor('synthetic-token',{policyLoader:()=>policy,report:()=>{},apiClient:async(url,options)=>{normalCalls.push({url,options:Object.keys(options)});return {workflow_runs:[url.includes('Learning-Worker')?w:url.includes('oversite')?o:p]};}}),/verification-required|orchestration-process/);
 assert.equal(normalCalls.length,3);assert.ok(normalCalls.every(c=>c.url.includes('/runs?')&&c.options.length===1&&c.options[0]==='token'));
});
test('waiting and genuine failed stages remain distinct under normal policy',t=>{
 const f=signedFixtures(),complete={...population,evidence:f.evidence,authenticators:f.authenticators};
 const waiting=evaluatePipeline({...population,oversightRuns:[],proofRuns:[]});
 assert.equal(waiting.state,'waiting');
 const stale=evaluatePipeline({...population,oversightRuns:[],proofRuns:[],now:Date.parse('2026-10-04T12:29:00Z')});assert.equal(stale.state,'repair-required');assert.equal(stale.code,CRU);
 assert.equal(evaluatePipeline({...complete,workerRuns:[{...w,conclusion:'failure'}]}).stage,'worker');
 assert.equal(evaluatePipeline({...complete,oversightRuns:[{...o,conclusion:'failure'}]}).stage,'oversight');
 assert.equal(evaluatePipeline({...complete,proofRuns:[{...p,conclusion:'failure'}]}).stage,'crucible-proof');
 measured(t,'elapsed-handoff-refusal',Number(stale.state==='repair-required'),Number(waiting.state==='repair-required'));
});
