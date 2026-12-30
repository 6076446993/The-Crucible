const preserved=[];function preserve(group,name,fn){preserved.push({group,name,fn});}
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const {
  loadTaskRouting,
  validateTaskRouting,
  classifyTask,
  routingRecord,
  verifyRecordedDecision,
} = require('../src/taskRouting');
const {
  parseArgs,
  repositoryFromRemote,
  selectWorktree,
  changedPaths,
  verifyArchiveLedgerPush,
} = require('../src/taskRoutingCli');

const registry = loadTaskRouting();
const repositoryId = 1344890806;
const repository = '6076446993/The-Crucible';

preserve('route-evidence','canonical routing registry is development-owned and uses a stable repository ID', () => {
  assert.equal(validateTaskRouting(registry), true);
  assert.deepEqual(registry.canonical, {
    repositoryId,
    repository,
    branch: 'development',
    path: 'TASK-ROUTING.json',
    reference: 'development:TASK-ROUTING.json',
  });
  assert.equal(registry.policies.canonicalCopies, 'forbidden');
  assert.equal(registry.repositories[0].id, repositoryId);
});

// A single controlled routing experiment retains both original destination
// families. Each actual observed branch is compared with a changed input
// from the opposite family; an unconditional route fails the control.
test('core and provider work discriminate their registered destinations', (t) => {
  const {measureTestCase}=require('../src/testLifecycle');
  const cases=[
    ...['build the knowledge database','repair the scientific learning pipeline','update governance','fix testing'].map(prompt=>({prompt,branch:'development',category:'crucible-core',opposite:'add ChatGPT MCP'})),
    ...['add ChatGPT MCP','repair the Perplexity plugin','wire Gemini','change the Nexus integration'].map(prompt=>({prompt,branch:'Plug-in',category:'crucible-plugin',opposite:'fix testing'})),
    {paths:['src/scientificLearning.js'],branch:'development',category:'crucible-core',opposite:'add ChatGPT MCP'},
    {paths:['chatgpt-mcp/server.js'],branch:'Plug-in',category:'crucible-plugin',opposite:'fix testing'},
  ];
  const match=(result,c)=>Number(result.status==='ready'&&result.repositoryId===repositoryId&&result.branch===c.branch&&result.category===c.category);
  cases.forEach((c,i)=>measureTestCase({t,testFile:'test/taskRouting.test.js',hypothesisId:'ROUTING-DESTINATION-DISCRIMINATION',caseId:'destination-'+i,metric:'exact registered destination match',unit:'count',operator:'eq',expected:1,
    observe:()=>match(classifyTask({prompt:c.prompt,paths:c.paths,project:c.prompt?'The Crucible':undefined},registry),c),
    negativeControl:()=>match(classifyTask({prompt:c.opposite,project:'The Crucible'},registry),c)}));
});

