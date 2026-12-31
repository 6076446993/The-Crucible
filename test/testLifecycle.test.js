const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validateEntry, executableTests, marginalUtilityAssessment, proposeTestDisposition, reactivateFromEvidence, testEvolutionCandidate, transitionFromVerifiedEvolution, measureTestCase, measuredEvolutionCandidate, validateMeasurement } = require('../src/testLifecycle');

function bound(t,caseId,observe,negativeControl,metric='observed acceptance',expected=1){
 return measureTestCase({t,testFile:'test/testLifecycle.test.js',hypothesisId:'LIFECYCLE-CONTROLLED-BOUNDARIES',caseId,metric,unit:'count',operator:'eq',expected,observe,negativeControl});
}
function accepted(fn,pattern){try{fn();return 1}catch(e){assert.match(e.message,pattern);return 0}}

test('only authenticated lifecycle receipts permit routine omission; historical executions remain available', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-test-lifecycle-'));
  t.after(() => fs.rmSync(root, { recursive:true, force:true }));
  const registryFile = path.join(root, 'lifecycle.json');
  fs.writeFileSync(registryFile, JSON.stringify({ schemaVersion:1, tests:[
    { test:'test/old.test.js', state:'obsolete', hypothesisId:'H1', successorHypothesisId:'H2', evidence:['old supersession claim'], verificationRef:'synthetic-receipt-H2', reason:'H2 replaced the bounded behavior', reviewedAt:'2026-09-29T17:20:00.000Z' },
    { test:'test/challenged.test.js', state:'challenged', hypothesisId:'H3', successorHypothesisId:'H4', evidence:['new contradictory outcome'], reason:'replacement under verification', reviewedAt:'2026-09-29T17:21:00.000Z' }
  ]}));
  const routine = executableTests(['test/active.test.js','test/old.test.js','test/challenged.test.js'], { registryFile });
  assert.deepEqual(routine.selected, ['test/active.test.js','test/old.test.js','test/challenged.test.js']);
  assert.equal(routine.skipped.length,0);
  assert.equal(routine.challenged.length,2);
  const authenticated=executableTests(['test/active.test.js','test/old.test.js','test/challenged.test.js'],{registryFile,verifyDisposition:(ref,entry)=>ref==='synthetic-receipt-H2'&&entry.test==='test/old.test.js'});
  assert.deepEqual(authenticated.selected,['test/active.test.js','test/challenged.test.js']);
  assert.equal(authenticated.skipped[0].test,'test/old.test.js');
  const historical = executableTests(['test/old.test.js'], { registryFile, includeHistorical:true });
  assert.deepEqual(historical.selected, ['test/old.test.js']);
  const selection=['test/active.test.js','test/old.test.js','test/challenged.test.js'];
  bound(t,'authenticated-omission',()=>executableTests(selection,{registryFile,verifyDisposition:(ref,entry)=>ref==='synthetic-receipt-H2'&&entry.test==='test/old.test.js'}).skipped.length,()=>executableTests(selection,{registryFile,verifyDisposition:()=>false}).skipped.length,'authenticated omissions');
  bound(t,'historical-retention',()=>Number(executableTests(['test/old.test.js'],{registryFile,includeHistorical:true}).selected.includes('test/old.test.js')),()=>Number(executableTests(['test/old.test.js'],{registryFile,verifyDisposition:()=>true}).selected.includes('test/old.test.js')),'historical execution selected');
});

test('age alone cannot obsolete a test and obsolescence requires evidence or a successor', t => {
  assert.throws(() => validateEntry({ test:'test/old.test.js', state:'obsolete', hypothesisId:'H1', reason:'two years old', reviewedAt:'2026-09-29T17:20:00.000Z' }), /successor hypothesis or explicit evidence/);
  const active = validateEntry({ test:'test/ancient.test.js', state:'active', hypothesisId:'H-live', evidence:[], reason:'still protects active behavior', reviewedAt:'2026-09-29T17:20:00.000Z' });
  assert.equal(active.state, 'active');
  bound(t,'age-alone',()=>accepted(()=>validateEntry(active),/unexpected/),()=>accepted(()=>validateEntry({...active,state:'obsolete'}),/successor hypothesis or explicit evidence/));
});


test('test evolution proposes measurable improvement without retiring the current test', t => {
  const candidate = testEvolutionCandidate({
    projectId:'the-crucible', test:'test/workflow.test.js', hypothesisId:'H1', successorHypothesisId:'H2',
    currentCoverage:0.92, proposedCoverage:0.92, currentCost:120, proposedCost:45,
    evidenceOutcomeIds:['run-1','run-2'], claimBoundary:'workflow validation behavior',
    observedAt:'2026-09-29T17:30:00.000Z',
  });
  assert.equal(candidate.kind, 'test-evolution-candidate');
  assert.equal(require('../src/scientificLearning').validateCandidate(candidate).classification,'Insufficient Evidence');
  const original={projectId:'the-crucible',test:'test/workflow.test.js',hypothesisId:'H1',successorHypothesisId:'H2',currentCoverage:0.92,proposedCoverage:0.92,currentCost:120,proposedCost:45,evidenceOutcomeIds:['run-1','run-2'],claimBoundary:'workflow validation behavior',observedAt:'2026-09-29T17:30:00.000Z'};
  bound(t,'no-coverage-loss',()=>accepted(()=>testEvolutionCandidate(original),/unexpected/),()=>accepted(()=>testEvolutionCandidate({...original,proposedCoverage:0.80,proposedCost:20}),/cannot reduce measured coverage/));
});

