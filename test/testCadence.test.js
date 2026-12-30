const preserved=[];function preserve(group,name,fn){preserved.push({group,name,fn});}
require('./_testCadenceCore');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { measureTestCase } = require('../src/testLifecycle');
const measure = (t,caseId,observe,negativeControl,expected=1) => measureTestCase({t,testFile:'test/testCadence.test.js',hypothesisId:'CADENCE-EXACT-CONTROLLED-BOUNDARIES',caseId,metric:'contract satisfied',unit:'count',operator:'eq',expected,observe:()=>Number(observe()),negativeControl:()=>Number(negativeControl())});
const { classifyTestByClosestFeature } = require('../src/testFeatureClassifier');
const {
  TEST_PROGRESS_INTERVAL_MS,
  TEST_PROGRESS_MAX_INTERVAL_MS,
  KNOWN_BUG_SEVERITY_ORDER,
  CATEGORY_CRITICALITY,
  SCHEDULED_CADENCE_TIERS,
  CATEGORY_CADENCE,
  scheduledCategoriesForTier,
  orchestratorTestsForCategories,
  verifyCadenceSelection,
  scheduledTestsForTier,
  runScheduledTests,
  runScheduledTier,
  runTestSelection,
  TEST_MAIN_CATEGORIES,
  knownMainCategoryForTest,
  classificationForTest,
  emptyKnownBugLedger,
  severityForMainCategories,
  writeKnownBugLedger,
  readKnownBugLedger,
  recordKnownBug,
  verifyKnownBugFix,
  mainCategoryForTest,
  failingTestFilesFromTap,
} = require('../src/testCadence');
const { GOVERNING_PRINCIPLES, AUTHORITATIVE_EVIDENCE_ORDER, reconcileDecision } = require('../src/governingDecision');

preserve('execution','empty test selection never certifies successful verification',()=>{
  const selection={tests:[],categories:[],mainCategories:[],reason:'no executable proof',coverageComplete:true,unresolved:[]};
  let calls=0;const result=runTestSelection(selection,()=>{calls++;return{status:0};});
  assert.equal(calls,0,'must not fall back to unrelated implicit Node test discovery');assert.equal(result.ok,false);assert.equal(result.outcomes[0].ok,false);assert.equal(result.executionState,'not-executed');
});
preserve('execution','unverified lifecycle exclusion triggers execution and preserves the challenge reason',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'crucible-empty-proof-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const registryFile=path.join(root,'lifecycle.json'),file='test/organismRuntime.test.js';
  fs.writeFileSync(registryFile,JSON.stringify({schemaVersion:1,tests:[{test:file,state:'archived',hypothesisId:'prior-runtime',evidence:['retained historical fixture'],reason:'retained for historical replay',reviewedAt:'2026-10-16T00:00:00Z'}]}));
  let calls=0;const result=runTestSelection({tests:[file],categories:['code'],mainCategories:['code'],reason:'bounded runtime verification',coverageComplete:true,unresolved:[]},()=>{calls++;return{status:0};},{registryFile});
  assert.equal(result.ok,true);assert.equal(calls,1);assert.equal(result.selection.lifecycleSkipped.length,0);assert.equal(result.selection.lifecycleChallenged[0].reason,'retained for historical replay');
});

preserve('policy','Orchestrator progress updates are fixed at one minute and never exceed the one-minute-thirty maximum', () => {
  assert.equal(TEST_PROGRESS_INTERVAL_MS, 60_000);
  assert.equal(TEST_PROGRESS_MAX_INTERVAL_MS, 90_000);
  assert.ok(TEST_PROGRESS_INTERVAL_MS >= 60_000);
  assert.ok(TEST_PROGRESS_INTERVAL_MS <= TEST_PROGRESS_MAX_INTERVAL_MS);
});

preserve('policy','known-bug criticality is deterministic and ordered from critical through low', () => {
  assert.deepEqual(KNOWN_BUG_SEVERITY_ORDER, ['critical', 'high', 'medium', 'low']);
  assert.deepEqual(CATEGORY_CRITICALITY, { security: 'critical', code: 'high', utility: 'medium', maintenance: 'low' });
  assert.equal(severityForMainCategories(['maintenance']), 'low');
  assert.equal(severityForMainCategories(['utility', 'security']), 'critical');
  assert.equal(severityForMainCategories(['code', 'utility']), 'high');
});