test('routing registry accepts the authentic schema and rejects each distinct malformed structural boundary',t=>{
  const {measureTestCase}=require('../src/testLifecycle');
  const cases=[
    ['schema-version',r=>r.schemaVersion=2,/schemaVersion/],
    ['canonical-id',r=>r.canonical.repositoryId=0,/positive stable repositoryId/],
    ['canonical-name',r=>r.canonical.repository='invalid',/owner\/name/],
    ['canonical-ref',r=>r.canonical.branch='main',/must remain/],
    ['no-repositories',r=>r.repositories=[],/At least one governed repository/],
    ['no-categories',r=>r.categories=[],/At least one task category/],
    ['repository-id',r=>r.repositories[0].id=0,/unique positive integers/],
    ['duplicate-repository-id',r=>r.repositories.push({...r.repositories[0],name:'test/another'}),/unique positive integers/],
    ['repository-name',r=>r.repositories[0].name='invalid',/unique owner\/name/],
    ['duplicate-repository-name',r=>r.repositories.push({...r.repositories[0],id:2,name:r.repositories[0].name.toLowerCase()}),/unique owner\/name/],
    ['missing-branches',r=>r.repositories[0].branches=null,/no branch registry/],
    ['array-branches',r=>r.repositories[0].branches=[],/no branch registry/],
    ['category-empty-id',r=>r.categories[0].id='',/unique non-empty strings/],
    ['duplicate-category',r=>r.categories.push({...r.categories[0]}),/unique non-empty strings/],
    ['unknown-category-repository',r=>r.categories[0].destination.repositoryId=999,/unknown stable repository ID/],
    ['unknown-category-branch',r=>r.categories[0].destination.branch='unknown',/unregistered branch/],
  ];
  for(const [caseId,mutate,error] of cases){
    const malformed=structuredClone(registry);mutate(malformed);
    function accepts(candidate){
      try{return Number(validateTaskRouting(candidate));}
      catch(e){assert.match(e.message,error);return 0;}
    }
    measureTestCase({t,testFile:'test/taskRouting.test.js',hypothesisId:'ROUTING-REGISTRY-INTEGRITY',caseId,metric:'schema acceptance',unit:'count',operator:'eq',expected:1,observe:()=>accepts(registry),negativeControl:()=>accepts(malformed)});
  }
});
test('route-record integrity permits the exact push and rejects altered evidence fields',t=>{
  const {measureTestCase}=require('../src/testLifecycle');
  const prompt='task routing', paths=['src/taskRouting.js','AI-HANDOFF.json','DEVLOG.md'];
  const record=routingRecord(classifyTask({prompt,paths},registry),{prompt,paths});
  const valid={record,repositoryId,repository,branch:'development',prompt,paths};
  const cases=[
    ['absent-record',{record:null},/taskRouting is required/],
    ['category',{record:{...record,category:'unregistered'}},/not registered/],
    ['stable-record-id',{record:{...record,repositoryId:1}},/Recorded repositoryId/],
    ['record-repository',{record:{...record,repository:'other/repository'}},/Recorded repository/],
    ['record-branch',{record:{...record,branch:'Plug-in'}},/Recorded branch/],
    ['empty-reason',{record:{...record,reason:''}},/carry a reason/],
    ['invalid-time',{record:{...record,selectedAt:'invalid'}},/parseable selectedAt/],
    ['invalid-prompt-sha',{record:{...record,promptSha256:'invalid'}},/SHA-256 prompt/],
    ['invalid-path-sha',{record:{...record,affectedPathsSha256:'invalid'}},/SHA-256 prompt/],
  ];
  for(const [caseId,patch,error] of cases){
    const accepts=input=>{try{return Number(verifyRecordedDecision(input,registry).ok)}catch(e){assert.match(e.message,error);return 0}};
    measureTestCase({t,testFile:'test/taskRouting.test.js',hypothesisId:'ROUTING-RECORD-INTEGRITY',caseId,metric:'push verification acceptance',unit:'count',operator:'eq',expected:1,observe:()=>accepts(valid),negativeControl:()=>accepts({...valid,...patch})});
  }
});

test('routing access decision refuses unknown policy or ambiguous destination inputs',t=>{
  const {measureTestCase}=require('../src/testLifecycle');
  const ready={prompt:'fix testing'};
  const unknownPolicy=structuredClone(registry);
  unknownPolicy.categories.find(c=>c.id==='crucible-core').access='unregistered-policy';
  const cases=[
    ['unregistered-access',()=>classifyTask(ready,unknownPolicy), 'blocked'],
    ['conflicting-prompt',()=>classifyTask({prompt:'fix testing and add ChatGPT MCP'},registry),'ambiguous'],
    ['unknown-explicit-repository',()=>classifyTask({explicit:{repository:'other/repo',branch:'development'}},registry),'blocked'],
    ['unknown-category-for-branch',()=>{const copy=structuredClone(registry);copy.repositories[0].branches.unmapped={role:'unmapped'};return classifyTask({explicit:{repository,branch:'unmapped'}},copy)},'blocked'],
  ];
  for(const [caseId,negative,status] of cases){
    measureTestCase({t,testFile:'test/taskRouting.test.js',hypothesisId:'ROUTING-FAIL-CLOSED',caseId,metric:'ready decision count',unit:'count',operator:'eq',expected:1,observe:()=>Number(classifyTask(ready,registry).status==='ready'),negativeControl:()=>{const result=negative();if(result.status!=='ready')assert.equal(result.status,status);return Number(result.status==='ready')}});
  }
  const badRegistryPath=require('node:path').join(require('node:os').tmpdir(),'nonexistent-routing-registry-'+require('node:crypto').randomUUID()+'.json');
  measureTestCase({t,testFile:'test/taskRouting.test.js',hypothesisId:'ROUTING-FAIL-CLOSED',caseId:'missing-registry',metric:'load acceptance',unit:'count',operator:'eq',expected:1,observe:()=>Number(loadTaskRouting().schemaVersion===1),negativeControl:()=>{try{loadTaskRouting(badRegistryPath);return 1}catch(e){assert.match(e.message,/Cannot read the canonical task-routing registry/);return 0}}});
});