test('measured evolution proves the exact lineage, cases and independent gate; fabricated or unrelated records cannot retire a test', t => {
  const current={test:'test/workflow.test.js',state:'challenged',hypothesisId:'H1',evidence:[],reason:'original behavior',reviewedAt:'2026-12-28T00:00:00Z'};
  const syntheticMeasurement=(hypothesisId,caseId,durationMs)=>({schemaVersion:1,testFile:current.test,testName:'synthetic boundary experiment',hypothesisId,caseId,metric:'correct refusals',unit:'count',operator:'eq',expected:1,observed:1,controlObserved:0,passed:true,controlFailed:true,durationMs});
  const baseline={runId:'synthetic-baseline',commitSha:'1'.repeat(40),sourceSha256:'1'.repeat(64),measurements:[syntheticMeasurement('H1','case-A',10),syntheticMeasurement('H1','case-B',10)]};
  const successor={runId:'synthetic-successor',commitSha:'2'.repeat(40),sourceSha256:'2'.repeat(64),measurements:[syntheticMeasurement('H2','case-A',5),syntheticMeasurement('H2','case-B',5)]};
  const comparison={projectId:'synthetic-project',test:current.test,hypothesisId:'H1',successorHypothesisId:'H2',baseline,successor,claimBoundary:'workflow validation behavior',observedAt:'2026-12-28T00:00:00Z'};
  const candidate=measuredEvolutionCandidate(comparison);
  const {validateCandidate,REQUIRED_GATES,newRecord,transition}=require('../src/scientificLearning');
  assert.equal(validateCandidate(candidate).classification,'Insufficient Evidence');
  const fake={state:'verified',candidate,proof:{experimentBoundary:candidate.claimBoundary}};
  const refusalCases=[
    ()=>transitionFromVerifiedEvolution({current,verifiedRecord:fake}),
    ()=>transitionFromVerifiedEvolution({current:{...current,test:'test/unrelated.test.js'},verifiedRecord:fake,comparison,authenticateRecord:()=>true}),
    ()=>transitionFromVerifiedEvolution({current,verifiedRecord:fake,comparison,authenticateRecord:()=>true})];
  for(const refuse of refusalCases)assert.throws(refuse);
  for(const [caseId,next] of [
    ['lost-boundary',{...successor,measurements:[successor.measurements[0]]}],
    ['reused-run-identity',{...successor,runId:baseline.runId}],
    ['passing-negative-control',{...successor,measurements:[{...successor.measurements[0],controlObserved:1,controlFailed:false},successor.measurements[1]]}]
  ])bound(t,caseId,()=>Number(measuredEvolutionCandidate(comparison).id===candidate.id),()=>{try{measuredEvolutionCandidate({...comparison,successor:next});return 1}catch{return 0}});
  // Synthetic complete science record through the actual state machine; no live Oversight acceptance.
  const at='2026-12-28T00:01:00Z';
  const experimental={schemaVersion:1,candidateId:candidate.id,projectId:candidate.projectId,hypothesis:'synthetic measured case preservation',testedProperty:candidate.claim,experimentBoundary:candidate.claimBoundary,controls:['fixture-only control'],causalIsolation:{method:'fixture-only controlled comparison',result:'two scenarios retained',correlationOnly:false},negativeTests:['synthetic loss refused'],regressionTests:['two case boundaries retained'],scopeProof:'synthetic fixture scope only',generalizationResult:'no wider scope',contradictionResult:'none',completedAt:at};
  const independent={verifierId:'synthetic-independent-fixture',independent:true,testedProperty:candidate.claim,experimentBoundary:candidate.claimBoundary,result:'passed',verifiedAt:at};
  let record=newRecord(candidate);
  record=transition(record,'hypothesis',{hypothesis:'synthetic measured case preservation',reason:'fixture only',at});
  record=transition(record,'experimented',{experimentalProof:experimental,gates:Object.fromEntries(REQUIRED_GATES.map(x=>[x,true])),reason:'fixture only',at});
  record=transition(record,'causally-proven',{reason:'fixture only',at});
  record=transition(record,'independently-verified',{independentVerification:independent,reason:'fixture only',at});
  record=transition(record,'verified',{reason:'fixture only',at});
  assert.throws(()=>transitionFromVerifiedEvolution({current,verifiedRecord:record,comparison}),/authenticated/);
  const evolved=transitionFromVerifiedEvolution({current,verifiedRecord:record,comparison,authenticateRecord:r=>r===record,reviewedAt:at});
  assert.equal(evolved.state,'superseded');assert.equal(evolved.verificationRef,candidate.id);assert.equal(evolved.successorHypothesisId,'H2');
  bound(t,'independent-authentication',()=>Number(transitionFromVerifiedEvolution({current,verifiedRecord:record,comparison,authenticateRecord:r=>r===record,reviewedAt:at}).state==='superseded'),()=>{try{return Number(transitionFromVerifiedEvolution({current,verifiedRecord:record,comparison,authenticateRecord:()=>false,reviewedAt:at}).state==='superseded')}catch(e){assert.match(e.message,/authenticated/);return 0}});
});