preserve('policy','cadence independently declares when categories are due without choosing test files', () => {
  assert.deepEqual(SCHEDULED_CADENCE_TIERS, ['every-push', 'daily', 'twice-weekly', 'weekly', 'monthly']);
  assert.deepEqual(CATEGORY_CADENCE, { code: 'every-push', security: 'daily', utility: 'twice-weekly', maintenance: 'weekly' });
  assert.deepEqual(scheduledCategoriesForTier('every-push'), ['code']);
  assert.deepEqual(scheduledCategoriesForTier('daily'), ['code', 'security']);
  assert.deepEqual(scheduledCategoriesForTier('twice-weekly'), ['code', 'security', 'utility']);
  assert.deepEqual(scheduledCategoriesForTier('weekly'), ['code', 'security', 'utility', 'maintenance']);
});

preserve('policy','Orchestrator resolves due categories to concrete test paths and cadence checks the result', () => {
  const due = scheduledCategoriesForTier('twice-weekly');
  const selected = orchestratorTestsForCategories(due);
  assert.ok(selected.every((item) => typeof item === 'string' && item.endsWith('.test.js')));
  assert.deepEqual(selected, [...TEST_MAIN_CATEGORIES.code, ...TEST_MAIN_CATEGORIES.security, ...TEST_MAIN_CATEGORIES.utility].sort());
  const balance = verifyCadenceSelection({ tier: 'twice-weekly', dueCategories: due }, selected);
  assert.equal(balance.ok, true);
  assert.deepEqual(balance.dueCategories, due);
});

test('cadence coverage requires every due file exactly once, not merely one test per category', t => {
  const obligation = { tier: 'daily', dueCategories: ['code', 'security'] };
  const full = [...TEST_MAIN_CATEGORIES.code, ...TEST_MAIN_CATEGORIES.security].sort();
  const codeOnly = orchestratorTestsForCategories(['code']);
  const accepted = files => { try { return verifyCadenceSelection(obligation,files).ok === true; } catch (_) { return false; } };
  assert.throws(() => verifyCadenceSelection(obligation, codeOnly), /missing due category security/);
  for (const [caseId,bad] of [
    ['missing-category',codeOnly],
    ['missing-individual-code-file',full.filter(f=>f!==TEST_MAIN_CATEGORIES.code[0])],
    ['missing-individual-security-file',full.filter(f=>f!==TEST_MAIN_CATEGORIES.security[0])],
    ['duplicate-file',[...full,full[0]]],
    ['extra-not-due-file',[...full,TEST_MAIN_CATEGORIES.maintenance[0]]],
  ]) measure(t,caseId,()=>accepted(full),()=>accepted(bad));
});

preserve('classification','independent closest-feature classifier proposes a unique category for an unmapped new test', () => {
  const bodies = {
    'test/newCredentialBoundary.test.js': "credential token authentication permission boundary",
    'test/security.test.js': "credential token authentication permission security",
    'test/engine.test.js': "engine parser execution workload",
  };
  const result = classifyTestByClosestFeature('test/newCredentialBoundary.test.js', {
    knownCategoryMap: { security: ['test/security.test.js'], code: ['test/engine.test.js'], utility: [], maintenance: [] },
    readFile: (file) => bodies[file],
  });
  assert.equal(result.category, 'security');
  assert.equal(result.source, 'closest-feature');
});

preserve('classification','independent closest-feature classifier isolates tied evidence instead of guessing a category', () => {
  const bodies = {
    'test/newShared.test.js': 'shared boundary behavior',
    'test/security.test.js': 'shared boundary security',
    'test/engine.test.js': 'shared boundary engine',
  };
  const result = classifyTestByClosestFeature('test/newShared.test.js', {
    knownCategoryMap: { security: ['test/security.test.js'], code: ['test/engine.test.js'], utility: [], maintenance: [] },
    readFile: (file) => bodies[file],
  });
  assert.equal(result.category, null);
  assert.equal(result.source, 'unresolved');
  assert.match(result.reason, /tied|ambiguous/);
});