preserve('route-evidence','root dependency security patches are registered core work at the push boundary', () => {
  const paths = ['package-lock.json', 'AI-HANDOFF.json', 'DEVLOG.md'];
  const prompt = 'Repair a locked core dependency advisory';
  const decision = classifyTask({ prompt, paths }, registry);
  assert.equal(decision.category, 'crucible-core');
  const record = routingRecord(decision, { prompt, paths });
  assert.equal(verifyRecordedDecision({ record, repositoryId, repository, branch: 'development', prompt, paths }, registry).ok, true);
  assert.throws(() => verifyRecordedDecision({ record, repositoryId, repository, branch: 'Plug-in', prompt, paths }, registry), /does not match routed branch/);
});

preserve('authorization','explicit registered destination overrides automatic wording but cannot create a branch or write main', () => {
  const explicit = classifyTask({
    prompt: 'task routing governance',
    paths: ['src/taskRouting.js'],
    explicit: { repositoryId, repository, branch: 'Plug-in' },
  }, registry);
  assert.equal(explicit.status, 'ready');
  assert.equal(explicit.category, 'crucible-plugin');
  assert.match(explicit.reason, /Explicit repository and branch/);
  const explicitRecord = routingRecord(explicit, { prompt: 'task routing governance', paths: ['src/taskRouting.js'] });
  assert.equal(explicitRecord.explicitOverride, true);
  assert.equal(verifyRecordedDecision({ record: explicitRecord, repositoryId, repository, branch: 'Plug-in', prompt: 'task routing governance', paths: ['src/taskRouting.js'] }, registry).ok, true);

  const unregistered = classifyTask({ prompt: 'core engine', explicit: { repositoryId, repository, branch: 'new-work' } }, registry);
  assert.equal(unregistered.status, 'blocked');
  assert.match(unregistered.reason, /never creates a branch/);

  const main = classifyTask({ prompt: 'release to main', explicit: { repositoryId, repository, branch: 'main' }, operation: 'promotion', ownerAuthorized: true, systemWorkflow: true }, registry);
  assert.equal(main.status, 'blocked');
  assert.equal(main.branch, 'main');
  assert.match(main.reason, /through release/);
});

preserve('authorization','multi-category paths require repository-scoped commits and conflicting signals ask one question', () => {
  const split = classifyTask({ paths: ['src/scientificLearning.js', 'chatgpt-mcp/server.js'] }, registry);
  assert.equal(split.status, 'split-required');
  assert.deepEqual(split.routes.map((route) => route.branch).sort(), ['Plug-in', 'development']);

  const conflict = classifyTask({ prompt: 'add ChatGPT MCP', paths: ['src/scientificLearning.js'] }, registry);
  assert.equal(conflict.status, 'ambiguous');
  assert.equal(conflict.requiresQuestion, true);
  assert.match(conflict.question, /Should this task use/);

  const unknown = classifyTask({ prompt: 'do the unrelated thing', project: 'unregistered project' }, registry);
  assert.equal(unknown.status, 'unknown');
  assert.equal(unknown.requiresQuestion, true);
  assert.match(unknown.question, /Which registered task category/);
});

preserve('authorization','ci-monitor is automation-only, Archive is read-only by default, and release is workflow-only', () => {
  const monitor = classifyTask({ prompt: 'sync CI monitor snapshot', operation: 'snapshot-sync' }, registry);
  assert.equal(monitor.status, 'blocked');
  assert.equal(classifyTask({ prompt: 'sync CI monitor snapshot', operation: 'snapshot-sync', automation: true }, registry).status, 'ready');

  assert.equal(classifyTask({ prompt: 'read archived reference', operation: 'read' }, registry).status, 'ready');
  assert.equal(classifyTask({ prompt: 'write historical material' }, registry).status, 'blocked');
  assert.equal(classifyTask({ prompt: 'write historical material', ownerAuthorized: true }, registry).status, 'ready');

  assert.equal(classifyTask({ prompt: 'release to main', operation: 'promotion', ownerAuthorized: true }, registry).status, 'blocked');
  const release = classifyTask({ prompt: 'release to main', operation: 'promotion', ownerAuthorized: true, systemWorkflow: true }, registry);
  assert.equal(release.status, 'ready');
  assert.equal(release.branch, 'release');
  assert.equal(release.nextBranch, 'main');
});