test('one measured lifecycle experiment preserves unique and overlapping tests until independently verified, and revives challenged history',t=>{
  const at='2026-12-28T00:00:00Z';
  const entry={test:'test/legacy.test.js',state:'active',hypothesisId:'H-live',evidence:[],reason:'original protection',reviewedAt:at};
  const assess=(fields,preserved=true)=>proposeTestDisposition({entry,assessment:marginalUtilityAssessment({test:entry.test,executionMs:30000,storageBytes:100000000,...fields}),preservedCoverage:preserved,reason:'bounded review',reviewedAt:at});
  for(const [caseId,fields,expected,controlFields] of [
    ['unique-protection',{uniquePlatforms:1,overlapRatio:0.99},'active',{overlapRatio:1}],
    ['fully-overlapping-without-proof',{overlapRatio:1},'challenged',{uniqueFailures:1,overlapRatio:1}],
    ['partially-overlapping-without-proof',{overlapRatio:0.8},'challenged',{uniqueBoundaries:1,overlapRatio:0.8}]
  ]){
    measureTestCase({t,testFile:'test/testLifecycle.test.js',hypothesisId:'LIFECYCLE-RETIREMENT',caseId,metric:'correct disposition',unit:'count',operator:'eq',expected:1,observe:()=>Number(assess(fields).proposedState===expected),negativeControl:()=>Number(assess(controlFields).proposedState===expected)});
  }
  assert.equal(assess({overlapRatio:1},false).proposedState,'active');
  const archived=validateEntry({...entry,state:'archived',evidence:['historical assertion'],reason:'legacy record'});
  const revived=reactivateFromEvidence({entry:archived,evidence:'synthetic precursor',reason:'challenge',reviewedAt:at});
  assert.equal(revived.state,'challenged');assert.match(revived.evidence.at(-1),/precursor/);
});

test('full proof includes reduced-cadence tests and rejects ambiguous lifecycle decisions', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-full-'));
  t.after(() => fs.rmSync(root, { recursive:true, force:true }));
  const registryFile = path.join(root, 'registry.json');
  const entry = {test:'test/slow.test.js',state:'reduced-cadence',hypothesisId:'H-slow',reason:'measured redundant coverage',evidence:['coverage proof'],reviewedAt:'2026-10-11T16:00:00Z'};
  fs.writeFileSync(registryFile, JSON.stringify({schemaVersion:1,tests:[entry]}));
  assert.deepEqual(executableTests([entry.test], {registryFile}).selected, [entry.test]);
  assert.deepEqual(executableTests([entry.test], {registryFile,includeHistorical:true}).selected, [entry.test]);
  fs.writeFileSync(registryFile, JSON.stringify({schemaVersion:1,tests:[entry,entry]}));
  assert.throws(() => executableTests([entry.test], {registryFile}), /Duplicate/);
  bound(t,'duplicate-registry-identity',()=>{fs.writeFileSync(registryFile,JSON.stringify({schemaVersion:1,tests:[entry]}));return Number(executableTests([entry.test],{registryFile}).selected.includes(entry.test))},()=>{fs.writeFileSync(registryFile,JSON.stringify({schemaVersion:1,tests:[entry,entry]}));return accepted(()=>executableTests([entry.test],{registryFile}),/Duplicate/)});
});

test('relevance audit exposes missing reviews, stale decisions and duplicates without retiring tests', t => {
  const {lifecycleAudit} = require('../src/testLifecycle');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-audit-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,'test'));fs.mkdirSync(path.join(root,'governingDocuments'));
  fs.writeFileSync(path.join(root,'test/a.test.js'),'same');fs.writeFileSync(path.join(root,'test/b.test.js'),'same');
  const entry={test:'test/deleted.test.js',state:'active',hypothesisId:'H',reason:'coverage',evidence:[],reviewedAt:'2020-01-01T00:00:00Z'};
  fs.writeFileSync(path.join(root,'governingDocuments/test-lifecycle.json'),JSON.stringify({schemaVersion:1,tests:[entry]}));
  const report=lifecycleAudit({root,now:Date.parse('2026-10-11T16:00:00Z')});
  assert.deepEqual(report.unreviewed,['test/a.test.js','test/b.test.js']);
  assert.deepEqual(report.exactDuplicateCandidates,[['test/a.test.js','test/b.test.js']]);
  assert.deepEqual(report.missingTests,['test/deleted.test.js']);
  assert.deepEqual(report.staleReviews,['test/deleted.test.js']);
  assert.equal(report.retirementAuthorized,false);
  const current=()=>lifecycleAudit({root,now:Date.parse('2026-10-11T16:00:00Z')});
  bound(t,'duplicate-source-detection',()=>current().exactDuplicateCandidates.length,()=>{fs.writeFileSync(path.join(root,'test/b.test.js'),'different');return current().exactDuplicateCandidates.length},'duplicate content candidate count');
  const before=()=>{fs.writeFileSync(path.join(root,'governingDocuments/test-lifecycle.json'),JSON.stringify({schemaVersion:1,tests:[entry]}));return current().staleReviews.length};
  bound(t,'stale-review',before,()=>{fs.writeFileSync(path.join(root,'governingDocuments/test-lifecycle.json'),JSON.stringify({schemaVersion:1,tests:[{...entry,reviewedAt:'2026-10-11T16:00:00Z'}]}));return current().staleReviews.length},'stale review count');
});


