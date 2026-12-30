const preserved=[];function preserve(group,name,fn){preserved.push({group,name,fn});}
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ingestOwnerFiles } = require('../src/ownerFileIntake');
const { AtomicClaimExtractionQueue } = require('../src/claimExtractionWorker');

const PROJECT = 'github:owner/repo';
const AT = '2026-09-10T22:45:00.000Z';
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-owner-intake-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const queueFile = path.join(root, 'source-queue.json');
  fs.writeFileSync(queueFile, `${JSON.stringify({ schemaVersion: 1, projectId: PROJECT, updatedAt: AT, protocol: 'candidate-evidence-only', documents: [], links: [] }, null, 2)}\n`);
  return { root, queueFile };
}

function write(root, name, content) {
  const file = path.join(root, name);
  fs.writeFileSync(file, content);
  return file;
}

preserve('candidate','content-addresses owner text and YAML as candidate-only work and deduplicates a repeated intake', (t) => {
  const { root, queueFile } = fixture(t);
  const text = write(root, 'research.txt', 'This is untrusted research source material.');
  const yaml = write(root, 'workflow.yml', 'steps:\n  - run: this text must never be executed\n');
  const first = ingestOwnerFiles({ queueFile, projectId: PROJECT, files: [text, yaml], now: () => AT });
  assert.equal(first.admitted.length, 2);
  assert.equal(first.alreadyPresent.length, 0);
  assert.equal(first.candidateOnly, true);
  assert.equal(first.promotionAuthorized, false);
  const queue = JSON.parse(fs.readFileSync(queueFile, 'utf8'));
  assert.equal(queue.documents.length, 2);
  for (const document of queue.documents) {
    assert.equal(document.state, 'claim-extraction-forced-pending');
    assert.equal(document.classification, 'Insufficient Evidence');
    assert.equal(fs.readFileSync(document.durablePath).equals(fs.readFileSync(document.originalPath)), true);
    assert.equal(path.basename(document.durablePath).startsWith(document.contentSha256), true);
  }
  const second = ingestOwnerFiles({ queueFile, projectId: PROJECT, files: [text, yaml], now: () => AT });
  assert.equal(second.admitted.length, 0);
  assert.equal(second.alreadyPresent.length, 2);
  assert.equal(JSON.parse(fs.readFileSync(queueFile, 'utf8')).documents.length, 2);return {first:first.admitted.length,second:second.admitted.length};
});

preserve('candidate','deduplicates content already represented by a retrieved link', (t) => {
  const { root, queueFile } = fixture(t);
  const file = write(root, 'same.txt', 'same immutable source bytes');
  const queue = JSON.parse(fs.readFileSync(queueFile, 'utf8'));
  queue.links.push({ id: 'linked-source:one', contentSha256: sha(fs.readFileSync(file)), state: 'claim-extraction-complete' });
  fs.writeFileSync(queueFile, `${JSON.stringify(queue, null, 2)}\n`);
  const result = ingestOwnerFiles({ queueFile, projectId: PROJECT, files: [file], now: () => AT });
  assert.equal(result.admitted.length, 0);
  assert.deepEqual(result.alreadyPresent.map((item) => item.sourceId), ['linked-source:one']);
});

preserve('refusal','rejects unsupported source types before changing the queue', (t) => {
  const { root, queueFile } = fixture(t);
  const before = fs.readFileSync(queueFile);
  const file = write(root, 'program.exe', 'not an executable that intake may accept');
  assert.throws(() => ingestOwnerFiles({ queueFile, projectId: PROJECT, files: [file] }), /OPS-0043.*Unsupported owner source type/);
  assert.equal(fs.readFileSync(queueFile).equals(before), true);return JSON.parse(fs.readFileSync(queueFile,'utf8')).documents.length;
});