preserve('execution','isolate ambiguity, continue safe tests, never fake complete coverage', () => {
  const calls = [];
  const selection = {
    tests: ['test/security.test.js'],
    unresolved: [{ file: 'test/newShared.test.js', category: null, source: 'unresolved', reason: 'closest-feature match is tied or ambiguous' }],
    coverageComplete: false,
    mainCategories: ['security'],
    categories: ['security'],
    fullSuite: false,
    reason: 'development-standard ambiguity isolation proof',
  };
  const result = runTestSelection(selection, (executable, args) => {
    calls.push({ executable, args });
    return { status: 0 };
  });
  assert.equal(calls.length, 1, 'safe tests must continue even when another test is unresolved');
  assert.deepEqual(calls[0].args.slice(1), ['test/security.test.js']);
  assert.equal(result.outcomes[0].ok, true, 'safe selected test may pass');
  assert.equal(result.coverageComplete, false, 'overall coverage must remain incomplete');
  assert.equal(result.ok, false, 'incomplete coverage must never be reported as a fully passing run');
  assert.equal(result.unresolved[0].file, 'test/newShared.test.js');
});

preserve('reconciliation','development standards are verified by reconciliation behavior rather than a stale policy fingerprint', async () => {
  assert.deepEqual(AUTHORITATIVE_EVIDENCE_ORDER, ['repository', 'tool', 'configuration', 'upstream']);
  assert.deepEqual(Object.keys(GOVERNING_PRINCIPLES), ['adapt', 'persevere', 'overcome']);
  const attempts = [];
  const result = await reconcileDecision({
    condition: 'testing rule changed',
    evidence: [
      { source:'repository', inspect:async () => { attempts.push('repository'); return { resolved:false, detail:'mapping is stale' }; } },
      { source:'configuration', inspect:async () => { attempts.push('configuration'); return { resolved:true, detail:'current category declared', value:'security' }; } },
      { source:'upstream', inspect:async () => { attempts.push('upstream'); return { resolved:true, value:'must-not-run' }; } },
    ],
  });
  assert.equal(result.status, 'reconciled');
  assert.equal(result.principle, 'adapt');
  assert.equal(result.evidence, 'security');
  assert.deepEqual(attempts, ['repository', 'configuration'], 'reconciliation stops only after current authoritative evidence resolves the condition');
});

preserve('reconciliation','Persevere tries a safe repair and Overcome accepts it only after a passing re-check', async () => {
  let repaired = false;
  const result = await reconcileDecision({
    condition: 'supported tool metadata changed',
    evidence: [{ source:'tool', inspect:async () => ({ resolved:false, detail:'old invocation unavailable' }) }],
    recover:async () => { repaired = true; return { detail:'selected supported invocation' }; },
    verify:async () => ({ ok:repaired, detail:'supported invocation passed re-check' }),
  });
  assert.equal(result.status, 'recovered');
  assert.equal(result.action, 'verified-repair');
  assert.equal(result.attempts.at(-1).outcome, 'verified');
});

preserve('reconciliation','ambiguous semantic requirements are escalated without invented business logic', async () => {
  let recoveryCalled = false;
  const result = await reconcileDecision({
    condition: 'two business rules conflict',
    semantic:true,
    evidence:[{ source:'repository', inspect:async () => ({ resolved:false, detail:'both rules are current' }) }],
    recover:async () => { recoveryCalled = true; },
    verify:async () => ({ ok:true }),
  });
  assert.equal(result.status, 'needs-review');
  assert.equal(result.action, 'human-review');
  assert.match(result.reason, /semantic/);
  assert.equal(recoveryCalled, false);
});

preserve('classification','explicit mappings stay authoritative and do not get reclassified by the independent matcher', () => {
  assert.equal(knownMainCategoryForTest('test/security.test.js'), 'security');
  const result = classificationForTest('test/security.test.js', { readFile: () => 'engine parser code' });
  assert.equal(result.category, 'security');
  assert.equal(result.source, 'explicit-map');
});

test('scheduled category selection has exact cumulative obligations at each tier', t => {
  const tiers = [
    ['every-push',['code']],
    ['daily',['code','security']],
    ['twice-weekly',['code','security','utility']],
    ['weekly',['code','security','utility','maintenance']],
    ['monthly',['code','security','utility','maintenance']],
  ];
  for (const [tier,categories] of tiers) {
    const expected = categories.flatMap(c=>TEST_MAIN_CATEGORIES[c]).sort();
    const actual = scheduledTestsForTier(tier);
    const exact = selection => JSON.stringify(selection) === JSON.stringify(expected);
    measure(t,'exact-selection-'+tier,()=>exact(actual),()=>exact(actual.slice(1)));
  }
});