test('evolution rejects duplicate, blank, non-text and whitespace-aliased evidence before a candidate is issued', t => {
  const base={ projectId:'the-crucible', test:'test/workflow.test.js', hypothesisId:'H1', successorHypothesisId:'H2',
    currentCoverage:0.92, proposedCoverage:0.96, currentCost:120, proposedCost:80, claimBoundary:'workflow validation behavior' };
  for(const [i,ids] of [['run-1','run-1'],['run-1',''],['run-1',17],['run-1',' run-1 '],['run-1','run-2','run-1'],['run-1','   ']].entries()){
    bound(t,'evidence-id-'+i,()=>accepted(()=>testEvolutionCandidate({...base,evidenceOutcomeIds:['run-1','run-2']}),/unexpected/),()=>accepted(()=>testEvolutionCandidate({...base,evidenceOutcomeIds:ids}),/distinct, non-empty canonical/));
  }
  const a=testEvolutionCandidate({...base,evidenceOutcomeIds:['run-1','run-2']});
  const b=testEvolutionCandidate({...base,evidenceOutcomeIds:['run-2','run-1']});
  assert.equal(a.id,b.id);
  assert.equal(a.kind,'test-evolution-candidate');
  assert.throws(()=>testEvolutionCandidate({...base,evidenceOutcomeIds:['run-1','run-2'],proposedCoverage:base.currentCoverage,proposedCost:base.currentCost}),/must improve/);
});

test('measurement reporter distinguishes valid claim data, invalid controls and ordinary execution receipts', async t => {
  const reporter=require('../src/testMeasurementReporter');
  const testFile='test/testLifecycle.test.js';
  const base={schemaVersion:1,testFile,testName:'synthetic measured',hypothesisId:'synthetic',caseId:'bounded',metric:'count',unit:'count',operator:'eq',expected:1,observed:1,controlObserved:0,durationMs:1,passed:true,controlFailed:true};
  const diagnostic=(m,file=testFile,line=1)=>({type:'test:diagnostic',data:{file:path.resolve(file),line,nesting:0,message:'CRUCIBLE_TEST_MEASUREMENT:'+JSON.stringify(m)}});
  const pass=(name,line)=>({type:'test:pass',data:{file:path.resolve(testFile),name,line,nesting:0,details:{duration_ms:1}}});
  const events=[diagnostic(base),diagnostic({...base,testName:'bad claim',controlObserved:1,controlFailed:true},testFile,2),diagnostic({...base,testName:'ordinary case'},'test/docSync.test.js',3),pass('synthetic measured',1),pass('bad claim',2),pass('ordinary case',3),{type:'test:summary',data:{counts:{tests:3,passed:3},success:true,duration_ms:3}}];
  const records=[];for await(const line of reporter(events))records.push(JSON.parse(line));
  const summary=records.at(-1);
  assert.equal(records[0].measurementStatus,'measured-claim');
  assert.equal(records[1].measurementStatus,'execution-only');
  assert.equal(summary.unattributedMeasurements,2);
  assert.equal(summary.measuredClaims,1);assert.equal(summary.executionOnly,2);
  assert.ok(records.slice(0,-1).every(row=>row.fileSha256&&row.durationMs===1&&!row.independentAcceptance));
  assert.equal(new Set(records.slice(0,-1).map(row=>row.caseId)).size,3);
  const rootCounts=['tests 3','suites 0','pass 3','fail 0','cancelled 0','skipped 0','todo 0','duration_ms 3'].map(message=>({type:'test:diagnostic',data:{nesting:0,message}}));
  async function legacy(extra){const out=[];for await(const line of reporter([...events.slice(0,-1),...extra]))out.push(JSON.parse(line));return out.at(-1);}
  const native20=await legacy(rootCounts);assert.equal(native20.summary.source,'node20-root-diagnostics');assert.equal(native20.summary.counts.tests,3);
  const incomplete=await legacy(rootCounts.slice(0,-1));assert.equal(incomplete.summary,null);
  const duplicated=await legacy([...rootCounts,rootCounts[0]]);assert.equal(duplicated.summary,null);
  const spoofed=await legacy(rootCounts.map(x=>({...x,data:{...x.data,file:path.resolve(testFile)}})));assert.equal(spoofed.summary,null);
  for(const [caseId,result] of [['missing-root-counter',incomplete],['duplicate-root-counter',duplicated],['spoofed-root-counter',spoofed]])bound(t,caseId,()=>Number(native20.summary?.counts.tests===3),()=>Number(result.summary?.counts.tests===3),'actual summary authenticated by stream');
  bound(t,'unattributed-diagnostics',()=>Number(records[0].measurementStatus==='measured-claim'),()=>Number(records[2].measurementStatus==='measured-claim'),'source-attributed measurement');

});

