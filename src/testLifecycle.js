'use strict';

const fs = require('node:fs');
const path = require('node:path');

const STATES = Object.freeze(['active', 'challenged', 'reduced-cadence', 'archived', 'superseded', 'obsolete']);
const EVOLUTION_KIND = 'test-evolution-candidate';
const crypto = require('node:crypto');

function text(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must be non-empty text.`);
  return value.trim();
}
function iso(value, label) {
  text(value, label);
  if (!Number.isFinite(Date.parse(value))) throw new Error(`${label} must be an ISO timestamp.`);
}

function validateEntry(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('test lifecycle entry must be an object.');
  const state = text(value.state, 'state');
  if (!STATES.includes(state)) throw new Error(`test lifecycle state must be one of: ${STATES.join(', ')}.`);
  const entry = {
    test: text(value.test, 'test'),
    state,
    hypothesisId: text(value.hypothesisId, 'hypothesisId'),
    successorHypothesisId: value.successorHypothesisId ? text(value.successorHypothesisId, 'successorHypothesisId') : null,
    evidence: Array.isArray(value.evidence) ? value.evidence.map((item) => text(item, 'evidence item')) : [],
    reason: text(value.reason, 'reason'),
    reviewedAt: value.reviewedAt,
    ...(value.verificationRef ? { verificationRef:text(value.verificationRef,'verificationRef') } : {}),
  };
  iso(entry.reviewedAt, 'reviewedAt');
  if ((state === 'superseded' || state === 'obsolete') && !entry.successorHypothesisId && !entry.evidence.length) throw new Error('superseded/obsolete tests require a successor hypothesis or explicit evidence.');
  return Object.freeze(entry);
}

function readTestLifecycle(file) {
  if (!file || !fs.existsSync(file)) return { schemaVersion:1, tests:[] };
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (value.schemaVersion !== 1 || !Array.isArray(value.tests)) throw new Error('test lifecycle registry is invalid.');
  const tests = value.tests.map(validateEntry);
  if (new Set(tests.map(entry => entry.test)).size !== tests.length) throw new Error('Duplicate test lifecycle entries are forbidden.');
  return { schemaVersion:1, tests };
}

function executableTests(tests, { registryFile = path.join('governingDocuments', 'test-lifecycle.json'), includeHistorical = false, verifyDisposition } = {}) {
  const registry = readTestLifecycle(registryFile);
  const byTest = new Map(registry.tests.map((entry) => [entry.test, entry]));
  const selected = [], skipped = [], challenged = [];
  for (const test of tests) {
    const lifecycle = byTest.get(test);
    if (!lifecycle || lifecycle.state === 'active') selected.push(test);
    else if (lifecycle.state === 'challenged') { selected.push(test); challenged.push(lifecycle); }
    else if (includeHistorical) selected.push(test);
    else {
      // Old labels and caller-written strings cannot remove protection from routine execution.
      // The existing independent authority must authenticate the exact disposition receipt.
      let accepted=false;
      try { accepted=!!lifecycle.verificationRef && typeof verifyDisposition==='function' && verifyDisposition(lifecycle.verificationRef,lifecycle)===true; } catch (_) { accepted=false; }
      if (accepted) skipped.push(lifecycle);
      else { selected.push(test); challenged.push(lifecycle); }
    }
  }
  return { selected, skipped, challenged };
}

function marginalUtilityAssessment({ test, uniqueFailures = 0, uniqueBoundaries = 0, uniquePlatforms = 0, historicalRegressions = 0, overlapRatio = 0, executionMs = 0, storageBytes = 0, flakyRate = 0 }) {
  text(test, 'test');
  const values = { uniqueFailures, uniqueBoundaries, uniquePlatforms, historicalRegressions, overlapRatio, executionMs, storageBytes, flakyRate };
  for (const [label, value] of Object.entries(values)) if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error(`${label} must be a non-negative finite number.`);
  if (overlapRatio > 1 || flakyRate > 1) throw new Error('overlapRatio and flakyRate must be between 0 and 1.');
  const uniqueProtection = uniqueFailures + uniqueBoundaries + uniquePlatforms + historicalRegressions;
  return Object.freeze({ test, ...values, uniqueProtection, redundant: uniqueProtection === 0 && overlapRatio === 1 });
}

function proposeTestDisposition({ entry, assessment, preservedCoverage, reason, reviewedAt = new Date().toISOString() }) {
  const current = validateEntry(entry); iso(reviewedAt, 'reviewedAt'); text(reason, 'reason');
  if (typeof preservedCoverage !== 'boolean') throw new Error('preservedCoverage must be explicit.');
  if (!assessment || assessment.test !== current.test) throw new Error('marginal utility assessment must match the test.');
  if (!preservedCoverage) return Object.freeze({ proposedState:'active', reason:'Coverage would be lost; keep active.', current, assessment });
  if (assessment.uniqueProtection > 0) return Object.freeze({ proposedState:'active', reason:'Unique protection remains; keep active.', current, assessment });
  // A scalar overlap claim is triage, not evidence. Preserve current execution until a
  // boundary-by-boundary measurement comparison is independently accepted.
  return Object.freeze({ proposedState:'challenged', reason:'Overlap is unverified; measured successor comparison and independent acceptance required: '+reason, current, assessment, reviewedAt });
}

function reactivateFromEvidence({ entry, evidence, reason, reviewedAt = new Date().toISOString() }) {
  const current = validateEntry(entry); text(evidence, 'evidence'); text(reason, 'reason'); iso(reviewedAt, 'reviewedAt');
  if (!['archived','reduced-cadence','superseded','obsolete'].includes(current.state)) throw new Error('reactivation applies only to non-routine tests.');
  return validateEntry({ ...current, state:'challenged', evidence:[...current.evidence, evidence], reason, reviewedAt });
}

function stableSha(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function testEvolutionCandidate({ projectId, test, hypothesisId, successorHypothesisId, currentCoverage, proposedCoverage, currentCost, proposedCost, evidenceOutcomeIds, claimBoundary, observedAt = new Date().toISOString() }) {
  text(projectId, 'projectId'); text(test, 'test'); text(hypothesisId, 'hypothesisId'); text(successorHypothesisId, 'successorHypothesisId'); text(claimBoundary, 'claimBoundary'); iso(observedAt, 'observedAt');
  for (const [label, value] of Object.entries({ currentCoverage, proposedCoverage, currentCost, proposedCost })) if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error(`${label} must be a non-negative finite number.`);
  if (!Array.isArray(evidenceOutcomeIds) || evidenceOutcomeIds.length < 2 ||
      evidenceOutcomeIds.some(id => typeof id !== 'string' || !id.trim() || id !== id.trim()) ||
      new Set(evidenceOutcomeIds).size !== evidenceOutcomeIds.length)
    throw new Error('test evolution requires at least two distinct, non-empty canonical outcome evidence ids.');
  // This is a shape/uniqueness gate only. The existing independent scientific
  // verifier must authenticate each actual outcome and its experiment boundary.
  if (proposedCoverage < currentCoverage) throw new Error('test evolution cannot reduce measured coverage within the declared boundary.');
  if (proposedCoverage === currentCoverage && proposedCost >= currentCost) throw new Error('test evolution must improve coverage or reduce execution cost without reducing coverage.');
  const evidence = { test, hypothesisId, successorHypothesisId, currentCoverage, proposedCoverage, currentCost, proposedCost, evidenceOutcomeIds:[...new Set(evidenceOutcomeIds)].sort(), claimBoundary };
  return Object.freeze({
    schemaVersion:1,
    classification:'Insufficient Evidence',
    id:`test-evolution-candidate-${stableSha(evidence)}`,
    projectId,
    claim:`Within ${claimBoundary}, successor ${successorHypothesisId} preserves or improves measured coverage (${currentCoverage} -> ${proposedCoverage}) while test execution cost changes from ${currentCost} to ${proposedCost}.`,
    claimBoundary,
    generalizationBoundary:'A test may be superseded only after the successor is scientifically verified within this exact boundary. Failed or incomplete replacement proof leaves the existing test active.',
    kind:EVOLUTION_KIND,
    provenance:{
      sourceType:'adaptive-test-outcome-analysis', sourceId:`test-evolution:${stableSha(evidence)}`, retrievedAt:observedAt,
      author:'the-crucible-adaptive-testing', license:'project-private-test-evidence', contentSha256:stableSha(evidence), lifecycleStage:'test-evolution-candidate',
    },
    createdAt:observedAt,
  });
}

const MEASUREMENT_PREFIX='CRUCIBLE_TEST_MEASUREMENT:';
const COMPARATORS=Object.freeze({eq:(a,b)=>a===b,gte:(a,b)=>a>=b,lte:(a,b)=>a<=b});
function finite(value,label) { if(typeof value!=='number'||!Number.isFinite(value)) throw new Error(label+' must be finite numeric evidence.'); return value; }
function identifier(value,label) { const x=text(value,label); if(x.length>200||/[\r\n\x00-\x1f]/.test(x)) throw new Error(label+' is not a bounded identifier.'); return x; }
// The one imported cadence test module is registered in the existing test
// entry point, but is not a second independently discovered test file.
function isTestSourcePath(value) {
  return typeof value==='string'&&!value.split('/').includes('..')&&
    (value==='test/_testCadenceCore.js'||/^test\/[A-Za-z0-9_.\/-]+\.test\.(?:js|cjs)$/.test(value));
}
function validateMeasurement(m) {
  if(!m||m.schemaVersion!==1) throw new Error('Test measurement schema invalid.');
  const r={schemaVersion:1,testFile:identifier(m.testFile,'testFile'),testName:identifier(m.testName,'testName'),hypothesisId:identifier(m.hypothesisId,'hypothesisId'),caseId:identifier(m.caseId,'caseId'),metric:identifier(m.metric,'metric'),unit:identifier(m.unit,'unit'),operator:m.operator,expected:finite(m.expected,'expected'),observed:finite(m.observed,'observed'),controlObserved:finite(m.controlObserved,'controlObserved'),durationMs:finite(m.durationMs,'durationMs')};
  if(!isTestSourcePath(r.testFile))throw new Error('Measurement must bind an existing repository test path.');
  if(!Object.hasOwn(COMPARATORS,r.operator)||r.durationMs<0)throw new Error('Measurement comparison or duration invalid.');
  r.passed=COMPARATORS[r.operator](r.observed,r.expected);r.controlFailed=!COMPARATORS[r.operator](r.controlObserved,r.expected);
  if(m.passed!==r.passed||m.controlFailed!==r.controlFailed)throw new Error('Measurement outcome must be derived, not asserted.');
  return Object.freeze(r);
}
function measureTestCase({t,testFile,hypothesisId,caseId,metric,unit,operator,expected,observe,negativeControl}) {
  if(!t||typeof t.diagnostic!=='function'||typeof observe!=='function'||typeof negativeControl!=='function')throw new Error('Measurement requires an actual test context, observer and negative control.');
  if(!Object.hasOwn(COMPARATORS,operator))throw new Error('Unknown measurement comparator.');
  finite(expected,'expected');
  const started=performance.now(),observed=finite(observe(),'observed'),controlObserved=finite(negativeControl(),'controlObserved');
  const r=validateMeasurement({schemaVersion:1,testFile,testName:t.name,hypothesisId,caseId,metric,unit,operator,expected,observed,controlObserved,durationMs:performance.now()-started,passed:COMPARATORS[operator](observed,expected),controlFailed:!COMPARATORS[operator](controlObserved,expected)});
  t.diagnostic(MEASUREMENT_PREFIX+JSON.stringify(r));
  if(!r.passed||!r.controlFailed)throw new Error('Measured expectation or negative control failed: '+r.caseId);
  return r;
}
function measurementRun(run,label) {
  if(!run||typeof run!=='object')throw new Error(label+' run required.');
  const runId=identifier(run.runId,label+' runId');
  if(!/^[a-f0-9]{40}$/.test(run.commitSha||'')||!/^[a-f0-9]{64}$/.test(run.sourceSha256||''))throw new Error(label+' requires exact source and run identity.');
  if(!Array.isArray(run.measurements)||!run.measurements.length)throw new Error(label+' must have measured cases.');
  const measurements=run.measurements.map(validateMeasurement);
  if(new Set(measurements.map(m=>m.caseId)).size!==measurements.length||measurements.some(m=>!m.passed||!m.controlFailed))throw new Error(label+' contains duplicate or unproven case boundaries.');
  const boundary=m=>JSON.stringify([m.caseId,m.metric,m.unit,m.operator,m.expected]);
  return {runId,commitSha:run.commitSha,sourceSha256:run.sourceSha256,measurements,boundaries:new Set(measurements.map(boundary)),cost:measurements.reduce((n,m)=>n+m.durationMs,0)};
}
function measuredEvolutionCandidate({projectId,test,hypothesisId,successorHypothesisId,baseline,successor,claimBoundary,observedAt=new Date().toISOString()}) {
  const a=measurementRun(baseline,'baseline'),b=measurementRun(successor,'successor');
  if(a.runId===b.runId||a.sourceSha256===b.sourceSha256)throw new Error('Consolidation needs distinct baseline and successor run/source identities.');
  if(a.measurements.some(m=>m.testFile!==test||m.hypothesisId!==hypothesisId)||b.measurements.some(m=>m.hypothesisId!==successorHypothesisId))throw new Error('Measurement runs do not bind the stated test/hypothesis lineage.');
  if([...a.boundaries].some(boundary=>!b.boundaries.has(boundary)))throw new Error('Consolidation loses a measured legacy failure boundary.');
  const outcomeId=run=>'measured-run-'+stableSha({runId:run.runId,commitSha:run.commitSha,sourceSha256:run.sourceSha256,measurements:run.measurements});
  return testEvolutionCandidate({projectId,test,hypothesisId,successorHypothesisId,currentCoverage:a.boundaries.size,proposedCoverage:b.boundaries.size,currentCost:a.cost,proposedCost:b.cost,evidenceOutcomeIds:[outcomeId(a),outcomeId(b)],claimBoundary,observedAt});
}

function transitionFromVerifiedEvolution({ current, verifiedRecord, comparison, authenticateRecord, reviewedAt = new Date().toISOString() }) {
  const entry=validateEntry(current);
  if(!verifiedRecord||verifiedRecord.state!=='verified'||verifiedRecord.candidate?.kind!==EVOLUTION_KIND)throw new Error('test lifecycle evolution requires a scientifically verified test-evolution candidate.');
  if(!comparison||comparison.test!==entry.test||comparison.hypothesisId!==entry.hypothesisId)throw new Error('Measured comparison must exactly bind the current test and hypothesis.');
  const expected=measuredEvolutionCandidate(comparison);
  const {validateCandidate,validateProof,REQUIRED_GATES}=require('./repairLearningGateway');
  const actual=validateCandidate(verifiedRecord.candidate),proof=validateProof(verifiedRecord.proof);
  if(actual.id!==expected.id||actual.provenance.contentSha256!==expected.provenance.contentSha256||actual.claim!==expected.claim||
     proof.candidateId!==actual.id||proof.projectId!==actual.projectId||proof.testedProperty!==actual.claim||proof.experimentBoundary!==actual.claimBoundary||proof.contradictionResult!=='none'||
     REQUIRED_GATES.some(g=>verifiedRecord.gates?.[g]!==true))throw new Error('Scientific proof does not bind this measured comparison or all required gates.');
  if(typeof authenticateRecord!=='function'||authenticateRecord(verifiedRecord,comparison)!==true)throw new Error('Independent authenticated record and measurement receipts required.');
  return validateEntry({...entry,state:'superseded',successorHypothesisId:comparison.successorHypothesisId,verificationRef:actual.id,evidence:[...entry.evidence,'verified:'+actual.id],reason:'Scientifically verified measured successor: '+actual.claim,reviewedAt});
}

module.exports = { STATES, EVOLUTION_KIND, validateEntry, readTestLifecycle, executableTests, marginalUtilityAssessment, proposeTestDisposition, reactivateFromEvidence, testEvolutionCandidate, transitionFromVerifiedEvolution, MEASUREMENT_PREFIX, validateMeasurement, measureTestCase, measuredEvolutionCandidate };


// Read-only maintenance inventory. Missing review evidence is a gap, never permission
// to retire a test. Exact duplicates are review candidates, not coverage equivalence.
function lifecycleAudit({root = process.cwd(), now = Date.now(), maxAgeDays = 30} = {}) {
  const files = fs.readdirSync(path.join(root,'test')).filter(f => /\.test\.(?:js|cjs)$/.test(f)).sort().map(f => `test/${f}`);
  const registry = readTestLifecycle(path.join(root,'governingDocuments','test-lifecycle.json'));
  const byTest = new Map(registry.tests.map(entry => [entry.test,entry]));
  const groups = new Map();
  for (const file of files) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');
    groups.set(hash,[...(groups.get(hash)||[]),file]);
  }
  return {schemaVersion:1,testFiles:files.length,registryPresent:fs.existsSync(path.join(root,'governingDocuments','test-lifecycle.json')),
    unreviewed:files.filter(file => !byTest.has(file)),
    staleReviews:registry.tests.filter(entry => now-Date.parse(entry.reviewedAt)>maxAgeDays*86400000).map(entry=>entry.test),
    missingTests:registry.tests.filter(entry=>!files.includes(entry.test)).map(entry=>entry.test),
    exactDuplicateCandidates:[...groups.values()].filter(group=>group.length>1),
    retirementAuthorized:false};
}
module.exports.lifecycleAudit = lifecycleAudit;
if (require.main === module && !['refinement-queue','development-candidate'].includes(process.argv[2])) console.log(JSON.stringify(lifecycleAudit(), null, 2));

// Owner's minimum quality target. Missing empirical data is unknown, not a pass.
// "Efficiency" is useful nonduplicate measured test executions / all executions;
// duration and resource cost must also be measured against the predecessor before
// claiming a performance improvement. Negative controls are not a mutation score.
// Repeat qualification checks two real, distinct run receipts against the same
// source. It never pools coverage across runtimes: a varying instrumentation
// denominator is retained, and the lower observed percentage is the floor.
function compareTestVerificationRuns(first,second) {
  const fail=reason=>({verified:false,reason,coverageFloor:null});
  const kinds=['Line','Branch','Function'];
  function inspect(run) {
    const summary=run?.summary,rows=run?.outcomes,coverage=summary?.coverage,counts=summary?.summary?.counts;
    if(!summary||!/^[a-f0-9]{40}$/.test(summary.sourceCommit||'')||typeof summary.runId!=='string'||!summary.runId||!Array.isArray(rows)||!rows.length||
        summary.testOutcomes!==rows.length||counts?.tests!==rows.length||counts.passed!==rows.length||summary.summary.success!==true||
        summary.unattributedMeasurements!==0||summary.unverifiedClaimMeasurements!==0)throw Error('incomplete outcome receipt');
    if(coverage?.complete!==true||!Array.isArray(coverage.perFile)||coverage.perFile.length!==coverage.inventoryFiles||coverage.measuredFiles!==coverage.inventoryFiles||coverage.missingFiles?.length!==0)throw Error('incomplete source inventory');
    const source=new Map(),countsByKind={};
    for(const kind of kinds)countsByKind[kind]=[0,0];
    for(const f of coverage.perFile){
      if(typeof f.path!=='string'||!f.path.startsWith('src/')||f.path.split('/').includes('..')||source.has(f.path)||!/^[a-f0-9]{64}$/.test(f.sourceSha256||''))throw Error('invalid source identity');
      source.set(f.path,[f.sourceSha256,f.totalLineCount]);
      for(const kind of kinds){const n=f['covered'+kind+'Count'],d=f['total'+kind+'Count'];if(!Number.isSafeInteger(n)||!Number.isSafeInteger(d)||n<0||n>d)throw Error('invalid coverage denominator');countsByKind[kind][0]+=n;countsByKind[kind][1]+=d;}
    }
    const percentages={};
    for(const kind of kinds){const [n,d]=countsByKind[kind];if(d<=0||n!==coverage['covered'+kind+'Count']||d!==coverage['total'+kind+'Count'])throw Error('coverage total mismatch');percentages[kind==='Branch'?'branches':kind.toLowerCase()+'s']=100*n/d;}
    const cases=new Map();let measured=0;
    for(const row of rows){
      if(row.runId!==summary.runId||row.sourceCommit!==summary.sourceCommit||typeof row.caseId!=='string'||!row.caseId||cases.has(row.caseId)||!isTestSourcePath(row.file)||!/^[a-f0-9]{64}$/.test(row.fileSha256||'')||row.status!=='passed'||!Array.isArray(row.measurements))throw Error('unbound, duplicate or nonpassing case');
      let boundaries=[];
      if(row.measurementStatus==='measured-claim'){
        measured++;
        if(!row.measurements.length)throw Error('missing controlled claim');
        boundaries=row.measurements.map(validateMeasurement).map(m=>{if(!m.passed||!m.controlFailed||m.testFile!==row.file)throw Error('unproven or unrelated controlled claim');return JSON.stringify([m.hypothesisId,m.caseId,m.metric,m.unit,m.operator,m.expected]);}).sort();
        if(new Set(boundaries).size!==boundaries.length)throw Error('duplicate controlled claim');
      }else if(row.measurementStatus!=='execution-only'||row.measurements.length)throw Error('unverified controlled claim');
      cases.set(row.caseId,JSON.stringify([row.file,row.fileSha256,row.status,row.measurementStatus,boundaries]));
    }
    if(measured!==summary.measuredClaims||rows.length-measured!==summary.executionOnly)throw Error('measurement counts mismatch');
    return {summary,source,cases,percentages};
  }
  const equalMap=(a,b)=>a.size===b.size&&[...a].every(([k,v])=>b.has(k)&&JSON.stringify(v)===JSON.stringify(b.get(k)));
  try {
    const a=inspect(first),b=inspect(second);
    if(a.summary.runId===b.summary.runId)return fail('repeat must have distinct actual run identity');
    if(a.summary.sourceCommit!==b.summary.sourceCommit||!equalMap(a.source,b.source))return fail('repeat source inventory differs');
    if(!equalMap(a.cases,b.cases))return fail('repeat case identity, outcome or measured boundary differs');
    return {verified:true,sourceCommit:a.summary.sourceCommit,runIds:[a.summary.runId,b.summary.runId],testOutcomes:a.cases.size,measuredClaims:a.summary.measuredClaims,coverageFloor:Object.fromEntries(Object.keys(a.percentages).map(k=>[k,Math.min(a.percentages[k],b.percentages[k])]))};
  } catch(error){return fail(error.message);}
}
function evaluateTestQuality({coverage, outcomes, faultTrials, resourceReceipt, repeatRuns, independentRecord, authenticateEvidence}={}) {
  const threshold=99;
  function ratio(n,d) {
    return Number.isSafeInteger(n)&&Number.isSafeInteger(d)&&d>0&&n>=0&&n<=d?100*n/d:null;
  }
  const coveragePercent={lines:ratio(coverage?.coveredLineCount,coverage?.totalLineCount),
    branches:ratio(coverage?.coveredBranchCount,coverage?.totalBranchCount),
    functions:ratio(coverage?.coveredFunctionCount,coverage?.totalFunctionCount)};
  const seen=new Set();let useful=0,duplicate=0;
  if(Array.isArray(outcomes))for(const row of outcomes){
    if(row.status!=='passed'||row.measurementStatus!=='measured-claim'||!Array.isArray(row.measurements)||!row.measurements.length)continue;
    let boundaries;
    try {boundaries=row.measurements.map(validateMeasurement).map(m=>{
      if(!m.passed||!m.controlFailed)throw Error('unproven');
      return JSON.stringify([m.hypothesisId,m.caseId,m.metric,m.unit,m.operator,m.expected]);
    });}catch{continue}
    if(new Set(boundaries).size!==boundaries.length||boundaries.some(k=>seen.has(k))){duplicate++;continue}
    for(const key of boundaries)seen.add(key);useful++;
  }
  const measuredRelevance=Array.isArray(outcomes)?ratio(useful,outcomes.length):null;
  // Executed-case relevance is not resource efficiency. Require an independently
  // measured total and attributed useful CPU budget from an isolated evaluation
  // of this exact run, including runner/duplicate/unmeasured cost. No inference
  // from test counts, wall time, or a self-asserted percentage.
  const runBound=resourceReceipt?.method==='isolated-cpu-attribution-v1'&&
    typeof resourceReceipt.runId==='string'&&resourceReceipt.runId.trim().length>0&&
    /^[a-f0-9]{40}$/.test(resourceReceipt.sourceCommit||'')&&/^[a-f0-9]{64}$/.test(resourceReceipt.receiptSha256||'')&&
    Array.isArray(outcomes)&&outcomes.length>0&&outcomes.every(r=>r.runId===resourceReceipt.runId&&r.sourceCommit===resourceReceipt.sourceCommit);
  const resourceEfficiency=runBound?ratio(resourceReceipt.usefulCpuMicros,resourceReceipt.totalCpuMicros):null;
  // Only distinct, explicitly executed, source-bound fault trials count. A
  // passing original baseline and a detected deliberately faulty variant are
  // required; a skipped, timed-out, or invalid trial is not a detected fault.
  const trials=Array.isArray(faultTrials)?faultTrials:[];const ids=new Set();let detected=0;
  for(const f of trials){
    if(typeof f?.id!=='string'||!f.id||ids.has(f.id)){return {threshold,coveragePercent,measuredRelevance,resourceEfficiency,efficiency:resourceEfficiency,faultDetection:null,useful,duplicate,accepted:false,reason:'duplicate or invalid fault trial'};}
    ids.add(f.id);
    if(f.baselinePassed===true&&f.faultExecuted===true&&f.faultDetected===true&&
       /^[a-f0-9]{64}$/.test(f.baselineSha256||'')&&/^[a-f0-9]{64}$/.test(f.faultSha256||'')&&f.baselineSha256!==f.faultSha256)detected++;
  }
  const faultDetection=ratio(detected,trials.length);
  const repeat=compareTestVerificationRuns(repeatRuns?.first,repeatRuns?.second);
  // The pair must include the exact primary evidence used by this evaluator;
  // a green pair from a different run cannot authorize the current run.
  const primary=repeatRuns?.first;
  const repeatedEvidenceMatches=repeat.verified&&primary.outcomes===outcomes&&primary.summary.coverage===coverage;
  const metrics=[...Object.values(coveragePercent),measuredRelevance,resourceEfficiency,faultDetection];
  const repeatTargetsMet=repeatedEvidenceMatches&&Object.values(repeat.coverageFloor).every(v=>v>=threshold);
  return {threshold,coveragePercent,measuredRelevance,resourceEfficiency,efficiency:resourceEfficiency,faultDetection,useful,duplicate,
    coverageComplete:coverage?.complete===true,repeatVerified:repeatedEvidenceMatches,repeatCoverageFloor:repeatedEvidenceMatches?repeat.coverageFloor:null,
    measuredTargetsMet:coverage?.complete===true&&repeatTargetsMet&&metrics.every(v=>v!==null&&v>=threshold),
    accepted:coverage?.complete===true&&repeatTargetsMet&&metrics.every(v=>v!==null&&v>=threshold)&&!!independentRecord&&typeof authenticateEvidence==='function'&&authenticateEvidence(independentRecord,{coverage,outcomes,faultTrials,resourceReceipt,repeatRuns})===true};
}
module.exports.evaluateTestQuality=evaluateTestQuality;
module.exports.isTestSourcePath=isTestSourcePath;
module.exports.compareTestVerificationRuns=compareTestVerificationRuns;

// Read-only batch selection from two actual, source-bound full runs. This is
// diagnostic routing, never a claim acquisition or acceptance of test quality.
function planTestRefinementQueue({first,second,root=process.cwd(),expectedCommit,claims,conflicts,claimId,approvedPaths}) {
  const repeat=compareTestVerificationRuns(first,second);
  if(!repeat.verified||repeat.sourceCommit!==expectedCommit)throw Error('Refinement needs two distinct exact-current full receipts: '+repeat.reason);
  if(!Array.isArray(approvedPaths)||approvedPaths.some(file=>!isTestSourcePath(file)))throw Error('Explicit test-only paths required');
  const {testRefinementOwnership}=require('./repairLearningGateway');
  const ownership=testRefinementOwnership({claims,conflicts,claimId,approvedPaths});
  const approved=new Set(approvedPaths);
  const base=fs.realpathSync(root),hashes=new Map();
  function exactHash(relative,expected) {
    if(relative.split('/').some(p=>!p||p==='.'||p==='..')||path.isAbsolute(relative))throw Error('Unsafe evidence path');
    const file=path.join(base,...relative.split('/'));
    if(!hashes.has(relative)){
      if(!fs.lstatSync(file).isFile()||fs.realpathSync(file)!==file)throw Error('Nonregular or linked evidence path: '+relative);
      hashes.set(relative,crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
    }
    if(hashes.get(relative)!==expected)throw Error('Evidence bytes do not match checkout: '+relative);
  }
  const liveSource=fs.readdirSync(path.join(base,'src'),{recursive:true}).filter(x=>typeof x==='string'&&/\.(?:js|cjs|mjs)$/.test(x)).map(x=>'src/'+x.split(path.sep).join('/')).sort();
  const reported=first.summary.coverage.perFile.map(x=>x.path).sort();
  if(JSON.stringify(liveSource)!==JSON.stringify(reported))throw Error('Incomplete checkout source inventory');
  for(const f of first.summary.coverage.perFile)exactHash(f.path,f.sourceSha256);
  const secondById=new Map(second.outcomes.map(x=>[x.caseId,x]));
  const counts={eligible:0,otherOwner:0,outsideApproved:0,unclaimed:0,contested:0,measured:0}, byFile=new Map();
  for(const row of first.outcomes){
    exactHash(row.file,row.fileSha256);
    if(row.measurementStatus==='measured-claim'){counts.measured++;continue;}
    const holder=ownership.ownerOf(row.file);
    if(holder!==claimId){counts[holder?'otherOwner':'unclaimed']++;continue;}
    if(!approved.has(row.file)){counts.outsideApproved++;continue;}
    if(ownership.blocked.has(row.file)){counts.contested++;continue;}
    counts.eligible++;
    const paired=secondById.get(row.caseId);
    const durations=[row.durationMs,paired.durationMs];
    if(durations.some(x=>typeof x!=='number'||!Number.isFinite(x)||x<0))throw Error('Missing actual timing for '+row.caseId);
    const group=byFile.get(row.file)||{path:row.file,executionOnly:0,caseIds:[],meanSummedCaseDurationMs:0};
    group.executionOnly++;group.caseIds.push(row.caseId);group.meanSummedCaseDurationMs+=(durations[0]+durations[1])/2;byFile.set(row.file,group);
  }
  const files=[...byFile.values()].map(x=>({...x,caseIds:x.caseIds.sort()})).sort((a,b)=>b.meanSummedCaseDurationMs-a.meanSummedCaseDurationMs||a.path.localeCompare(b.path));
  return {sourceCommit:expectedCommit,runIds:repeat.runIds,coverageFloor:repeat.coverageFloor,counts,files,rankingBasis:'Mean of two summed individual case durations; not CPU, wall-clock, priority override, or evidence of efficiency.',authorizesMutation:false,authorizesPromotion:false};
}
module.exports.planTestRefinementQueue=planTestRefinementQueue;

if(require.main===module&&process.argv[2]==='refinement-queue'){
  try{
    const [firstFile,secondFile,claimId]=process.argv.slice(3);
    if(!firstFile||!secondFile||!claimId)throw Error('Usage: node src/testLifecycle.js refinement-queue <first.jsonl> <second.jsonl> <existing-claim-id>');
    const root=process.cwd(),git=require('node:child_process').execFileSync,head=git('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
    if(!require('./testMeasurementReporter').verifyCheckoutSourceBytes(root).verified)throw Error('Source/test checkout bytes differ from HEAD');
    const policyFile=file=>{
      const bytes=git('git',['show',head+':'+file],{cwd:root,maxBuffer:16*1024*1024});
      if(!bytes.equals(fs.readFileSync(path.join(root,file))))throw Error('Governance evidence differs from exact HEAD: '+file);
      return JSON.parse(bytes.toString('utf8'));
    };
    const handoff=policyFile('AI-HANDOFF.json');
    const claim=handoff.mutationClaims.find(x=>x.taskId===claimId&&x.status==='active');
    if(!claim)throw Error('No active claim');
    const read=file=>{
      const rows=fs.readFileSync(file,'utf8').trim().split(/\r?\n/).map(JSON.parse);
      const summary=rows.filter(x=>x.type==='run-summary');
      if(summary.length!==1)throw Error('Expected exactly one run summary');
      return {summary:summary[0],outcomes:rows.filter(x=>x.type==='test-outcome')};
    };
    const conflictLedger=policyFile('AI-CONFLICTS.json');
    const result=planTestRefinementQueue({first:read(firstFile),second:read(secondFile),root,expectedCommit:head,claims:handoff.mutationClaims,conflicts:conflictLedger.conflicts,claimId,approvedPaths:claim.scope.paths.filter(isTestSourcePath)});
    console.log(JSON.stringify(result,null,2));
  }catch(error){console.error(error.message);process.exitCode=1;}
}

// A narrow, reviewed, exact-byte recipe. It can generate a test-only development
// candidate, test it and deliberately altered source in a disposable archive;
// it never applies the patch to the checkout or grants production authority.
const NUMERIC_REFINEMENT_RECIPE=Object.freeze({
  id:'test-relevance-semantic-numeric-controls-v1',
  workId:'test-relevance',
  testPath:'test/semanticCorroboration.test.js',
  sourcePath:'src/semanticCorroboration.js',
  testSha256:'9abf165feb37e197218c2a49de8e6705d26eac68fd850f350c262c81e2eb748f',
  sourceSha256:'7149904f876258c4e1694ee18e18d8f175b0940b39d6fc6ec6afc4368f170630',
  failureMarker:'never corroborates across different numbers; numeric fingerprint',
  faultVariants:source=>{
    const line="const numbers = tokens.filter((token) => /^\\d+(?:\\.\\d+)?$/.test(token.replace(/\\.$/, ''))).map((token) => token.replace(/\\.$/, '')).sort();";
    return [['unsorted-numbers',replaceExactly(source,line,line.replace('.sort();',';'))],['deduplicated-numbers',replaceExactly(source,line,line.replace('tokens.filter(','[...new Set(tokens.filter(').replace('.sort();',')].sort();'))]];
  },
  marker:"test('never corroborates across different numbers', () => {",
  replacement:"test('never corroborates across different numbers; numeric fingerprint ordering and multiplicity are controlled', (t) => {",
  closing:"  assert.match(decision.reason, /different numbers/);\n});",
  controls:`  assert.match(decision.reason, /different numbers/);
  const { measureTestCase }=require('../src/testLifecycle');
  const first=claimFingerprint('The retry policy uses 5 attempts and 3 seconds.');
  const reordered=claimFingerprint('The retry policy uses 3 seconds and 5 attempts.');
  const repeated=claimFingerprint('The policy uses 5 attempts, 3 seconds and 3 warnings.');
  const distinct=claimFingerprint('The policy uses 5 attempts, 3 seconds and 4 warnings.');
  assert.deepEqual(first.numbers,['3','5']);
  assert.deepEqual(reordered.numbers,['3','5']);
  assert.deepEqual(repeated.numbers,['3','3','5']);
  assert.deepEqual(distinct.numbers,['3','4','5']);
  const measured=(caseId,expected,observed,negativeControl)=>measureTestCase({t,testFile:'test/semanticCorroboration.test.js',hypothesisId:'NUMERIC-FINGERPRINT-MULTISET',caseId,metric:'numeric fingerprint observation',unit:'count',operator:'eq',expected,observe:()=>observed,negativeControl:()=>negativeControl});
  measured('sorted-numeric-identity',1,Number(first.numbers.join(',')===reordered.numbers.join(',')),Number(first.numbers.join(',')===distinct.numbers.join(',')));
  measured('retained-numeric-occurrences',2,repeated.numbers.filter(n=>n==='3').length,distinct.numbers.filter(n=>n==='3').length);
});`,
});

const LEXICAL_REFINEMENT_RECIPE=Object.freeze({
  id:'test-relevance-semantic-lexical-controls-v2',
  workId:'test-relevance',
  testPath:'test/semanticCorroboration.test.js',
  sourcePath:'src/semanticCorroboration.js',
  testSha256:'d73bfa2a10324ebab1f6e607610cf4c82f3d92eae371e7ecf92e75031ea5037b',
  sourceSha256:'7149904f876258c4e1694ee18e18d8f175b0940b39d6fc6ec6afc4368f170630',
  failureMarker:'a double negative reads as affirmative rather than negative; contraction and decimal boundaries',
  faultVariants:source=>[
    ['contracted-negation',replaceExactly(source,".replace(/n't\\b/g, ' not')",'')],
    ['fractional-number',replaceExactly(source,'/^\\d+(?:\\.\\d+)?$/','/^\\d+$/')],
  ],
  marker:"test('a double negative reads as affirmative rather than negative', () => {",
  replacement:"test('a double negative reads as affirmative rather than negative; contraction and decimal boundaries', (t) => {",
  closing:"  assert.equal(claimFingerprint('The call succeeds.').negated, false);\n});",
  controls:"  assert.equal(claimFingerprint('The call succeeds.').negated, false);\n  const {measureTestCase}=require('../src/testLifecycle');\n  const contracted=claimFingerprint(\"The call doesn't fail.\");\n  const affirmative=claimFingerprint('The call succeeds.');\n  const decimal=claimFingerprint('The timeout lasts 3.5 seconds.');\n  const integer=claimFingerprint('The timeout lasts 3 seconds.');\n  assert.equal(contracted.negated,true);\n  assert.equal(affirmative.negated,false);\n  assert.deepEqual(decimal.numbers,['3.5']);\n  assert.deepEqual(integer.numbers,['3']);\n  const measured=(caseId,observed,negativeControl)=>measureTestCase({t,testFile:'test/semanticCorroboration.test.js',hypothesisId:'FINGERPRINT-LEXICAL-BOUNDARIES',caseId,metric:'preserved fingerprint boundary',unit:'count',operator:'eq',expected:1,observe:()=>observed,negativeControl:()=>negativeControl});\n  measured('contracted-negation',Number(contracted.negated),Number(affirmative.negated));\n  measured('fraction-preserved',Number(decimal.numbers.includes('3.5')),Number(integer.numbers.includes('3.5')));\n});",
});
const MATHEMATICAL_REFINEMENT_RECIPE=Object.freeze({
  id:'test-relevance-semantic-mathematical-boundaries-v3',
  workId:'test-relevance',
  testPath:'test/semanticCorroboration.test.js',
  sourcePath:'src/semanticCorroboration.js',
  testSha256:'c939c11caee034d0e095cd88f117829b50fd90ef3c503a2c9032087da2029818',
  sourceSha256:'7149904f876258c4e1694ee18e18d8f175b0940b39d6fc6ec6afc4368f170630',
  failureMarker:'is symmetric and deterministic; exact mathematical acceptance boundaries',
  faultVariants:source=>[
    ['exclusive-overlap-threshold',replaceExactly(source,'if (overlap < minimumOverlap)','if (overlap <= minimumOverlap)')],
    ['exclusive-minimum-term-count',replaceExactly(source,'if (a.terms.length < minimumTerms || b.terms.length < minimumTerms)','if (a.terms.length <= minimumTerms || b.terms.length <= minimumTerms)')],
  ],
  marker:"test('is symmetric and deterministic', () => {",
  replacement:"test('is symmetric and deterministic; exact mathematical acceptance boundaries', (t) => {",
  closing:"    assert.deepEqual(forward, repeat, 'the same input must always give the same result');\n  }\n});",
  controls:`    assert.deepEqual(forward, repeat, 'the same input must always give the same result');
  }
  const {measureTestCase}=require('../src/testLifecycle');
  const fp=terms=>({negated:false,numbers:[],entities:[],terms});
  const a=fp(['alpha','bravo','charlie','delta']),b=fp(['alpha','bravo','charlie','echo']);
  const intersection=new Set(a.terms.filter(x=>b.terms.includes(x))).size;
  const union=new Set([...a.terms,...b.terms]).size;
  const exact=intersection/union;
  assert.equal(exact,3/5);
  const atThreshold=compareFingerprints(a,b,{minimumOverlap:exact,minimumTerms:4});
  const aboveThreshold=compareFingerprints(a,b,{minimumOverlap:exact+0.000001,minimumTerms:4});
  const short=fp(['alpha','bravo','charlie']);
  const minimum=compareFingerprints(a,a,{minimumOverlap:1,minimumTerms:4});
  const insufficient=compareFingerprints(short,short,{minimumOverlap:1,minimumTerms:4});
  assert.equal(atThreshold.overlap,exact);
  assert.equal(atThreshold.corroborates,true);
  assert.equal(aboveThreshold.corroborates,false);
  assert.equal(minimum.corroborates,true);
  assert.equal(insufficient.corroborates,false);
  const measure=(caseId,observed,negativeControl)=>measureTestCase({t,testFile:'test/semanticCorroboration.test.js',hypothesisId:'EXACT-MATHEMATICAL-ACCEPTANCE-BOUNDARIES',caseId,metric:'boundary decision',unit:'count',operator:'eq',expected:1,observe:()=>observed,negativeControl:()=>negativeControl});
  measure('inclusive-jaccard-threshold',Number(atThreshold.corroborates),Number(aboveThreshold.corroborates));
  measure('inclusive-minimum-term-count',Number(minimum.corroborates),Number(insufficient.corroborates));
});`,
});

const INDEXED_BOUNDARY_REFINEMENT_RECIPE=Object.freeze({
  id:'test-relevance-semantic-indexed-mathematical-boundaries-v4',
  workId:'test-relevance',
  testPath:'test/semanticCorroboration.test.js',
  sourcePath:'src/semanticCorroboration.js',
  testSha256:'e45ef5223b197cac4b2dd0577c33651db2089fa301a7fe1d6b483108461cee9d',
  sourceSha256:'7149904f876258c4e1694ee18e18d8f175b0940b39d6fc6ec6afc4368f170630',
  failureMarker:'indexed grouping is exactly equivalent to the exhaustive first-match algorithm; inclusive index and zero-overlap controls',
  faultVariants:source=>[
    ['exclusive-index-threshold',replaceExactly(source,'return shared / (otherTerms + fingerprint.terms.length - shared) >= threshold;','return shared / (otherTerms + fingerprint.terms.length - shared) > threshold;')],
    ['zero-threshold-indexed',replaceExactly(source,'Number.isFinite(threshold) && threshold > 0','Number.isFinite(threshold) && threshold >= 0')],
  ],
  marker:"test('indexed grouping is exactly equivalent to the exhaustive first-match algorithm', () => {",
  replacement:"test('indexed grouping is exactly equivalent to the exhaustive first-match algorithm; inclusive index and zero-overlap controls', (t) => {",
  closing:"  for(const minimumOverlap of [0.8,0.74,0.5,0,-1,Number.NaN]) assert.deepEqual(groupCorroborating(entries,{minimumOverlap}),exhaustive(entries,{minimumOverlap}));\n});",
  controls:`  for(const minimumOverlap of [0.8,0.74,0.5,0,-1,Number.NaN]) assert.deepEqual(groupCorroborating(entries,{minimumOverlap}),exhaustive(entries,{minimumOverlap}));
  const {measureTestCase}=require('../src/testLifecycle');
  const pair=[{id:'a',claim:'alpha bravo charlie delta'},{id:'b',claim:'alpha bravo charlie echo'}];
  const zero=[{id:'a',claim:'alpha bravo charlie delta'},{id:'b',claim:'echo foxtrot golf hotel'}];
  const exact=groupCorroborating(pair,{minimumOverlap:3/5,minimumTerms:4});
  const above=groupCorroborating(pair,{minimumOverlap:3/5+0.000001,minimumTerms:4});
  const atZero=groupCorroborating(zero,{minimumOverlap:0,minimumTerms:4});
  const positive=groupCorroborating(zero,{minimumOverlap:0.000001,minimumTerms:4});
  assert.equal(exact.length,1);
  assert.equal(above.length,2);
  assert.equal(atZero.length,1);
  assert.equal(positive.length,2);
  assert.deepEqual(exact,exhaustive(pair,{minimumOverlap:3/5,minimumTerms:4}));
  assert.deepEqual(atZero,exhaustive(zero,{minimumOverlap:0,minimumTerms:4}));
  const measure=(caseId,observed,negativeControl)=>measureTestCase({t,testFile:'test/semanticCorroboration.test.js',hypothesisId:'INDEXED-GROUPING-EXACT-BOUNDARIES',caseId,metric:'group count',unit:'count',operator:'eq',expected:1,observe:()=>observed,negativeControl:()=>negativeControl});
  measure('inclusive-index-threshold',exact.length,above.length);
  measure('zero-overlap-without-index',atZero.length,positive.length);
});`,
});

// Ordered reviewed recipes on the existing work item. A completed or changed
// predecessor is never replayed: only exact current bytes can select the next.
const DEVELOPMENT_RECIPES=Object.freeze([NUMERIC_REFINEMENT_RECIPE,LEXICAL_REFINEMENT_RECIPE,MATHEMATICAL_REFINEMENT_RECIPE,INDEXED_BOUNDARY_REFINEMENT_RECIPE]);
function replaceExactly(text,from,to){if(text.split(from).length!==2)throw Error('Recipe source anchor absent or ambiguous');return text.replace(from,to);}
function automatedDevelopmentCandidate({root=process.cwd(),outputDir,claimId}){
  const {execFileSync,spawnSync}=require('node:child_process'),os=require('node:os');
  const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
  const rootPath=fs.realpathSync(root),git=(args,opts={})=>execFileSync('git',args,{cwd:rootPath,maxBuffer:32*1024*1024,...opts});
  if(typeof outputDir!=='string'||!outputDir||!claimId)throw Error('An existing claim and candidate artifact directory are required');
  const head=git(['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  if(!require('./testMeasurementReporter').verifyCheckoutSourceBytes(rootPath).verified)throw Error('Exact source/test checkout required');
  const policyFile=file=>{const bytes=git(['show',head+':'+file]);if(!bytes.equals(fs.readFileSync(path.join(rootPath,file))))throw Error('Governance evidence differs from HEAD: '+file);return JSON.parse(bytes.toString('utf8'));};
  const handoff=policyFile('AI-HANDOFF.json'),conflicts=policyFile('AI-CONFLICTS.json').conflicts;
  const policy=policyFile('governingDocuments/recovery-operation-policy.json');
  if(!((policy.mode==='recovery-only'&&policy.permitted?.includes('read-only diagnostics'))||(policy.mode==='normal'&&policy.independentRecoveryAccepted===true&&policy.normalWorkResumptionAuthorized===true)))throw Error('Diagnostic candidate is not permitted by operating policy');
  const supported=DEVELOPMENT_RECIPES.map((recipe,index)=>{
    const row=handoff.workLedger?.items?.find(x=>x.id===recipe.workId);
    const eligible=Boolean(row&&!['verified','rejected'].includes(row.status)&&row.relevant!==false&&row.sourceLinks?.length);
    const testFile=path.join(rootPath,recipe.testPath),sourceFile=path.join(rootPath,recipe.sourcePath);
    const exact=fs.existsSync(testFile)&&fs.existsSync(sourceFile)&&hash(fs.readFileSync(testFile))===recipe.testSha256&&hash(fs.readFileSync(sourceFile))===recipe.sourceSha256;
    return {recipe,row,eligible,exact,index};
  });
  const eligible=supported.filter(x=>x.eligible&&x.exact).sort((a,b)=>String(a.row.originatedAt).localeCompare(String(b.row.originatedAt))||a.index-b.index);
  const selected=eligible[0]||supported.find(x=>x.eligible)||supported[0];
  const {recipe,row}=selected;
  const exactTest=fs.readFileSync(path.join(rootPath,recipe.testPath)),exactSource=fs.readFileSync(path.join(rootPath,recipe.sourcePath));
  const base={schemaVersion:1,recipeId:recipe.id,workId:recipe.workId,sourceCommit:head,claimId,testPath:recipe.testPath,sourcePath:recipe.sourcePath,authorizesMutation:false,authorizesPromotion:false,independentAcceptance:false};
  const resultFile=path.join(outputDir,'automated-development-candidate.json');
  const persist=(result)=>{fs.mkdirSync(outputDir,{recursive:true});fs.writeFileSync(resultFile,JSON.stringify(result,null,2)+'\n',{flag:'wx'});return result;};
  if(!row||['verified','rejected'].includes(row.status)||row.relevant===false||!row.sourceLinks?.length)return persist({...base,status:'not-eligible',reason:'Original obligation is not open and linked'});
  if(hash(exactTest)!==recipe.testSha256||hash(exactSource)!==recipe.sourceSha256)return persist({...base,status:'stale-recipe',reason:'Exact test or subject source changed; review rather than replay'});
  const {testRefinementOwnership}=require('./repairLearningGateway');
  const ownership=testRefinementOwnership({claims:handoff.mutationClaims,conflicts,claimId,approvedPaths:[recipe.testPath]});
  if(ownership.blocked.has(recipe.testPath))return persist({...base,status:'held',reason:'Original test mutation scope contested'});
  const candidate=replaceExactly(replaceExactly(exactTest.toString('utf8'),recipe.marker,recipe.replacement),recipe.closing,recipe.controls);
  const source=exactSource.toString('utf8'),faults=recipe.faultVariants(source);
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'crucible-development-candidate-'));
  const logs=[],trials=[];
  const cleanEnv={PATH:process.env.PATH||'',HOME:temp,TMPDIR:temp,TEMP:temp,TMP:temp,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null'};
  if(process.env.SystemRoot)cleanEnv.SystemRoot=process.env.SystemRoot;
  const runId=crypto.randomUUID(),deadline=performance.now()+45000;
  try{
    execFileSync('tar',['-xf','-','-C',temp],{input:git(['archive','--format=tar','HEAD']),maxBuffer:32*1024*1024,env:cleanEnv});
    const target=path.join(temp,recipe.testPath),subject=path.join(temp,recipe.sourcePath);
    const run=(label,testBytes,sourceBytes)=>{
      fs.writeFileSync(target,testBytes);fs.writeFileSync(subject,sourceBytes);
      const start=performance.now(),remaining=Math.floor(deadline-start);if(remaining<=0)throw Error('Bounded candidate budget expired');
      const r=spawnSync(process.execPath,['--test','--test-reporter=tap',recipe.testPath],{cwd:temp,env:cleanEnv,encoding:'utf8',timeout:Math.min(15000,remaining),maxBuffer:4*1024*1024});
      if(r.error||r.signal||typeof r.status!=='number')throw Error('Candidate proof did not execute: '+label);
      const out=r.stdout||'',err=r.stderr||'',get=k=>Number(out.match(new RegExp('^# '+k+' (\\d+)','m'))?.[1]);
      const controls=out.split('\n').filter(x=>x.includes(MEASUREMENT_PREFIX)).map(x=>validateMeasurement(JSON.parse(x.slice(x.indexOf(MEASUREMENT_PREFIX)+MEASUREMENT_PREFIX.length))));
      const result={label,runId:crypto.randomUUID(),exit:r.status,tests:get('tests'),passed:get('pass'),failed:get('fail'),wallMs:performance.now()-start,testSha256:hash(testBytes),sourceSha256:hash(sourceBytes),stdoutSha256:hash(out),stderrSha256:hash(err),controls:controls.map(x=>({caseId:x.caseId,observed:x.observed,controlObserved:x.controlObserved,passed:x.passed,controlFailed:x.controlFailed})),targetedFailure:out.split('\n').some(line=>line.startsWith('not ok ')&&line.includes(recipe.failureMarker))};
      if(!Number.isInteger(result.tests)||result.tests<=0||!Number.isInteger(result.passed)||!Number.isInteger(result.failed))throw Error('Actual test count receipt missing: '+label);
      logs.push({label,out,err});trials.push(result);return result;
    };
    const old=run('original',exactTest,exactSource),new1=run('candidate-1',candidate,exactSource),new2=run('candidate-2',candidate,exactSource);
    const success=x=>x.exit===0&&x.passed===x.tests&&x.failed===0;
    const controlsValid=x=>new Set(x.controls.map(m=>m.caseId)).size===x.controls.length&&x.controls.every(m=>m.passed&&m.controlFailed);
    const kept=x=>old.controls.every(m=>x.controls.some(n=>JSON.stringify(n)===JSON.stringify(m)));
    if(![old,new1,new2].every(success)||old.tests!==new1.tests||new1.tests!==new2.tests||!controlsValid(old)||![new1,new2].every(x=>x.controls.length===old.controls.length+2&&controlsValid(x)&&kept(x))||JSON.stringify(new1.controls)!==JSON.stringify(new2.controls))throw Error('Candidate does not retain real focused tests and measured controls twice');
    for(const [id,mutant] of faults){
      const a=run('old-'+id,exactTest,mutant),b=run('new-'+id,candidate,mutant);
      if(!success(a)||b.exit!==1||b.failed<1||!b.targetedFailure)throw Error('No independently executed new fault boundary for '+id);
    }
    fs.writeFileSync(target,exactTest);fs.writeFileSync(subject,exactSource);
    const g=(args)=>execFileSync('git',args,{cwd:temp,env:cleanEnv,maxBuffer:4*1024*1024});
    g(['init','-q']);g(['config','core.autocrlf','false']);g(['add',recipe.testPath]);
    fs.writeFileSync(target,candidate);
    const patch=g(['diff','--',recipe.testPath]);
    if(!patch.length||!patch.toString('utf8').includes('diff --git a/'+recipe.testPath+' b/'+recipe.testPath))throw Error('Expected an exact test-only patch');
    fs.mkdirSync(outputDir,{recursive:true});
    fs.writeFileSync(path.join(outputDir,'automated-development-candidate.patch'),patch,{flag:'wx'});
    for(const l of logs)fs.writeFileSync(path.join(outputDir,'candidate-'+l.label+'.tap'),l.out+l.err,{flag:'wx'});
    if(!exactTest.equals(fs.readFileSync(path.join(rootPath,recipe.testPath)))||!exactSource.equals(fs.readFileSync(path.join(rootPath,recipe.sourcePath))))throw Error('Original checkout changed');
    return persist({...base,status:'candidate-tested',runId,originalAge:row.originatedAt,originalOwner:row.owner,sourceLinks:row.sourceLinks,patchSha256:hash(patch),candidateTestSha256:hash(candidate),originalFaultsDetected:0,refinedFaultsDetected:faults.length,previousMeasuredControls:old.controls.length,addedMeasuredControls:2,focusedTests:old.tests,distinctControlledRuns:[new1.runId,new2.runId],trials,needsAttendedReview:true});
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
module.exports.automatedDevelopmentCandidate=automatedDevelopmentCandidate;
if(require.main===module&&process.argv[2]==='development-candidate'){
  try{
    const [outputDir,claimId]=process.argv.slice(3);
    console.log(JSON.stringify(automatedDevelopmentCandidate({outputDir,claimId}),null,2));
  }catch(error){console.error(error.message);process.exitCode=1;}
}
