const preserved=[];function preserve(group,name,fn){preserved.push({group,name,fn});}
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { measureTestCase } = require('../src/testLifecycle');
const measure=(t,caseId,observe,negativeControl)=>measureTestCase({t,testFile:'test/_testCadenceCore.js',hypothesisId:'CADENCE-CHANGE-IMPACT-BOUNDARIES',caseId,metric:'contract satisfied',unit:'count',operator:'eq',expected:1,observe:()=>Number(observe()),negativeControl:()=>Number(negativeControl())});
const path = require('node:path');
const {
  CADENCE_TIERS, MAIN_CATEGORIES, TEST_MAIN_CATEGORIES, TEST_CADENCE, AUDIT_CADENCE, ERROR_TRIGGERS,
  tierRank, discoverTests, categoryForTest, mainCategoryForTest, validateTestClassification, categorizedTests, testsForTier,
  auditsForTier, auditsForError, selectTestsForCategory, selectTestsForChanges, runTier, runError, runCategory, runRequested,
} = require('../src/testCadence');

preserve('registry','cadence tiers escalate in the documented order', () => {
  assert.deepEqual(CADENCE_TIERS, ['every-push', 'daily', 'weekly', 'monthly']);
  assert.equal(tierRank('every-push'), 0);
  assert.equal(tierRank('monthly'), 3);
  assert.throws(() => tierRank('yearly'), /Unknown cadence tier "yearly"/);
});

preserve('registry','Orchestrator has exactly the four owner-defined main categories', () => {
  assert.deepEqual(MAIN_CATEGORIES, ['code', 'security', 'utility', 'maintenance']);
  assert.deepEqual(Object.keys(TEST_MAIN_CATEGORIES), MAIN_CATEGORIES);
});

preserve('registry','every current test belongs to exactly one main category', () => {
  const files = discoverTests();
  assert.equal(validateTestClassification(files), true);
  const mapped = MAIN_CATEGORIES.flatMap((category) => TEST_MAIN_CATEGORIES[category]);
  assert.equal(mapped.length, files.length);
  assert.deepEqual([...mapped].sort(), files);
  for (const file of files) assert.ok(MAIN_CATEGORIES.includes(mainCategoryForTest(file)));
});