test('99 percent quality acceptance rejects missing, duplicate, subthreshold and unverified evidence',t=>{
  const {evaluateTestQuality}=require('../src/testLifecycle');
  const measurement=i=>({schemaVersion:1,testFile:'test/testLifecycle.test.js',testName:'synthetic',hypothesisId:'synthetic quality gate',caseId:'case-'+i,metric:'count',unit:'count',operator:'eq',expected:1,observed:1,controlObserved:0,passed:true,controlFailed:true,durationMs:1});
  const outcomes=Array.from({length:100},(_,i)=>({runId:'synthetic-quality-run',sourceCommit:'c'.repeat(40),caseId:'receipt-case-'+i,file:'test/testLifecycle.test.js',fileSha256:'a'.repeat(64),status:'passed',measurementStatus:i===99?'execution-only':'measured-claim',measurements:i===99?[]:[measurement(i)]}));
  const totals={totalLineCount:100,coveredLineCount:99,totalBranchCount:100,coveredBranchCount:99,totalFunctionCount:100,coveredFunctionCount:99};
  const coverage={complete:true,inventoryFiles:1,measuredFiles:1,missingFiles:[],...totals,perFile:[{path:'src/testLifecycle.js',sourceSha256:'b'.repeat(64),...totals}]};
  const summaryFor=(runId,cov=coverage)=>({runId,sourceCommit:'c'.repeat(40),testOutcomes:100,measuredClaims:99,executionOnly:1,unattributedMeasurements:0,unverifiedClaimMeasurements:0,summary:{counts:{tests:100,passed:100},success:true},coverage:cov});
  const secondOutcomes=outcomes.map(x=>({...x,runId:'synthetic-repeat-run'}));
  const repeatRuns={first:{summary:summaryFor('synthetic-quality-run'),outcomes},second:{summary:summaryFor('synthetic-repeat-run'),outcomes:secondOutcomes}};
  const {compareTestVerificationRuns}=require('../src/testLifecycle');
  assert.equal(compareTestVerificationRuns(repeatRuns.first,repeatRuns.second).verified,true);
  const weaker={...coverage,coveredBranchCount:98,perFile:[{...coverage.perFile[0],coveredBranchCount:98}]};
  const varying={...coverage,totalBranchCount:200,coveredBranchCount:198,perFile:[{...coverage.perFile[0],totalBranchCount:200,coveredBranchCount:198}]};
  const varied=compareTestVerificationRuns(repeatRuns.first,{...repeatRuns.second,summary:summaryFor('synthetic-repeat-run',varying)});
  assert.equal(varied.verified,true);assert.equal(varied.coverageFloor.branches,99);
  const faultTrials=Array.from({length:100},(_,i)=>({id:'fault-'+i,baselinePassed:true,faultExecuted:true,faultDetected:i!==99,baselineSha256:'a'.repeat(64),faultSha256:'b'.repeat(64)}));
  const record={id:"synthetic independently checked fixture"};
  const resourceReceipt={method:'isolated-cpu-attribution-v1',runId:'synthetic-quality-run',sourceCommit:'c'.repeat(40),receiptSha256:'d'.repeat(64),totalCpuMicros:100000,usefulCpuMicros:99000};
  const proof={coverage,outcomes,faultTrials,resourceReceipt,repeatRuns,independentRecord:record,authenticateEvidence:(r,e)=>r===record&&e.resourceReceipt===resourceReceipt&&e.repeatRuns===repeatRuns};
  const badControl={t,testFile:'test/testLifecycle.test.js',hypothesisId:'QUALITY-99-FAIL-CLOSED',caseId:'bad-control-fixture',metric:'refusals',unit:'count',operator:'eq',expected:1,observe:()=>1,negativeControl:()=>1};
  // A passing negative control must make the measurement fail. Use a fixture
  // diagnostic sink: an intentionally refused fixture is not positive evidence.
  assert.throws(()=>measureTestCase({...badControl,t:{name:t.name,diagnostic:()=>{}}}),/negative control failed/);
  const real=evaluateTestQuality(proof);
  assert.equal(real.measuredRelevance,99);assert.equal(real.resourceEfficiency,99);assert.equal(real.faultDetection,99);assert.equal(real.accepted,true);
  const countOnly=evaluateTestQuality({...proof,resourceReceipt:undefined});assert.equal(countOnly.measuredRelevance,99);assert.equal(countOnly.resourceEfficiency,null);assert.equal(countOnly.efficiency,null);assert.equal(countOnly.accepted,false);
  const cases=[
    ['no-independent-authentication',{...proof,authenticateEvidence:undefined}],
    ['subthreshold-branch',{...proof,coverage:{...coverage,coveredBranchCount:98}}],
    ['missing-fault-trials',{...proof,faultTrials:undefined}],
    ['incomplete-inventory',{...proof,coverage:{...coverage,complete:false}}],
    ['duplicate-boundary',{...proof,outcomes:[...outcomes.slice(0,98),outcomes[0],outcomes[99]]}],
    ['duplicate-fault',{...proof,faultTrials:[...faultTrials.slice(0,99),faultTrials[0]]}],
    ['no-resource-measurement',{...proof,resourceReceipt:undefined}],
    ['subthreshold-resource',{...proof,resourceReceipt:{...resourceReceipt,usefulCpuMicros:98000},authenticateEvidence:()=>true}],
    ['wrong-run',{...proof,resourceReceipt:{...resourceReceipt,runId:'different'},authenticateEvidence:()=>true}],
    ['wrong-source',{...proof,resourceReceipt:{...resourceReceipt,sourceCommit:'e'.repeat(40)},authenticateEvidence:()=>true}],
    ['invalid-cost-denominator',{...proof,resourceReceipt:{...resourceReceipt,totalCpuMicros:0},authenticateEvidence:()=>true}],
    ['useful-cost-exceeds-total',{...proof,resourceReceipt:{...resourceReceipt,usefulCpuMicros:100001},authenticateEvidence:()=>true}],
    ['invalid-method',{...proof,resourceReceipt:{...resourceReceipt,method:'test-count'},authenticateEvidence:()=>true}],
    ['single-run-only',{...proof,repeatRuns:undefined,authenticateEvidence:()=>true}],
    ['same-run-replay',{...proof,repeatRuns:{first:repeatRuns.first,second:repeatRuns.first},authenticateEvidence:()=>true}],
    ['repeat-coverage-below-threshold',{...proof,repeatRuns:{...repeatRuns,second:{...repeatRuns.second,summary:summaryFor('synthetic-repeat-run',weaker)}},authenticateEvidence:()=>true}],
    ['repeat-wrong-source',{...proof,repeatRuns:{...repeatRuns,second:{...repeatRuns.second,summary:{...repeatRuns.second.summary,sourceCommit:'e'.repeat(40)}}},authenticateEvidence:()=>true}],
    ['repeat-unbound-test',{...proof,repeatRuns:{...repeatRuns,second:{...repeatRuns.second,outcomes:secondOutcomes.map((x,i)=>i===0?{...x,file:null}:x)}},authenticateEvidence:()=>true}],
    ['repeat-missing-case',{...proof,repeatRuns:{...repeatRuns,second:{...repeatRuns.second,outcomes:secondOutcomes.slice(1)}},authenticateEvidence:()=>true}],
  ];
  for(const [caseId,bad] of cases)measureTestCase({t,testFile:'test/testLifecycle.test.js',hypothesisId:'QUALITY-99-FAIL-CLOSED',caseId,metric:'quality acceptance',unit:'count',operator:'eq',expected:1,observe:()=>Number(evaluateTestQuality(proof).accepted),negativeControl:()=>Number(evaluateTestQuality(bad).accepted)});
});