test('scheduled execution issues exactly one canonical test call and preserves command outcomes', t => {
  const calls = [];
  const result = runScheduledTests('every-push', (executable,args)=>{calls.push({executable,args});return {status:0};});
  assert.equal(result.balance.ok,true);
  assert.deepEqual(result.categories,['code']);
  const expected = ['--test',...TEST_MAIN_CATEGORIES.code.slice().sort()];
  const valid = (r,c) => r.ok===true && c.length===1 && c[0].executable===process.execPath && JSON.stringify(c[0].args)===JSON.stringify(expected);
  const badCalls=[];
  const failed=runScheduledTests('every-push',(executable,args)=>{badCalls.push({executable,args});return {status:1};});
  measure(t,'runner-failure-visible',()=>valid(result,calls),()=>valid(failed,badCalls));
  measure(t,'exact-single-child-invocation',()=>valid(result,calls),()=>valid(result,[...calls,...calls]));
  measure(t,'no-unrelated-code-selection',()=>valid(result,calls),()=>valid(result,[{...calls[0],args:[...calls[0].args,TEST_MAIN_CATEGORIES.utility[0]]}]));
});

test('scheduled composite tier preserves test command and failed audit boundaries', t => {
  const observe = (status,failAudit) => {
    const calls=[];
    const result=runScheduledTier('twice-weekly',(executable,args)=>{calls.push({executable,args});return {status:args[0]==='--test'?status:args.includes(failAudit)?1:0};});
    const testCalls=calls.filter(c=>c.args[0]==='--test');
    assert.equal(result.balance.ok,true);
    assert.deepEqual(result.categories,['code','security','utility']);
    assert.equal(testCalls.length,1);
    assert.deepEqual(testCalls[0].args.slice(1),scheduledTestsForTier('twice-weekly'));
    return result;
  };
  const passing=observe(0,'');
  const failedTest=observe(1,'');
  const failedAudit=observe(0,'validate');
  measure(t,'test-exit-status',()=>passing.ok,()=>failedTest.ok);
  measure(t,'audit-exit-status',()=>passing.ok,()=>failedAudit.ok);
});

preserve('diagnostics','failed category results are saved by criticality and cannot be checked off before a passing re-test', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-known-bugs-'));
  const ledgerPath = path.join(dir, 'KNOWN-BUGS.json');
  writeKnownBugLedger(emptyKnownBugLedger(), ledgerPath);
  const low = recordKnownBug({ tests: ['test/workflow.test.js'], mainCategoryForTest, status: 1, ledgerPath, headSha: '11111111aaaa', now: '2026-08-28T00:01:00Z' });
  const critical = recordKnownBug({ tests: ['test/security.test.js'], mainCategoryForTest, status: 1, ledgerPath, headSha: '22222222bbbb', now: '2026-08-28T00:02:00Z' });
  let ledger = readKnownBugLedger(ledgerPath);
  assert.deepEqual(ledger.bugs.map((bug) => bug.id), [critical.id, low.id]);
  assert.equal(ledger.bugs[0].severity, 'critical');
  assert.equal(ledger.bugs[0].checked, false);
  const failedRetest = verifyKnownBugFix(critical.id, { ledgerPath, run: () => ({ status: 1 }), now: '2026-08-28T00:03:00Z' });
  assert.equal(failedRetest.ok, false);
  ledger = readKnownBugLedger(ledgerPath);
  assert.equal(ledger.bugs.find((bug) => bug.id === critical.id).checked, false);
  assert.equal(ledger.bugs.find((bug) => bug.id === critical.id).status, 'open');
  const passingRetest = verifyKnownBugFix(critical.id, { ledgerPath, run: () => ({ status: 0 }), now: '2026-08-28T00:04:00Z' });
  assert.equal(passingRetest.ok, true);
  ledger = readKnownBugLedger(ledgerPath);
  const resolved = ledger.bugs.find((bug) => bug.id === critical.id);
  assert.equal(resolved.checked, true);
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.retests.at(-1).ok, true);
});