preserve('registry','current suite classification is stable across the four governed buckets', () => {
  assert.deepEqual(TEST_MAIN_CATEGORIES.code, [
    'test/adaptiveLearning.test.js',
    'test/cruPrevention.test.js',
    'test/failureRecord.test.js',
    'test/learningExperience.test.js',
    'test/learningPipelineMonitor.test.js',
    'test/learningProvenance.test.js',
    'test/precheckPrevention.test.js',
    'test/repairLearning.test.js',
    'test/repairLearningCli.test.js',
    'test/repairWorkshop.test.js',
    'test/recoveryTestIntegration.test.js',
    'test/repair-regression-evidence.test.js',
    'test/testLifecycle.test.js',
    'test/vettedLearningAdapter.test.js',
    'test/authorizedPrRepair.test.js',
    'test/nexusCheckMonitor.test.js',
    'test/nexusRepairBridge.test.js',
    'test/code-check.test.js',
    'test/codeSecurityOrganism.test.js',
    'test/ciDiagnosticOrgan.test.js',
    'test/hostedRunStartupDiagnosis.test.js',
    'test/circulationLinkage.test.js',
    'test/contradictionAudit.test.js',
    'test/contradictionReopening.test.js',
    'test/documentFurniture.test.js',
    'test/failureCodes.test.js',
    'test/findingLedger.test.js',
    'test/durableLock.test.js',
    'test/soakGate.test.js',
    'test/soakRun.test.js',
    'test/preSoakReadiness.test.js',
    'test/learningGovernance.test.js',
    'test/learningCycle.test.js',
    'test/engine.test.js',
    'test/evidencePacket.test.js',
    'test/ecosystem.test.js',
    'test/hostedMultiRepositoryIntegration.test.js',
    'test/repositoryOperation.test.js',
    'test/suiteSelection.test.js',
    'test/scientificLearning.test.js',
    'test/recoverySystem.test.js',
    'test/hostedRecovery.test.js',
    'test/claimExtractionWorker.test.js',
    'test/pdfTextExtraction.test.js',
    'test/monthlyKnowledgeRefresh.test.js',
    'test/languageCatalog.test.js',
    'test/semanticAnalysis.test.js',
    'test/offlineGpuGate.test.js',
    'test/hostIsolation.test.js',
    'test/hostedLearningProof.test.js',
    'test/pairedCorroboration.test.js',
    'test/intakePathways.test.js',
    'test/realCorpusSafety.test.js',
    'test/repairEvidence.test.js',
    'test/realSupersession.test.js',
    'test/realCorpusLearning.test.js',
    'test/scopePreRegistration.test.js',
    'test/durableGateEvidence.test.js',
    'test/hostedExperimentHarnesses.test.js',
    'test/toolchainCirculation.test.js',
    'test/semanticCorroboration.test.js',
    'test/corroborationSensitivity.test.js',
    'test/sourceIndependence.test.js',
    'test/hostedSourceBundle.test.js',
    'test/externalAiFirewall.test.js',
    'test/knowledgeLifecycle.test.js',
    'test/hypothesisTestPlan.test.js',
    'test/languageExperimentRegistry.test.js',
    'test/languageHypothesisVariables.test.js',
    'test/gradedOversightResponse.test.js',
    'test/organismCirculation.test.js',
    'test/testingOrgan.test.js',
    'test/learningRecordConcurrency.test.js',
    'test/pipelineTracer.test.js',
    'test/oversightBrakeReach.test.js',
    'test/organismRuntime.test.js',
    'test/productionOrganism.test.js',
    'test/organismHealth.test.js',
    'test/organismFaultMatrix.test.js',
    'test/concreteLanguageHarness.test.js',
  ]);
  assert.deepEqual(TEST_MAIN_CATEGORIES.security, [
    'test/automatedGoogleResearch.test.js',
    'test/automatedPerplexityResearch.test.js',
    'test/automatedModelPointerResearch.test.js',
    'test/ownerFileIntake.test.js',
    'test/ownerFileTransport.test.js',
    'test/sourceRetrievalWorker.test.js',
    'test/sourceBundleKeyManager.test.js',
    'test/keyManagerFailClosedRegression.test.js',
    'test/sourceBundleKeyDashboard.test.js',
    'test/sourceBundleKeyAutomation.test.js',
    'test/keyLineageRegression.test.js',
    'test/keyPublicationSafety.test.js',
    'test/historical-key-readiness.test.js',
    'test/key-workflow-order.test.js',
    'test/recovery-proof-readiness.test.js',
    'test/key-lineage-patch-audit.test.js',
    'test/signed-recovery-receipt.test.js',
    'test/keyManagerPolicy.test.js',
    'test/securityLearning.test.js',
    'test/r8ExecutableCanaryPublisher.test.js',
    'test/rawCustodyPublisher.test.js',
    'test/rawCustodySubjectEvidence.test.js',
    'test/evidenceStorage.test.js',
    'test/aiProviderAdapters.test.js',
    'test/nvidiaModelAutoSelector.test.js',
    'test/aiProviderRegistry.test.js',
    'test/apiGuard.test.js',
    'test/authenticity.test.js',
    'test/coreRefIntegrity.test.js',
    'test/githubRepoSecurity.test.js',
    'test/hardening.test.js',
    'test/malwareScan.test.js',
    'test/privacy.test.js',
    'test/quarantine.test.js',
    'test/requiredCheckBoundary.test.js',
    'test/safeInformationRetrieval.test.js',
    'test/security.test.js',
  ]);
  assert.deepEqual(TEST_MAIN_CATEGORIES.utility, [
    'test/commit.test.js',
    'test/config.test.js',
    'test/failureIssue.test.js',
    'test/installGitHooks.test.js',
    'test/repair.test.js',
    'test/report.test.js',
    'test/snapshot.test.js',
  ]);
  assert.deepEqual(TEST_MAIN_CATEGORIES.maintenance, [
    'test/aiConflictLedger.test.js',
    'test/aiHandoffContinuation.test.js',
    'test/aiConflictResolution.test.js',
    'test/devlogAccountability.test.js',
    'test/cruCodeCatalog.test.js',
    'test/diagnosticCouncilEscalation.test.js',
    'test/devlogPruneArchive.test.js',
    'test/collisions.test.js',
    'test/designBriefGate.test.js',
    'test/docSync.test.js',
    'test/folderTopology.test.js',
    'test/globalPolicy.test.js',
    'test/globalRepositoryGovernance.test.js',
    'test/handoffPolicy.test.js',
    'test/continuityAudit.test.js',
    'test/continuityEnforcement.test.js',
    'test/injectedBranchRelationships.test.js',
    'test/injectedGovernanceAdaptive.test.js',
    'test/multiAiDeliberation.test.js',
    'test/multiAiOrchestrator.test.js',
    'test/mutationClaims.test.js',
    'test/testing-tool-suite.test.js',
    'test/taskRouting.test.js',
    'test/testCadence.test.js',
    'test/workflow.test.js',
    'test/workflowLint.test.js',
  ]);
});