test('measurement reporter binds the existing imported cadence test source but rejects unrelated support and spoofed files',async t=>{
 const reporter=require('../src/testMeasurementReporter');
 const helper='test/_testCadenceCore.js',name='registered imported cadence case',base={schemaVersion:1,testFile:helper,testName:name,hypothesisId:'CADENCE-SOURCE-IDENTITY',caseId:'imported-real-path',metric:'count',unit:'count',operator:'eq',expected:1,observed:1,controlObserved:0,durationMs:1,passed:true,controlFailed:true};
 const event=(type,file)=>({type,data:{file:path.resolve(file),name,line:11,nesting:0,details:{duration_ms:1},...(type==='test:diagnostic'?{message:'CRUCIBLE_TEST_MEASUREMENT:'+JSON.stringify(base)}:{})}});
 async function run(eventFile,diagnosticFile){
  const rows=[];for await(const line of reporter([event('test:diagnostic',diagnosticFile),event('test:pass',eventFile),{type:'test:summary',data:{counts:{tests:1,passed:1,failed:0,cancelled:0,skipped:0,todo:0},success:true,duration_ms:1}}]))rows.push(JSON.parse(line));return rows;
 }
 const actual=await run(helper,helper),spoofed=await run('test/testCadence.test.js',helper),arbitrary=await run('src/testCadence.js',helper);
 assert.equal(actual[0].file,helper);assert.equal(actual[0].fileSha256,require('node:crypto').createHash('sha256').update(fs.readFileSync(helper)).digest('hex'));
 assert.equal(spoofed[0].measurementStatus,'execution-only');assert.equal(arbitrary[0].file,null);
 bound(t,'registered-helper-attribution',()=>Number(actual[0].measurementStatus==='measured-claim'),()=>Number(spoofed[0].measurementStatus==='measured-claim'),'source-bound claim count');
});

test('actual Git checkout detects CRLF drift and exact scoped override restores native blob bytes',t=>{
 const {execFileSync}=require('node:child_process'),{verifyCheckoutSourceBytes}=require('../src/testMeasurementReporter');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'crucible-byte-identity-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(args,env=process.env)=>execFileSync('git',args,{cwd:root,env,stdio:['ignore','pipe','pipe']});
 git(['init','-q']);git(['config','user.name','Synthetic fixture']);git(['config','user.email','[REDACTED_EMAIL]']);git(['config','core.autocrlf','false']);
 fs.mkdirSync(path.join(root,'src'));fs.mkdirSync(path.join(root,'test'));const src='src/example.js',testFile='test/example.test.js';
 for(const p of [src,testFile])fs.writeFileSync(path.join(root,p),'first\nsecond\n');
 git(['add','src','test']);git(['commit','-qm','original bytes']);
 const checkout=autocrlf=>{for(const p of [src,testFile])fs.rmSync(path.join(root,p));git(['checkout','HEAD','--',src,testFile],{...process.env,GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'core.autocrlf',GIT_CONFIG_VALUE_0:autocrlf});return verifyCheckoutSourceBytes(root)};
 const drift=checkout('true');assert.equal(drift.checked,2);assert.deepEqual(drift.mismatches,[src,testFile]);assert.equal(drift.verified,false);
 const fixed=checkout('false');assert.equal(fixed.checked,2);assert.deepEqual(fixed.mismatches,[]);
 bound(t,'exact-checkout-bytes',()=>Number(fixed.verified),()=>Number(drift.verified),'raw Git blob identity');
});