preserve('refusal','shares the extraction queue lock and fails closed while another worker owns it', (t) => {
  const { root, queueFile } = fixture(t);
  const file = write(root, 'research.txt', 'candidate material');
  const queue = new AtomicClaimExtractionQueue(queueFile, PROJECT);
  const held = queue.lock();
  try {
    assert.throws(() => ingestOwnerFiles({ queueFile, projectId: PROJECT, files: [file] }), /Source queue lock is held/);
  } finally { held.release(); }
  assert.equal(JSON.parse(fs.readFileSync(queueFile, 'utf8')).documents.length, 0);return JSON.parse(fs.readFileSync(queueFile,'utf8')).documents.length;
});

preserve('refusal','refuses a non-file object at the content-addressed destination', (t) => {
  const { root, queueFile } = fixture(t);
  const file = write(root, 'research.txt', 'candidate material with a blocked destination');
  const digest = sha(fs.readFileSync(file));
  fs.mkdirSync(path.join(root, `${digest}.txt`));
  assert.throws(() => ingestOwnerFiles({ queueFile, projectId: PROJECT, files: [file] }), /OPS-0043.*regular non-symbolic file/);
  assert.equal(JSON.parse(fs.readFileSync(queueFile, 'utf8')).documents.length, 0);return JSON.parse(fs.readFileSync(queueFile,'utf8')).documents.length;
});

test('owner-file CLI admits only isolated candidate work and refuses canonical P0 intake without touching queue bytes',t=>{
 const {run}=require('../src/ownerFileIntakeCli'),{measureTestCase}=require('../src/testLifecycle');const {root,queueFile}=fixture(t);
 const file=write(root,'fixture.txt','isolated test source');const env={CRUCIBLE_LEARNING_PROJECT_ID:PROJECT,CRUCIBLE_SOURCE_QUEUE:queueFile};
 const raw=fs.readFileSync(queueFile),held={...env,CRUCIBLE_LEARNING_PROJECT_ID:'github:6076446993/The-Crucible'};
 assert.throws(()=>run(['ingest',file],held,()=>{}),/OPS-0049|Recovery refused/);assert.deepEqual(fs.readFileSync(queueFile),raw);
 assert.throws(()=>run(['ingest',file],{},()=>{}),/required/);
 assert.throws(()=>run([],env,()=>{}),/Usage/);
 measureTestCase({t,testFile:'test/ownerFileIntake.test.js',hypothesisId:'OWNER-INTAKE-CLI-CANDIDATE-ONLY',caseId:'new-vs-duplicate',metric:'new candidate records',unit:'count',operator:'eq',expected:1,observe:()=>run(['ingest',file],env,()=>{}).admitted.length,negativeControl:()=>run(['ingest',file],env,()=>{}).admitted.length});
 assert.equal(JSON.parse(fs.readFileSync(queueFile,'utf8')).documents.length,1);
});

for(const group of [...new Set(preserved.map(x=>x.group))])test('controlled owner intake '+group,t=>{
  const {measureTestCase}=require('../src/testLifecycle');
  const outcomes=preserved.filter(x=>x.group===group).map(x=>x.fn(t));
  const measure=(id,expected,observe,negativeControl)=>measureTestCase({t,testFile:'test/ownerFileIntake.test.js',hypothesisId:'OWNER-INTAKE-CONTROLLED-'+group,caseId:id,metric:'new candidate count',unit:'count',operator:'eq',expected,observe,negativeControl});
  if(group==='candidate'){
    measure('same-content-admission',2,()=>outcomes[0].first,()=>outcomes[0].second);
  }else{
    const {root,queueFile}=fixture(t);
    const file=write(root,'controlled.txt','isolated candidate bytes');
    const good=ingestOwnerFiles({queueFile,projectId:PROJECT,files:[file],now:()=>AT}).admitted.length;
    measure('unsupported-type-refused',1,()=>good,()=>outcomes[0]);
    measure('held-lock-refused',1,()=>good,()=>outcomes[1]);
  }
});