preserve('classification','closest-feature classifier resists misleading filenames and remains unresolved when evidence disappears', () => {
  const bodies = {
    'test/securityLookingName.test.js': 'workflow governance cadence policy reconciliation handoff branch release audit',
    'test/maintenanceReference.test.js': 'workflow governance cadence policy reconciliation handoff branch release audit maintenance',
    'test/securityReference.test.js': 'security credential token authentication malware secret',
  };
  const result = classifyTestByClosestFeature('test/securityLookingName.test.js', {
    knownCategoryMap: { maintenance:['test/maintenanceReference.test.js'], security:['test/securityReference.test.js'], code:[], utility:[] },
    readFile: (file) => bodies[file],
  });
  assert.equal(result.category, 'maintenance');
  assert.equal(result.source, 'closest-feature');
  const unresolved = classifyTestByClosestFeature('test/unknown.test.js', {
    knownCategoryMap: { maintenance:['test/maintenanceReference.test.js'], security:['test/securityReference.test.js'], code:[], utility:[] },
    readFile: (file) => file === 'test/unknown.test.js' ? 'quantum unrelated zephyr' : bodies[file],
  });
  assert.equal(unresolved.category, null);
  assert.equal(unresolved.source, 'unresolved');
  assert.match(unresolved.reason, /no matching feature evidence/);
});

preserve('policy','standing category cadence cannot drift from the owner-defined frequency thresholds', () => {
  const expected = { code:'every-push', security:'daily', utility:'twice-weekly', maintenance:'weekly' };
  assert.deepEqual(CATEGORY_CADENCE, expected);
  const tierIndex = new Map(SCHEDULED_CADENCE_TIERS.map((tier, index) => [tier, index]));
  for (const [category, frequency] of Object.entries(expected)) {
    for (const tier of SCHEDULED_CADENCE_TIERS) {
      const due = scheduledCategoriesForTier(tier).includes(category);
      assert.equal(due, tierIndex.get(tier) >= tierIndex.get(frequency), `${category} cadence drifted at ${tier}`);
    }
    for (const file of TEST_MAIN_CATEGORIES[category]) assert.equal(mainCategoryForTest(file), category, `${file} drifted out of ${category}`);
  }
});

preserve('policy','CI bypass guard keeps required testing on the Orchestrator path and promotion behind release checks', () => {
  const root = path.join(__dirname, '..');
  const selfTest = fs.readFileSync(path.join(root, '.github/workflows/self-test.yml'), 'utf8');
  const promote = fs.readFileSync(path.join(root, '.github/workflows/promote-release.yml'), 'utf8');
  const block = fs.readFileSync(path.join(root, '.github/workflows/block-pr-7.yml'), 'utf8');
  assert.match(selfTest, /node src\/testCadence\.js scheduled-tests every-push/);
  assert.match(selfTest, /node src\/testCadence\.js request/);
  assert.doesNotMatch(selfTest, /^\s*-\s*run:\s*node\s+--test\b/m, 'workflow must not bypass the Orchestrator with direct node --test');
  assert.match(promote, /branches:\s*\[release\]/);
  assert.match(promote, /--head release --base main/);
  assert.match(promote, /gh pr checks .*--watch/);
  assert.match(promote, /gh pr merge/);
  assert.match(block, /LOCKED_PR_NUMBERS:\s*"7 9 11"/);
  assert.match(block, /pull_request:/);
});

preserve('diagnostics','a known bug records the tests that actually failed, not every test that was selected', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-attribution-'));
  const ledgerPath = path.join(dir, 'KNOWN-BUGS.json');
  writeKnownBugLedger(emptyKnownBugLedger(), ledgerPath);

  // One failing file out of four, spanning two categories. Node reports an assertion failure by
  // test name, so the file is only recoverable from the block's `location:` - which is why this
  // is parsed rather than read off the `not ok` line.
  const tap = [
    'TAP version 13',
    'ok 1 - a passing case',
    'not ok 2 - a failing case',
    '  ---',
    '  duration_ms: 1',
    `  location: '${path.join(process.cwd(), 'test/workflow.test.js')}:12:1'`,
    '  ...',
    'ok 3 - another passing case',
    '1..3',
  ].join('\n');
  const selected = ['test/workflow.test.js', 'test/security.test.js', 'test/commit.test.js', 'test/engine.test.js'];
  assert.deepEqual(failingTestFilesFromTap(tap, selected), ['test/workflow.test.js']);

  const record = recordKnownBug({ tests: failingTestFilesFromTap(tap, selected), selectedTests: selected, mainCategoryForTest, status: 1, ledgerPath, headSha: '33333333cccc', now: '2026-09-15T00:01:00Z' });
  // The defect this fixes: every selected category used to be marked failed, so a single
  // maintenance failure claimed security, utility and code failures that never happened.
  assert.deepEqual(record.categoryResults.map((item) => item.category), ['maintenance']);
  assert.deepEqual(record.tests, ['test/workflow.test.js']);
  assert.equal(record.attribution, 'failing-tests');
  assert.equal(record.selectedTests.length, 4);
  assert.equal(record.severity, 'low');
});