test('automated refinement queue binds actual file bytes, repeat and original owner scope, without authorizing edits',t=>{
  const {planTestRefinementQueue}=require('../src/testLifecycle');
  const cli=require('node:child_process').spawnSync(process.execPath,['src/testLifecycle.js','refinement-queue'],{encoding:'utf8'});
  assert.equal(cli.status,1);assert.equal(cli.stdout,'');assert.match(cli.stderr,/Usage:.*refinement-queue/);
  const legacy=require('node:child_process').spawnSync(process.execPath,['src/testLifecycle.js'],{encoding:'utf8'});
  assert.equal(legacy.status,0);assert.equal(JSON.parse(legacy.stdout).retirementAuthorized,false);
  measureTestCase({t,testFile:'test/testLifecycle.test.js',hypothesisId:'REPEAT-BOUND-REFINEMENT-QUEUE',caseId:'exclusive-cli-output',metric:'stdout bytes on failed request',unit:'count',operator:'eq',expected:0,observe:()=>Buffer.byteLength(cli.stdout),negativeControl:()=>Buffer.byteLength(legacy.stdout)});
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'crucible-refinement-queue-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
  const files=['src/a.js','test/owned.test.js','test/other.test.js','test/unclaimed.test.js','test/outside.test.js'];
  for(const f of files){fs.mkdirSync(path.dirname(path.join(root,f)),{recursive:true});fs.writeFileSync(path.join(root,f),'fixture '+f);}
  const digest=f=>sha(fs.readFileSync(path.join(root,f)));
  const commit='a'.repeat(40), totals={totalLineCount:1,coveredLineCount:1,totalBranchCount:1,coveredBranchCount:1,totalFunctionCount:1,coveredFunctionCount:1};
  const coverage={complete:true,inventoryFiles:1,measuredFiles:1,missingFiles:[],...totals,perFile:[{path:files[0],sourceSha256:digest(files[0]),...totals}]};
  const run=id=>({summary:{runId:id,sourceCommit:commit,testOutcomes:4,measuredClaims:0,executionOnly:4,unattributedMeasurements:0,unverifiedClaimMeasurements:0,summary:{counts:{tests:4,passed:4},success:true},coverage},outcomes:files.slice(1).map((file,i)=>({runId:id,sourceCommit:commit,caseId:'fixture-'+i,file,fileSha256:digest(file),status:'passed',measurementStatus:'execution-only',measurements:[],durationMs:10+i}))});
  const claim=(taskId,agent,paths)=>({taskId,owner:{provider:'openai',agent},scope:{paths,regions:[]},purpose:'synthetic queue fixture',status:'active',acquiredAt:'2026-12-31T00:00:00.000Z',releasedAt:null,handedOffTo:null});
  const a=run('fixture-a'),b=run('fixture-b'),claims=[claim('owned-scope','owner-a',[files[1],files[4]]),claim('other-scope','owner-b',[files[2]])];
  const options={first:a,second:b,root,expectedCommit:commit,claims,conflicts:[],claimId:'owned-scope',approvedPaths:[files[1]]};
  const selected=planTestRefinementQueue(options);
  assert.deepEqual(selected.counts,{eligible:1,otherOwner:1,outsideApproved:1,unclaimed:1,contested:0,measured:0});
  assert.deepEqual(selected.files.map(x=>x.path),[files[1]]);
  assert.equal(selected.authorizesMutation,false);assert.equal(selected.authorizesPromotion,false);
  const rejected=bad=>{try{planTestRefinementQueue(bad);return 0;}catch{return 1;}};
  for(const [id,bad] of [['same-run',{...options,second:a}],['stale-commit',{...options,expectedCommit:'b'.repeat(40)}],['other-owner',{...options,approvedPaths:[files[2]]}],['unclaimed',{...options,approvedPaths:[files[3]]}]]){
    measureTestCase({t,testFile:'test/testLifecycle.test.js',hypothesisId:'REPEAT-BOUND-REFINEMENT-QUEUE',caseId:id,metric:'refused unsafe requests',unit:'count',operator:'eq',expected:1,observe:()=>rejected(bad),negativeControl:()=>rejected(options)});
  }
  const contested=planTestRefinementQueue({...options,approvedPaths:[files[1],files[4]],conflicts:[{id:'fixture-conflict',status:'open',contestedScope:{paths:[files[1]],regions:[]}}]});
  assert.equal(contested.counts.contested,1);assert.deepEqual(contested.files.map(x=>x.path),[files[4]]);
  measureTestCase({t,testFile:'test/testLifecycle.test.js',hypothesisId:'REPEAT-BOUND-REFINEMENT-QUEUE',caseId:'contested-isolation',metric:'isolated contested paths',unit:'count',operator:'eq',expected:1,observe:()=>contested.counts.contested,negativeControl:()=>selected.counts.contested});
  // Exercise the real CLI from an isolated tiny committed checkout; matching
  // test receipts and claims succeed, while edited governance must not route.
  const git=(args)=>require('node:child_process').execFileSync('git',args,{cwd:root,encoding:'utf8'});
  git(['init','-q']);git(['config','user.name','Synthetic fixture']);git(['config','user.email','[REDACTED_EMAIL]']);git(['config','core.autocrlf','false']);
  fs.writeFileSync(path.join(root,'AI-HANDOFF.json'),JSON.stringify({mutationClaims:claims}));
  fs.writeFileSync(path.join(root,'AI-CONFLICTS.json'),JSON.stringify({conflicts:[]}));
  git(['add','.']);git(['commit','-qm','Synthetic governed refinement fixture']);const fixtureHead=git(['rev-parse','HEAD']).trim();
  const receiptFile=(run,name)=>{const f=path.join(root,name);const rows=run.outcomes.map(x=>({...x,type:'test-outcome',sourceCommit:fixtureHead}));rows.push({...run.summary,type:'run-summary',sourceCommit:fixtureHead});fs.writeFileSync(f,rows.map(x=>JSON.stringify(x)).join('\n')+'\n');return f;};
  const f1=receiptFile(a,'proof-a.jsonl'),f2=receiptFile(b,'proof-b.jsonl');
  const invoke=()=>require('node:child_process').spawnSync(process.execPath,[path.resolve(__dirname,'../src/testLifecycle.js'),'refinement-queue',f1,f2,'owned-scope'],{cwd:root,encoding:'utf8'});
  const verified=invoke();assert.equal(verified.status,0,verified.stderr);const routed=JSON.parse(verified.stdout);assert.equal(routed.counts.eligible,2);assert.equal(routed.counts.otherOwner,1);
  fs.writeFileSync(path.join(root,'AI-HANDOFF.json'),JSON.stringify({mutationClaims:[claim('owned-scope','owner-a',files.slice(1))]}));
  const changed=invoke();assert.equal(changed.status,1);assert.equal(changed.stdout,'');assert.match(changed.stderr,/Governance evidence differs from exact HEAD/);
  measureTestCase({t,testFile:'test/testLifecycle.test.js',hypothesisId:'REPEAT-BOUND-REFINEMENT-QUEUE',caseId:'uncommitted-claim-tamper',metric:'refused modified ownership',unit:'count',operator:'eq',expected:1,observe:()=>changed.status,negativeControl:()=>verified.status});
  fs.writeFileSync(path.join(root,files[0]),'changed bytes');
  measureTestCase({t,testFile:'test/testLifecycle.test.js',hypothesisId:'REPEAT-BOUND-REFINEMENT-QUEUE',caseId:'changed-source-bytes',metric:'refused mismatched checkout',unit:'count',operator:'eq',expected:1,observe:()=>rejected(options),negativeControl:()=>Number(selected.authorizesMutation)});
});