preserve('authorization','routing itself never authorizes branch creation or deletion', () => {
  for (const operation of ['create-branch', 'delete-branch']) {
    const result = classifyTask({ prompt: 'task routing', project: 'The Crucible', operation }, registry);
    assert.equal(result.status, 'blocked');
    assert.match(result.reason, new RegExp(operation));
  }
  assert.throws(() => changedPaths('0'.repeat(40), 'a'.repeat(40)), /OPS-0045.*new branch push/i);
});

preserve('archive','the Archive exception accepts only the canonical one-file DEVLOG retention ledger', () => {
  const accepted = verifyArchiveLedgerPush({ repository, branch: 'Archive', paths: ['Devlog-Pruned'], registry });
  assert.deepEqual(accepted, {
    ok: true,
    status: 'archive-devlog-pruned-only',
    repository,
    branch: 'Archive',
    paths: ['Devlog-Pruned'],
  });
  assert.equal(verifyArchiveLedgerPush({ repository, branch: 'development', paths: ['Devlog-Pruned'], registry }), null);
  assert.throws(
    () => verifyArchiveLedgerPush({ repository, branch: 'Archive', paths: ['Devlog-Pruned', 'README.md'], registry }),
    /OPS-0045.*one-file Devlog-Pruned/i,
  );
  assert.throws(
    () => verifyArchiveLedgerPush({ repository: 'other/The-Crucible', branch: 'Archive', paths: ['Devlog-Pruned'], registry }),
    /OPS-0045.*not the canonical repository/i,
  );
});

preserve('route-evidence','a durable route record carries category, stable destination, reason, and prompt/path digests', () => {
  const prompt = 'implement task routing';
  const paths = ['src/taskRouting.js', 'test/taskRouting.test.js'];
  const decision = classifyTask({ prompt, paths }, registry);
  const record = routingRecord(decision, { prompt, paths, selectedAt: '2026-09-12T19:34:00Z' });
  assert.equal(record.category, 'crucible-core');
  assert.equal(record.repositoryId, repositoryId);
  assert.equal(record.repository, repository);
  assert.equal(record.branch, 'development');
  assert.equal(record.explicitOverride, false);
  assert.match(record.reason, /crucible-core/);
  assert.match(record.promptSha256, /^[a-f0-9]{64}$/);
  assert.match(record.affectedPathsSha256, /^[a-f0-9]{64}$/);
});

preserve('route-evidence','push verification blocks a wrong stable ID, repository, branch, path category, unknown path, and mixed commit', () => {
  const verifiedPaths = ['src/taskRouting.js', 'AI-HANDOFF.json', 'DEVLOG.md'];
  const record = routingRecord(classifyTask({ prompt: 'task routing', paths: verifiedPaths }, registry), { prompt: 'task routing', paths: verifiedPaths });
  const base = { record, repositoryId, repository, branch: 'development', prompt: 'task routing' };
  assert.equal(verifyRecordedDecision({ ...base, paths: verifiedPaths }, registry).ok, true);
  assert.throws(() => verifyRecordedDecision({ ...base, repositoryId: 1, paths: ['src/taskRouting.js'] }, registry), /OPS-0045.*stable ID/);
  assert.throws(() => verifyRecordedDecision({ ...base, repository: 'other/repository', paths: ['src/taskRouting.js'] }, registry), /OPS-0045.*does not match routed repository/);
  assert.throws(() => verifyRecordedDecision({ ...base, branch: 'Plug-in', paths: ['src/taskRouting.js'] }, registry), /OPS-0045.*does not match routed branch/);
  assert.throws(() => verifyRecordedDecision({ ...base, paths: ['chatgpt-mcp/server.js'] }, registry), /OPS-0045.*select crucible-plugin/);
  assert.throws(() => verifyRecordedDecision({ ...base, paths: ['unregistered.bin'] }, registry), /OPS-0045.*not registered/);
  assert.throws(() => verifyRecordedDecision({ ...base, paths: ['src/scientificLearning.js', 'chatgpt-mcp/server.js'] }, registry), /OPS-0045.*multiple categories/);
  assert.throws(() => verifyRecordedDecision({ ...base, paths: ['src/taskRouting.js'] }, registry), /OPS-0045.*affected-path digest/);
  assert.throws(() => verifyRecordedDecision({ ...base, paths: verifiedPaths, prompt: 'different prompt' }, registry), /OPS-0045.*prompt digest/);
});