preserve('registry','strict classification certification rejects unresolved future tests while execution may isolate them', () => {
  assert.throws(() => mainCategoryForTest('test/futureSubsystem.test.js'), /Unclassified test "test\/futureSubsystem\.test\.js"/);
  assert.throws(() => validateTestClassification([...discoverTests(), 'test/futureSubsystem.test.js']), /Unclassified test "test\/futureSubsystem\.test\.js"/);
  const report = validateTestClassification([...discoverTests(), 'test/futureSubsystem.test.js'], { allowUnresolved: true });
  assert.equal(report.ok, false);
  assert.equal(report.unresolved.length, 1);
  assert.equal(report.unresolved[0].file, 'test/futureSubsystem.test.js');
});

preserve('registry','every test file listed in the cadence registry actually exists', () => {
  for (const file of Object.keys(TEST_CADENCE)) assert.ok(fs.existsSync(path.join(__dirname, '..', file)), `${file} referenced in TEST_CADENCE does not exist`);
});

preserve('registry','every test file listed in the cadence registry has a valid tier', () => {
  for (const [file, tier] of Object.entries(TEST_CADENCE)) assert.ok(CADENCE_TIERS.includes(tier), `${file} has invalid tier "${tier}"`);
});

preserve('registry','every audit script listed in AUDIT_CADENCE is a real package.json script', () => {
  const scripts = require('../package.json').scripts;
  for (const tier of CADENCE_TIERS) for (const script of AUDIT_CADENCE[tier] || []) assert.ok(scripts[script], `AUDIT_CADENCE.${tier} references unknown script "${script}"`);
});

preserve('registry','every on-error trigger only lists read-only audits, never a mutating fixer', () => {
  const forbidden = ['repair', 'fix-commit', 'scrub:privacy', 'docs:sync'];
  for (const [trigger, scripts] of Object.entries(ERROR_TRIGGERS)) for (const script of scripts) assert.ok(!forbidden.includes(script), `on-error trigger "${trigger}" must not run mutating script "${script}" unattended`);
});

preserve('registry','Orchestrator automatically owns every current test file through discovery plus governed classification', () => {
  const files = discoverTests();
  const categorized = categorizedTests();
  assert.equal(categorized.length, files.length);
  assert.deepEqual(categorized.map((item) => item.file), files);
  for (const item of categorized) {
    assert.equal(item.category, categoryForTest(item.file));
    assert.equal(item.subcategory, categoryForTest(item.file));
    assert.equal(item.mainCategory, mainCategoryForTest(item.file));
    assert.ok(item.category.length > 0);
    assert.ok(MAIN_CATEGORIES.includes(item.mainCategory));
    assert.ok(CADENCE_TIERS.includes(item.cadence));
  }
});