test('automated development candidate refuses unauthorized, stale and modified governance inputs',t=>{
  const {automatedDevelopmentCandidate}=require('../src/testLifecycle');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'crucible-auto-candidate-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const testPath='test/semanticCorroboration.test.js',sourcePath='src/semanticCorroboration.js';
  for(const f of [testPath,sourcePath]){fs.mkdirSync(path.dirname(path.join(root,f)),{recursive:true});fs.copyFileSync(path.resolve(__dirname,'..',f),path.join(root,f));}
  fs.mkdirSync(path.join(root,'governingDocuments'));
  const claim={taskId:'owner-scope',owner:{provider:'openai',agent:'fixture-original-owner'},scope:{paths:[testPath],regions:[]},purpose:'isolated synthetic scope',status:'active',acquiredAt:'2026-12-31T00:00:00.000Z',releasedAt:null,handedOffTo:null};
  const plan={mutationClaims:[claim],workLedger:{items:[{id:'test-relevance',status:'pending',originatedAt:'2026-10-11',owner:'fixture',sourceLinks:[{key:'fixture',revision:'r',locator:'fixture'}]}]}};
  const files={'AI-HANDOFF.json':plan,'AI-CONFLICTS.json':{conflicts:[]},'governingDocuments/recovery-operation-policy.json':{mode:'recovery-only',permitted:['read-only diagnostics']}};
  for(const [f,v] of Object.entries(files))fs.writeFileSync(path.join(root,f),JSON.stringify(v));
  const git=args=>require('node:child_process').execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','pipe']});
  git(['init','-q']);git(['config','user.name','Synthetic fixture']);git(['config','user.email','[REDACTED_EMAIL]']);git(['config','core.autocrlf','false']);git(['add','.']);git(['commit','-qm','Synthetic candidate ownership']);
  const run=(claimId,n)=>automatedDevelopmentCandidate({root,claimId,outputDir:path.join(root,'out-'+n)});
  // If the native exact recipe is superseded, stale is the expected refusal.
  const originalHash=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,testPath))).digest('hex');
  if(['9abf165feb37e197218c2a49de8e6705d26eac68fd850f350c262c81e2eb748f','d73bfa2a10324ebab1f6e607610cf4c82f3d92eae371e7ecf92e75031ea5037b','c939c11caee034d0e095cd88f117829b50fd90ef3c503a2c9032087da2029818','e45ef5223b197cac4b2dd0577c33651db2089fa301a7fe1d6b483108461cee9d'].includes(originalHash))assert.throws(()=>run('other-scope','wrong'),/Explicit active path scope required|Unowned/);
  else assert.equal(run('other-scope','wrong').status,'stale-recipe');
  fs.writeFileSync(path.join(root,'AI-HANDOFF.json'),'{}');
  assert.throws(()=>run('owner-scope','metadata'),/Governance evidence differs/);
  fs.writeFileSync(path.join(root,'AI-HANDOFF.json'),JSON.stringify(plan));
  fs.appendFileSync(path.join(root,testPath),'\n// fixture changed\n');git(['add',testPath]);git(['commit','-qm','Changed recipe']);
  const stale=run('owner-scope','stale');assert.equal(stale.status,'stale-recipe');
  assert.equal(stale.authorizesMutation,false);assert.equal(stale.authorizesPromotion,false);
  assert.equal(fs.existsSync(path.join(root,'out-stale','automated-development-candidate.patch')),false);
  const changed=()=>{try{fs.writeFileSync(path.join(root,'AI-HANDOFF.json'),'{}');run('owner-scope','untrusted');return 0;}catch(e){assert.match(e.message,/Governance evidence differs/);return 1;}};
  measureTestCase({t,testFile:'test/testLifecycle.test.js',hypothesisId:'AUTOMATED-CANDIDATE-FAIL-CLOSED',caseId:'modified-governance-refused',metric:'ownership refusal',unit:'count',operator:'eq',expected:1,observe:changed,negativeControl:()=>Number(stale.authorizesMutation)});
});