preserve('diagnostics','a file that fails to load is attributed by its path, and an unattributable run is marked as such', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-attribution-2-'));
  const ledgerPath = path.join(dir, 'KNOWN-BUGS.json');
  writeKnownBugLedger(emptyKnownBugLedger(), ledgerPath);
  const selected = ['test/workflow.test.js', 'test/security.test.js'];

  // A file that throws on require is reported by path on the `not ok` line itself.
  assert.deepEqual(failingTestFilesFromTap('not ok 2 - test/security.test.js', selected), ['test/security.test.js']);
  // A failure in a file nobody selected is not silently attributed to one that was.
  assert.deepEqual(failingTestFilesFromTap('not ok 1 - test/elsewhere.test.js', selected), []);

  // When nothing can be attributed, the whole selection is recorded and labelled, so a narrowed
  // record is never produced from a guess.
  const record = recordKnownBug({ tests: selected, selectedTests: selected, attribution: 'selection-unattributed', mainCategoryForTest, status: 1, ledgerPath, headSha: '44444444dddd', now: '2026-09-15T00:02:00Z' });
  assert.equal(record.attribution, 'selection-unattributed');
  assert.equal(record.categoryResults.length, 2);
});

test('real governed runner records measured passing and failing fixture outcomes without misattributing unrelated tests',t=>{
  const {createGovernedRunner}=require('../src/testRunGovernance'),{measureTestCase}=require('../src/testLifecycle');
  const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'crucible-governed-receipt-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const testDir=path.join(dir,'test'),ledgerPath=path.join(dir,'known-bugs.json');
  fs.mkdirSync(testDir);fs.mkdirSync(path.join(dir,'src'));
  const passing='test/pass.test.js',failing='test/fail.test.js';
  fs.writeFileSync(path.join(dir,passing),"require('node:test')('fixture pass',()=>require('node:assert/strict').equal(1,1));\n");
  fs.writeFileSync(path.join(dir,failing),"require('node:test')('fixture fail',()=>require('node:assert/strict').equal(1,0));\n");
  const oldTemp=process.env.RUNNER_TEMP,oldCoverage=process.env.CRUCIBLE_TEST_MEASURE_COVERAGE;
  process.env.RUNNER_TEMP=dir;delete process.env.CRUCIBLE_TEST_MEASURE_COVERAGE;
  t.after(()=>{if(oldTemp===undefined)delete process.env.RUNNER_TEMP;else process.env.RUNNER_TEMP=oldTemp;if(oldCoverage===undefined)delete process.env.CRUCIBLE_TEST_MEASURE_COVERAGE;else process.env.CRUCIBLE_TEST_MEASURE_COVERAGE=oldCoverage;});
  const runner=createGovernedRunner({mainCategoryForTest:f=>f===passing?'utility':'code',ledgerPath});
  const env={...process.env};delete env.NODE_TEST_CONTEXT;
  const invoke=files=>runner(process.execPath,['--test',...files],{cwd:dir,encoding:'utf8',stdio:'pipe',env});
  measureTestCase({t,testFile:'test/testCadence.test.js',hypothesisId:'GOVERNED-TEST-RECEIPT-ATTRIBUTION',caseId:'passing-vs-faulty-execution',metric:'process exit status',unit:'count',operator:'eq',expected:0,observe:()=>invoke([passing]).status,negativeControl:()=>invoke([passing,failing]).status});
  const bugs=readKnownBugLedger(ledgerPath).bugs;
  assert.equal(bugs.length,1);assert.equal(bugs[0].attribution,'failing-tests');assert.deepEqual(bugs[0].tests,[failing]);assert.deepEqual(bugs[0].selectedTests.slice().sort(),[passing,failing].sort());
  const receipts=fs.readdirSync(path.join(dir,'crucible-test-measurements')).map(f=>fs.readFileSync(path.join(dir,'crucible-test-measurements',f),'utf8').trim().split('\n').map(JSON.parse));
  assert.deepEqual(receipts.map(x=>x.at(-1).testOutcomes).sort(),[1,2]);assert.equal(receipts.flatMap(x=>x.slice(0,-1)).filter(x=>x.status==='failed').length,1);
});