preserve('requests','explicit category requests are still selected entirely by the Orchestrator', () => {
  const all = discoverTests();
  for (const mainCategory of MAIN_CATEGORIES) {
    const selection = selectTestsForCategory(mainCategory);
    assert.deepEqual(selection.tests, [...TEST_MAIN_CATEGORIES[mainCategory]].sort());
    assert.deepEqual(selection.mainCategories, [mainCategory]);
    assert.equal(selection.fullSuite, selection.tests.length === all.length);
    for (const file of selection.tests) assert.equal(mainCategoryForTest(file), mainCategory);
  }
  assert.throws(() => selectTestsForCategory('other'), /Unknown main category "other"/);
});

preserve('requests','category, all, and random-category requests execute only through Orchestrator-owned selections', () => {
  const categoryCalls = [];
  const categoryRun = (executable, args) => { categoryCalls.push({ executable, args }); return { status: 0 }; };
  const categoryResult = runCategory('security', categoryRun);
  assert.equal(categoryResult.ok, true);
  assert.deepEqual(categoryResult.selection.tests, [...TEST_MAIN_CATEGORIES.security].sort());
  assert.equal(categoryCalls.length, 1);
  assert.deepEqual(categoryCalls[0].args.slice(0, 1), ['--test']);
  assert.deepEqual(categoryCalls[0].args.slice(1), [...TEST_MAIN_CATEGORIES.security].sort());

  const previousTransportSource = process.env.CRUCIBLE_TEST_REQUEST_SOURCE;
  delete process.env.CRUCIBLE_TEST_REQUEST_SOURCE;
  try {
    const allCalls = [];
    const allResult = runRequested('all', '', (executable, args) => { allCalls.push({ executable, args }); return { status: 0 }; });
    assert.equal(allResult.ok, true);
    assert.equal(allResult.selection.fullSuite, true);
    assert.deepEqual(allResult.selection.tests, discoverTests());
    assert.equal(allCalls.length, 1);

    const randomCalls = [];
    const randomResult = runRequested('run a random test category', '', (executable, args) => { randomCalls.push({ executable, args }); return { status: 0 }; });
    assert.equal(randomResult.ok, true);
    assert.equal(randomResult.selection.mainCategories.length, 1);
    const chosen = randomResult.selection.mainCategories[0];
    assert.ok(MAIN_CATEGORIES.includes(chosen));
    assert.deepEqual(randomResult.selection.tests, [...TEST_MAIN_CATEGORIES[chosen]].sort());
    assert.equal(randomCalls.length, 1);
    assert.deepEqual(randomCalls[0].args.slice(0, 1), ['--test']);
    assert.deepEqual(randomCalls[0].args.slice(1), [...TEST_MAIN_CATEGORIES[chosen]].sort());
  } finally {
    if (previousTransportSource === undefined) delete process.env.CRUCIBLE_TEST_REQUEST_SOURCE;
    else process.env.CRUCIBLE_TEST_REQUEST_SOURCE = previousTransportSource;
  }
});

test('change-impact selection retains bounded work and escalates unknown runtime changes',t=>{
  const known=selectTestsForChanges(['src/testCadence.js']);
  const unknown=selectTestsForChanges([['src', `${'future'}UnknownSubsystem.js`].join('/')]);
  // Unknown source paths are independently checked against discovery, not an invented suite count.
  const all=discoverTests();
  const knownValid=s=>!s.fullSuite&&s.tests.includes('test/testCadence.test.js')&&s.categories.includes('testCadence')&&s.mainCategories.includes('maintenance')&&s.tests.length<all.length;
  const unknownValid=s=>s.fullSuite&&JSON.stringify(s.tests)===JSON.stringify(all)&&JSON.stringify(s.mainCategories)===JSON.stringify([...MAIN_CATEGORIES].sort());
  measure(t,'bounded-known-impact',()=>knownValid(known),()=>knownValid(unknown));
  measure(t,'fail-safe-unmapped-runtime',()=>unknownValid(unknown),()=>unknownValid(known));
});