test('CLI preserves literal arguments and exact HTTPS or SSH remote identity, never an unrelated remote', t => {
  const {measureTestCase}=require('../src/testLifecycle');
  const args=['--prompt','hello; whoami','--path','src/a.js','--path','test/a.test.js','--owner-authorized'];
  const parsed={paths:['src/a.js','test/a.test.js'],prompt:'hello; whoami','owner-authorized':true};
  assert.deepEqual(parseArgs(args),parsed);
  const good=['https://github.com/6076446993/The-Crucible.git','git@github.com:6076446993/The-Crucible.git','ssh://git@github.com/6076446993/The-Crucible.git','https://GitHub.com/6076446993/The-Crucible.git/'];
  const accepts=value=>{try{repositoryFromRemote(value);return 1;}catch(e){assert.match(e.message,/OPS-0045/);return 0;}};
  for(const value of good) assert.equal(repositoryFromRemote(value),repository);
  const controls=[
    ['foreign-host','https://example.invalid/owner/repo.git'],
    ['lookalike-host','https://notgithub.com/6076446993/The-Crucible.git'],
    ['github-path-not-host','https://example.invalid/github.com/6076446993/The-Crucible.git'],
    ['wrong-protocol','ftp://github.com/6076446993/The-Crucible.git'],
    ['query-not-identity','https://github.com/6076446993/The-Crucible.git?control=yes'],
    ['malformed-owner','https://github.com/other%2Fowner/The-Crucible.git'],
    ['fragment-not-identity','https://github.com/6076446993/The-Crucible#control'],
    ['path-not-repo','https://github.com/6076446993/..'],
  ];
  for(const [id,bad] of controls)measureTestCase({t,testFile:'test/taskRouting.test.js',hypothesisId:'ROUTING-ENDPOINT-EXACT-HOST',caseId:id,metric:'remote identity admitted',unit:'count',operator:'eq',expected:1,observe:()=>accepts(good[0]),negativeControl:()=>accepts(bad)});
});

preserve('worktree','pre-write rerouting finds an attached branch or one unambiguous exact-tip detached worktree', () => {
  const sha = 'a'.repeat(40);
  const attached = `worktree C:/work/dev\nHEAD ${'b'.repeat(40)}\nbranch refs/heads/development\n\nworktree C:/work/plugin\nHEAD ${sha}\ndetached\n`;
  assert.equal(selectWorktree(attached, 'development', 'b'.repeat(40)), 'C:/work/dev');
  assert.equal(selectWorktree(attached, 'Plug-in', sha), 'C:/work/plugin');
  assert.equal(selectWorktree(`${attached}\nworktree C:/work/plugin-two\nHEAD ${sha}\ndetached\n`, 'Plug-in', sha), null, 'two exact detached candidates must not be guessed between');
});

preserve('route-evidence','the checked-in active handoff records the same canonical route', () => {
  const handoff = JSON.parse(fs.readFileSync('AI-HANDOFF.json', 'utf8'));
  const record = handoff.activePlan.taskRouting;
  assert.equal(record.category, 'crucible-core');
  assert.equal(record.repositoryId, repositoryId);
  assert.equal(record.repository, repository);
  assert.equal(record.branch, 'development');
  // The route has to be one the dispatcher decided, not a sentence someone wrote in passing.
  // The earlier assertion looked for the phrase "task-category dispatcher", which the dispatcher
  // never emits - it only ever passed because the reason had been hand-written, and it went red
  // the moment a later session hand-wrote a different, perfectly accurate summary of the work.
  // Two properties actually distinguish a computed route, and both are checked here instead: a
  // `ready` decision states which signal selected the category, in the dispatcher's own bounded
  // wording, and a recorded decision carries the hashes binding it to the exact prompt and
  // affected paths. A prose summary has neither.
  if (record.explicitOverride) {
    // An exact owner repository/branch instruction is an existing dispatcher path.
    // Negative wording such as "do not promote" can select release by keyword;
    // the supported explicit route still binds the exact repository and branch.
    assert.equal(record.reason, `Explicit repository and branch instruction selected ${record.repository}:${record.branch}.`);
  } else {
    assert.match(record.reason, new RegExp(`^(Affected paths select|Task wording selects|Project context selects) ${record.category}\\.$`));
  }
  assert.match(String(record.promptSha256 || ''), /^[a-f0-9]{64}$/);
  assert.match(String(record.affectedPathsSha256 || ''), /^[a-f0-9]{64}$/);
  assert.equal(typeof record.explicitOverride, 'boolean');
  // The binding is only worth anything if it binds to this file's own prompt.
  assert.equal(record.promptSha256, createHash('sha256').update(String(handoff.activePlan.currentPrompt || '')).digest('hex'));
});

