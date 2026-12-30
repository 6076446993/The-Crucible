const preserved=[];function preserve(group,name,fn){preserved.push({group,name,fn});}
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractStepNames, generatedBlock, generatedWorkloadBlock, auditDocSync, syncReadme, MARKER_START, MARKER_END, WORKLOAD_MARKER_START } = require('../src/docSync');
const { measureTestCase } = require('../src/testLifecycle');

preserve('extract','extractStepNames skips mechanical checkout steps and keeps everything else in order', () => {
  const workflow = [
    'jobs:',
    '  verify:',
    '    steps:',
    '      - name: Check out the caller repository',
    '        uses: actions/checkout@abc',
    '      - name: Check out the pinned Crucible engine',
    '        uses: actions/checkout@abc',
    '      - uses: actions/setup-node@abc',
    "      - name: Validate .thecrucible.json",
    '        run: node cli.js validate',
  ].join('\n');
  assert.deepEqual(extractStepNames(workflow), ['Validate .thecrucible.json']);
});

test('README workflow and workload declarations agree with both actual sources, and each independent drift is detected', t => {
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const result=auditDocSync('.');
  assert.deepEqual(result,{inSync:true,findings:[]});
  const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'crucible-docsync-measured-'));
  t.after(()=>fs.rmSync(fixture,{recursive:true,force:true}));
  fs.mkdirSync(path.join(fixture,'.github','workflows'),{recursive:true});
  fs.copyFileSync(path.join('.github','workflows','the-crucible.yml'),path.join(fixture,'.github','workflows','the-crucible.yml'));
  const readme=fs.readFileSync('README.md','utf8');
  for(const [caseId,marker,label] of [['workflow-block',MARKER_START,'step'],['workload-block',WORKLOAD_MARKER_START,'workload field']]){
    const observed=()=>result.findings.filter(f=>f.type.includes(label)).length;
    const negativeControl=()=>{
      fs.writeFileSync(path.join(fixture,'README.md'),readme.replace(marker,marker+'\nDeliberate isolated drift control.'));
      const changed=auditDocSync(fixture);
      assert.equal(changed.findings.length,1,'one isolated changed section must produce exactly one finding');
      return changed.findings.filter(f=>f.type.includes(label)).length;
    };
    measureTestCase({t,testFile:'test/docSync.test.js',hypothesisId:'DOCSYNC-BOTH-BOUNDARIES',caseId,metric:'source mismatch findings',unit:'count',operator:'eq',expected:0,observe:observed,negativeControl});
  }
});

preserve('sync','reports out of sync when the marker block is stale, and syncReadme fixes it', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-docsync-'));
  fs.mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(root, '.github', 'workflows', 'the-crucible.yml'), [
    'jobs:',
    '  verify:',
    '    steps:',
    '      - name: Check out the caller repository',
    '      - name: One',
    '      - name: Two',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(root, 'README.md'), [
    '# Project',
    '',
    MARKER_START,
    '1. Stale step.',
    MARKER_END,
    '',
    generatedWorkloadBlock(),
    '',
  ].join('\n'));
  const before = auditDocSync(root);
  assert.equal(before.inSync, false);
  assert.equal(before.findings.length, 1);
  assert.match(before.findings[0].type, /out of date/);
  const result = syncReadme(root);
  assert.equal(result.changed, true);
  const after = auditDocSync(root);
  assert.deepEqual(after, { inSync: true, findings: [] });
  assert.equal(generatedBlock(root), [MARKER_START, '1. One.', '2. Two.', MARKER_END].join('\n'));
});

preserve('sync','CRLF line endings (as Windows checkouts produce) are not treated as drift', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-docsync-'));
  fs.mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(root, '.github', 'workflows', 'the-crucible.yml'), [
    'jobs:',
    '  verify:',
    '    steps:',
    '      - name: One',
    '      - name: Two',
    '',
  ].join('\r\n'));
  const crlfBlock = [MARKER_START, '1. One.', '2. Two.', MARKER_END].join('\r\n');
  const crlfWorkloadBlock = generatedWorkloadBlock().split('\n').join('\r\n');
  fs.writeFileSync(path.join(root, 'README.md'), ['# Project', '', crlfBlock, '', crlfWorkloadBlock, ''].join('\r\n'));
  assert.deepEqual(auditDocSync(root), { inSync: true, findings: [] });
  assert.deepEqual(syncReadme(root), { changed: false });
});