test('governance and package metadata select original mandatory test boundaries',t=>{
  const governance=selectTestsForChanges(['AI-HANDOFF.json','DEVLOG.md']);
  const pkg=selectTestsForChanges(['package.json']);
  for(const [caseId,s,expectedCategories,required] of [
    ['governance-change',governance,['maintenance'],['test/workflow.test.js','test/handoffPolicy.test.js','test/continuityAudit.test.js','test/continuityEnforcement.test.js','test/testCadence.test.js']],
    ['package-contract',pkg,['code','maintenance'],['test/repairLearningCli.test.js','test/testCadence.test.js','test/workflow.test.js']],
  ]) {
    const valid=result=>!result.fullSuite&&JSON.stringify(result.mainCategories)===JSON.stringify(expectedCategories)&&required.every(f=>result.tests.includes(f));
    measure(t,caseId,()=>valid(s),()=>valid({...s,tests:s.tests.filter(f=>f!==required[0])}));
  }
});

preserve('tiers','testsForTier("every-push") includes every test file the registry does not explicitly move elsewhere', () => {
  const allFiles = discoverTests();
  const everyPush = testsForTier('every-push');
  const explicitlyMoved = Object.keys(TEST_CADENCE).filter((file) => TEST_CADENCE[file] !== 'every-push');
  for (const file of allFiles) {
    if (explicitlyMoved.includes(file)) assert.ok(!everyPush.includes(file), `${file} is tagged for a slower cadence but still appears in every-push`);
    else assert.ok(everyPush.includes(file), `${file} is untagged (defaults to every-push) but is missing from testsForTier('every-push')`);
  }
});

preserve('tiers','testsForTier is cumulative: a slower tier always includes everything a faster tier includes', () => {
  const everyPush = testsForTier('every-push');
  const daily = testsForTier('daily');
  const weekly = testsForTier('weekly');
  const monthly = testsForTier('monthly');
  for (const file of everyPush) assert.ok(daily.includes(file));
  for (const file of daily) assert.ok(weekly.includes(file));
  for (const file of weekly) assert.ok(monthly.includes(file));
  assert.ok(daily.includes('test/hostedMultiRepositoryIntegration.test.js'));
  assert.ok(!everyPush.includes('test/hostedMultiRepositoryIntegration.test.js'));
  assert.ok(weekly.includes('test/globalRepositoryGovernance.test.js'));
  assert.ok(!daily.includes('test/globalRepositoryGovernance.test.js'));
});

preserve('tiers','auditsForTier is cumulative across escalating tiers', () => {
  const everyPush = auditsForTier('every-push');
  const daily = auditsForTier('daily');
  const monthly = auditsForTier('monthly');
  for (const script of everyPush) assert.ok(daily.includes(script));
  assert.ok(daily.includes('audit:core-ref'));
  assert.ok(!everyPush.includes('audit:core-ref'));
  assert.ok(monthly.includes('audit:reproducibility'), 'monthly must still include weekly-tier audits');
});

preserve('diagnostics','auditsForError returns the mapped read-only diagnostics and rejects an unknown trigger', () => {
  assert.deepEqual(auditsForError('self-test-failure'), ['audit:core-ref', 'audit:github-security', 'audit:collisions']);
  assert.throws(() => auditsForError('made-up-trigger'), /Unknown on-error trigger "made-up-trigger"/);
});