preserve('snapshot','canonical snapshot is an existing automation-only route, never generic development or promotion',()=>{
  const prompt='canonical snapshot';
  assert.equal(classifyTask({prompt,operation:'canonical-snapshot'},registry).status,'blocked');
  const allowed=classifyTask({prompt,operation:'canonical-snapshot',automation:true},registry);
  assert.equal(allowed.status,'ready');assert.equal(allowed.branch,'crucible-canonical');
  assert.equal(classifyTask({prompt,operation:'write',automation:true},registry).status,'blocked');
});

preserve('snapshot','canonical snapshot pre-push checks exact main source, existing previous ref, and ancestry',()=>{
  const {verifyCanonicalSnapshotPush}=require('../src/taskRoutingCli');
  const old='1'.repeat(40),main='2'.repeat(40);
  const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repository,GITHUB_REPOSITORY_ID:String(repositoryId),GITHUB_REF:'refs/heads/main',GITHUB_WORKFLOW_REF:repository+'/.github/workflows/canonical-snapshot.yml@refs/heads/main',GITHUB_EVENT_NAME:'schedule',GITHUB_SHA:main,GITHUB_WORKFLOW_SHA:main};
  const calls=[];
  const runGit=args=>{calls.push(args);if(args[0]==='merge-base')return '';return args[2].includes('crucible-canonical')?old:main};
  const input={repository,branch:'crucible-canonical',localSha:main,remoteSha:old,registry,environment:env,runGit};
  assert.equal(verifyCanonicalSnapshotPush(input).ok,true);assert.deepEqual(calls.at(-1),['merge-base','--is-ancestor',old,main]);
  for(const patch of [{GITHUB_ACTIONS:'false'},{GITHUB_REPOSITORY_ID:'999'},{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_REF:'refs/heads/development'},{GITHUB_WORKFLOW_REF:repository+'/other@refs/heads/main'},{GITHUB_WORKFLOW_SHA:'3'.repeat(40)}])assert.throws(()=>verifyCanonicalSnapshotPush({...input,environment:{...env,...patch}}),/exact original main workflow/);
  assert.throws(()=>verifyCanonicalSnapshotPush({...input,remoteSha:'0'.repeat(40)}),/existing branch/);
  assert.throws(()=>verifyCanonicalSnapshotPush({...input,repository:'other/repo'}),/exact existing automation-only route/);
  assert.throws(()=>verifyCanonicalSnapshotPush({...input,runGit:args=>args[0]==='merge-base'?(()=>{throw Error('diverged')})():runGit(args)}),/diverged/);
  assert.throws(()=>verifyCanonicalSnapshotPush({...input,runGit:args=>args[2]?.includes('origin/main')?'3'.repeat(40):runGit(args)}),/source or previous ref differs/);
  assert.equal(verifyCanonicalSnapshotPush({...input,branch:'development'}),null);
});