for(const group of [...new Set(preserved.map(c=>c.group))])test('controlled cadence main '+group,async t=>{
  for(const c of preserved.filter(x=>x.group===group))await c.fn(t);
  if(group==='execution'){
    const selection={tests:['test/organismRuntime.test.js'],categories:['code'],mainCategories:['code'],reason:'measured execution',coverageComplete:true,unresolved:[]};
    const result=runTestSelection(selection,()=>({status:0}));
    const bad=runTestSelection(selection,()=>({status:1}));
    const empty=runTestSelection({...selection,tests:[]},()=>{throw Error('Must not execute empty');});
    measure(t,'selected-exit',()=>result.ok,()=>bad.ok);
    measure(t,'empty-is-not-verification',()=>result.ok,()=>empty.ok);
    const unresolved=runTestSelection({...selection,coverageComplete:false,unresolved:[{file:'test/future.js'}]},()=>({status:0}));
    measure(t,'unresolved-is-not-full-proof',()=>result.ok,()=>unresolved.ok);
  }else if(group==='policy'){
    const exact=(x)=>JSON.stringify(x)===JSON.stringify(['code','security']);
    measure(t,'due-tier-exact',()=>exact(scheduledCategoriesForTier('daily')),()=>exact(scheduledCategoriesForTier('every-push')));
    measure(t,'criticality-order',()=>severityForMainCategories(['code','security'])==='critical',()=>severityForMainCategories(['code','utility'])==='critical');
    const bounded=(x)=>x>=60_000&&x<=90_000;
    measure(t,'progress-interval-boundary',()=>bounded(TEST_PROGRESS_INTERVAL_MS),()=>bounded(TEST_PROGRESS_MAX_INTERVAL_MS+1));
  }else if(group==='classification'){
    const bodies={'test/newFeature.test.js':'credential token authentication','test/security.test.js':'credential token authentication','test/engine.test.js':'engine runtime workload'};
    const knownCategoryMap={security:['test/security.test.js'],code:['test/engine.test.js'],utility:[],maintenance:[]};
    const classify=readFile=>classifyTestByClosestFeature('test/newFeature.test.js',{knownCategoryMap,readFile});
    const good=classify(f=>bodies[f]),bad=classify(f=>f==='test/newFeature.test.js'?'unmatched':bodies[f]);
    measure(t,'evidence-required-for-classification',()=>good.category==='security',()=>bad.category==='security');
    const authority=classificationForTest('test/security.test.js',{readFile:()=>bodies['test/engine.test.js']});
    measure(t,'registered-map-authority',()=>authority.source==='explicit-map',()=>bad.source==='explicit-map');
  }else if(group==='reconciliation'){
    const base={condition:'measured reconciliation',evidence:[{source:'repository',inspect:async()=>({resolved:false})}],recover:async()=>({detail:'candidate repair'})};
    const good=await reconcileDecision({...base,verify:async()=>({ok:true})});
    const bad=await reconcileDecision({...base,verify:async()=>({ok:false})});
    measure(t,'recovery-must-be-verified',()=>good.status==='recovered',()=>bad.status==='recovered');
    const unknown=await reconcileDecision({condition:'unresolved',semantic:true,evidence:[{source:'repository',inspect:async()=>({resolved:false})}]});
    measure(t,'semantic-escalation-not-acceptance',()=>good.status==='recovered',()=>unknown.status==='recovered');
  }else if(group==='diagnostics'){
    const selected=['test/security.test.js','test/engine.test.js'];
    const bad=failingTestFilesFromTap(`not ok 1 - failed\n  location: 'file:///tmp/engine.test.js:2:1'\n  ...`,selected);
    const good=failingTestFilesFromTap('not ok 1 - test/security.test.js\n  ...',selected);
    measure(t,'failure-attribution-requires-selected-path',()=>good.includes(selected[0]),()=>bad.includes(selected[0]));
    const severity=severityForMainCategories(['maintenance','security']);
    measure(t,'criticality-prioritization',()=>severity==='critical',()=>severityForMainCategories(['maintenance'])==='critical');
  }
});