test('legacy tier executes exactly one test invocation and one audit invocation, with real status boundaries',t=>{
  const execute = failingAudit => {
    const calls=[];
    const result=runTier('every-push',(executable,args)=>{calls.push(args);return {status:args.includes(failingAudit)?1:0};});
    return {calls,result};
  };
  const pass=execute('');const fail=execute('audit:security');
  const exact=({calls,result})=>result.tier==='every-push'&&calls.filter(a=>a.includes('--test')).length===1&&calls.length===1+auditsForTier('every-push').length;
  assert.equal(exact(fail),true);
  assert.equal(fail.result.ok,false);
  assert.equal(fail.result.outcomes.find(x=>x.label==='npm run audit:security').ok,false);
  assert.equal(fail.result.outcomes.find(x=>x.label==='npm run validate').ok,true);
  measure(t,'tier-invocation-cardinality',()=>exact(pass),()=>exact({...pass,calls:[...pass.calls,...pass.calls]}));
  measure(t,'tier-audit-status',()=>pass.result.ok,()=>fail.result.ok);
});

preserve('diagnostics','runError runs only the mapped diagnostics and never touches an audit outside the trigger\'s list', () => {
  const calls = [];
  const run = (executable, args) => { calls.push(args.join(' ')); return { status: 0 }; };
  const result = runError('handoff-policy-failure', run);
  assert.equal(result.trigger, 'handoff-policy-failure');
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /audit:ai-conflict-governance/);
});


preserve('requests','auto-repair workflow changes select the executable repair command contract', () => {
  const selection = selectTestsForChanges(['.github/workflows/auto-repair-learning.yml']);
  assert.equal(selection.fullSuite,false);
  assert.ok(selection.tests.includes('test/repairLearningCli.test.js'));
  assert.ok(selection.tests.includes('test/workflow.test.js'));
});

for(const group of [...new Set(preserved.map(c=>c.group))])test('controlled cadence core '+group,t=>{
  for(const c of preserved.filter(x=>x.group===group))c.fn(t);
  if(group==='registry'){
    const all=discoverTests();
    const valid=files=>{try{return validateTestClassification(files)===true;}catch{return false;}};
    measure(t,'exact-inventory-completeness',()=>valid(all),()=>valid(all.slice(1)));
    measure(t,'unresolved-inventory-block',()=>valid(all),()=>valid([...all,'test/futureSubsystem.test.js']));
    const validTier=tier=>{try{return Number.isInteger(tierRank(tier));}catch{return false;}};
    measure(t,'registered-tier',()=>validTier('every-push'),()=>validTier('invalid-tier'));
  }else if(group==='requests'){
    const good=runCategory('security',()=>({status:0}));
    const failed=runCategory('security',()=>({status:1}));
    measure(t,'category-real-exit-status',()=>good.ok,()=>failed.ok);
    const bounded=selectTestsForChanges(['.github/workflows/auto-repair-learning.yml']);
    const broader=selectTestsForChanges(['src/future-unmapped-runtime.js']);
    const exact=r=>!r.fullSuite&&r.tests.includes('test/repairLearningCli.test.js');
    measure(t,'repair-workflow-contract',()=>exact(bounded),()=>exact(broader));
  }else if(group==='tiers'){
    const included=tests=>testsForTier('every-push').every(f=>tests.includes(f));
    measure(t,'tier-cumulative-obligation',()=>included(testsForTier('monthly')),()=>included(testsForTier('monthly').filter(f=>f!==testsForTier('every-push')[0])));
    const valid=a=>auditsForTier('every-push').every(x=>a.includes(x));
    measure(t,'audit-cumulative-obligation',()=>valid(auditsForTier('monthly')),()=>valid(auditsForTier('monthly').filter(x=>x!==auditsForTier('every-push')[0])));
  }else if(group==='diagnostics'){
    const good=runError('handoff-policy-failure',()=>({status:0}));
    const bad=runError('handoff-policy-failure',()=>({status:1}));
    measure(t,'mapped-diagnostic-exit',()=>good.ok,()=>bad.ok);
    const known=x=>{try{return auditsForError(x).length>0;}catch{return false;}};
    measure(t,'unknown-diagnostic-refusal',()=>known('handoff-policy-failure'),()=>known('made-up-trigger'));
  }
});