for(const group of [...new Set(preserved.map(c=>c.group))])test('controlled route '+group,t=>{
  const {measureTestCase}=require('../src/testLifecycle');
  const measure=(id,observe,negativeControl)=>measureTestCase({t,testFile:'test/taskRouting.test.js',hypothesisId:'ROUTING-CONTROLLED-'+group,caseId:id,metric:'route condition matched',unit:'count',operator:'eq',expected:1,observe:()=>Number(observe()),negativeControl:()=>Number(negativeControl())});
  for(const c of preserved.filter(x=>x.group===group))c.fn(t);
  const ok=fn=>{try{return fn()?.ok===true;}catch{return false;}};
  if(group==='route-evidence'){
    const prompt='task routing',paths=['src/taskRouting.js','AI-HANDOFF.json','DEVLOG.md'];
    const record=routingRecord(classifyTask({prompt,paths},registry),{prompt,paths});
    const input={record,repositoryId,repository,branch:'development',prompt,paths};
    for(const [id,patch] of [
      ['mismatched-stable-endpoint',{repositoryId:999}],
      ['changed-real-paths',{paths:['src/taskRouting.js']}],
      ['changed-real-prompt',{prompt:prompt+' changed'}],
      ['mixed-routes',{paths:['src/taskRouting.js','chatgpt-mcp/server.js']}],
      ['unknown-path',{paths:['unregistered.bin']}],
    ])measure(id,()=>ok(()=>verifyRecordedDecision(input,registry)),()=>ok(()=>verifyRecordedDecision({...input,...patch},registry)));
  }else if(group==='authorization'){
    const ready=input=>classifyTask(input,registry).status==='ready';
    const paired=[
      ['snapshot-automation',{prompt:'sync CI monitor snapshot',operation:'snapshot-sync',automation:true},{prompt:'sync CI monitor snapshot',operation:'snapshot-sync'}],
      ['archive-owner',{prompt:'write historical material',ownerAuthorized:true},{prompt:'write historical material'}],
      ['release-workflow',{prompt:'release to main',operation:'promotion',ownerAuthorized:true,systemWorkflow:true},{prompt:'release to main',operation:'promotion',ownerAuthorized:true}],
      ['branch-creation',{prompt:'task routing'},{prompt:'task routing',operation:'create-branch'}],
      ['branch-deletion',{prompt:'task routing'},{prompt:'task routing',operation:'delete-branch'}],
      ['ambiguous-route',{prompt:'fix testing'},{prompt:'fix testing and add ChatGPT MCP'}],
    ];
    for(const [id,good,bad] of paired)measure(id,()=>ready(good),()=>ready(bad));
  }else if(group==='archive'){
    const input={repository,branch:'Archive',paths:['Devlog-Pruned'],registry};
    for(const [id,patch] of [['extra-file',{paths:['Devlog-Pruned','README.md']}],['noncanonical-repo',{repository:'other/repo'}]])measure(id,()=>ok(()=>verifyArchiveLedgerPush(input)),()=>ok(()=>verifyArchiveLedgerPush({...input,...patch})));
  }else if(group==='worktree'){
    const sha='1'.repeat(40);
    const one=`worktree /fixture/plugin\nHEAD ${sha}\ndetached\n`;
    const two=one+`\nworktree /fixture/plugin2\nHEAD ${sha}\ndetached\n`;
    measure('unique-exact-detached-tip',()=>selectWorktree(one,'Plug-in',sha)==='/fixture/plugin',()=>selectWorktree(two,'Plug-in',sha)==='/fixture/plugin');
    measure('stale-detached-tip',()=>selectWorktree(one,'Plug-in',sha)==='/fixture/plugin',()=>selectWorktree(one,'Plug-in','2'.repeat(40))==='/fixture/plugin');
  }else if(group==='snapshot'){
    const {verifyCanonicalSnapshotPush}=require('../src/taskRoutingCli');const old='1'.repeat(40),main='2'.repeat(40);
    const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repository,GITHUB_REPOSITORY_ID:String(repositoryId),GITHUB_REF:'refs/heads/main',GITHUB_WORKFLOW_REF:repository+'/.github/workflows/canonical-snapshot.yml@refs/heads/main',GITHUB_EVENT_NAME:'schedule',GITHUB_SHA:main,GITHUB_WORKFLOW_SHA:main};
    const runGit=args=>args[0]==='merge-base'?'':args[2].includes('crucible-canonical')?old:main;
    const input={repository,branch:'crucible-canonical',localSha:main,remoteSha:old,registry,environment:env,runGit};
    const controls=[['actions-required',{environment:{...env,GITHUB_ACTIONS:'false'}}],['wrong-workflow-tip',{environment:{...env,GITHUB_WORKFLOW_SHA:'3'.repeat(40)}}],['existing-ref',{remoteSha:'0'.repeat(40)}],['ancestry',{runGit:args=>{if(args[0]==='merge-base')throw Error('diverged');return runGit(args)}}],['exact-main-source',{runGit:args=>args[2]?.includes('origin/main')?'3'.repeat(40):runGit(args)}]];
    for(const [id,patch] of controls)measure(id,()=>ok(()=>verifyCanonicalSnapshotPush(input)),()=>ok(()=>verifyCanonicalSnapshotPush({...input,...patch})));
  }
});