// The real README workload check is now measured alongside the workflow block above.


preserve('sync','reports stale workload field docs and syncReadme fixes them without touching the workflow-steps block', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-docsync-'));
  fs.mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(root, '.github', 'workflows', 'the-crucible.yml'), [
    'jobs:',
    '  verify:',
    '    steps:',
    '      - name: One',
    '',
  ].join('\n'));
  const workflowBlock = [MARKER_START, '1. One.', MARKER_END].join('\n');
  fs.writeFileSync(path.join(root, 'README.md'), [
    '# Project',
    '',
    workflowBlock,
    '',
    '<!-- CRUCIBLE_WORKLOAD_FIELDS:START (generated by `npm run docs:sync` - do not edit by hand) -->',
    '- `workers`: stale description, from 1 through 99. Default: 1.',
    '<!-- CRUCIBLE_WORKLOAD_FIELDS:END -->',
    '',
  ].join('\n'));
  const before = auditDocSync(root);
  assert.equal(before.inSync, false);
  assert.equal(before.findings.length, 1);
  assert.match(before.findings[0].type, /workload field list is out of date/);
  const result = syncReadme(root);
  assert.equal(result.changed, true);
  assert.deepEqual(auditDocSync(root), { inSync: true, findings: [] });
  // The untouched workflow-steps block must survive the workload-only fix.
  assert.match(fs.readFileSync(path.join(root, 'README.md'), 'utf8'), /1\. One\./);
});

preserve('markers','syncReadme refuses to guess where the workload field list belongs when its markers are missing', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-docsync-'));
  fs.mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(root, '.github', 'workflows', 'the-crucible.yml'), [
    'jobs:',
    '  verify:',
    '    steps:',
    '      - name: One',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(root, 'README.md'), [MARKER_START, '1. One.', MARKER_END].join('\n'));
  assert.throws(() => syncReadme(root), /missing the generated workload field markers/);
  assert.deepEqual(auditDocSync(root).inSync, false);
});

preserve('markers','syncReadme refuses to guess where the list belongs when markers are missing', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-docsync-'));
  fs.mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(root, '.github', 'workflows', 'the-crucible.yml'), '');
  fs.writeFileSync(path.join(root, 'README.md'), '# Project\n');
  assert.throws(() => syncReadme(root), /missing the generated workflow-steps markers/);
  assert.deepEqual(auditDocSync(root).inSync, false);
});

for(const group of [...new Set(preserved.map(x=>x.group))])test('controlled documentation '+group,t=>{
 for(const x of preserved.filter(x=>x.group===group))x.fn(t);
 const measure=(id,expected,observe,negativeControl)=>measureTestCase({t,testFile:'test/docSync.test.js',hypothesisId:'DOCSYNC-CONTROLLED-'+group,caseId:id,metric:'observed count',unit:'count',operator:'eq',expected,observe,negativeControl});
 if(group==='extract'){
  const actual='jobs:\n  verify:\n    steps:\n      - name: Validate .thecrucible.json\n        run: node cli.js validate';
  measure('real-step-extraction',1,()=>extractStepNames(actual).length,()=>extractStepNames(actual.replace('Validate .thecrucible.json','Check out the caller repository')).length);
 }else{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'doc-control-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,'.github','workflows'),{recursive:true});
  fs.writeFileSync(path.join(root,'.github','workflows','the-crucible.yml'),'jobs:\n  verify:\n    steps:\n      - name: One\n');
  const file=path.join(root,'README.md'); const valid=[MARKER_START,'1. One.',MARKER_END,'',generatedWorkloadBlock()].join('\n');
  fs.writeFileSync(file,valid);
  if(group==='sync')measure('no-drift-vs-real-step-drift',0,()=>auditDocSync(root).findings.length,()=>{fs.writeFileSync(file,valid.replace('1. One.','1. Stale.'));return auditDocSync(root).findings.length;});
  else{
    const accepts=()=>{try{syncReadme(root);return 1;}catch{return 0;}};
    measure('marker-boundary',1,accepts,()=>{fs.writeFileSync(file,'# Missing markers');return accepts();});
    assert.equal(fs.readFileSync(file,'utf8'),'# Missing markers');
  }
 }
});
