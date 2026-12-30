'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const scripts=require('../package.json').scripts;
const {measureTestCase}=require('../src/testLifecycle');
const scriptsExpected={'learning:devlog':['src/learningExperience.js','ingest-devlog'],'learning:queue-prevention':['src/preventionCandidateCli.js']};
function run(cwd,script,learningRoot){
 return spawnSync(process.execPath,scriptsExpected[script],{cwd,encoding:'utf8',env:{PATH:process.env.PATH,HOME:os.tmpdir(),CRUCIBLE_PROJECT_ID:'the-crucible',CRUCIBLE_LEARNING_ROOT:learningRoot,CRUCIBLE_REPAIR_LEARNING_ROOT:learningRoot,GITHUB_REPOSITORY:'6076446993/The-Crucible'}});
}
const preserved=[];function preserve(name,fn){preserved.push({name,fn});}
preserve('repair workflow commands route to existing native CLI implementations',()=>{
 for(const [script,args] of Object.entries(scriptsExpected)){assert.equal(scripts[script],['node',...args].join(' '));assert(fs.existsSync(path.join(root,args[0])));}
 const workflow=fs.readFileSync(path.join(root,'.github/workflows/auto-repair-learning.yml'),'utf8');
 for(const script of Object.keys(scriptsExpected))assert(workflow.includes('npm run '+script));
});
preserve('both operational repair-learning CLI aliases refuse P0 before creating any local custody',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'repair-learning-held-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const script of Object.keys(scriptsExpected)){const dst=path.join(dir,script.split(':')[1]);const r=run(root,script,dst);assert.notEqual(r.status,0);assert.match(r.stderr,/OPS-0049|Recovery refused/);assert(!fs.existsSync(dst));}
});
test('synthetic independent acceptance still needs explicit owner resumption before either CLI runs',t=>{
 // macOS supplies a symlinked TMPDIR ancestor; canonicalize the fixture root, never weaken production custody checks.
 const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'repair-learning-policy-fixture-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.cpSync(path.join(root,'src'),path.join(dir,'src'),{recursive:true});
 fs.mkdirSync(path.join(dir,'governingDocuments'));fs.copyFileSync(path.join(root,'governingDocuments/prevention-candidate-mappings.json'),path.join(dir,'governingDocuments/prevention-candidate-mappings.json'));
 fs.writeFileSync(path.join(dir,'DEVLOG.md'),'### Session: synthetic fixture\n\nSynthetic isolated repair outcome.\n');
 const p=path.join(dir,'governingDocuments/recovery-operation-policy.json');
 const policy={repository:'6076446993/The-Crucible',branch:'development',mode:'normal',independentRecoveryAccepted:true,normalWorkResumptionAuthorized:false};
 fs.writeFileSync(p,JSON.stringify(policy));
 const denied={};
 for(const script of Object.keys(scriptsExpected)){let d=path.join(dir,script.split(':')[1]);let r=run(dir,script,d);assert.notEqual(r.status,0);assert.match(r.stderr,/OPS-0049|Recovery refused/);assert(!fs.existsSync(d));denied[script]=r.status;}
 // This is a disposable test-only policy, never written to actual source or native state.
 fs.writeFileSync(p,JSON.stringify({...policy,normalWorkResumptionAuthorized:true}));
 const custody=path.join(dir,'isolated-candidate-custody');
 const ingested=run(dir,'learning:devlog',custody);assert.equal(ingested.status,0,ingested.stderr);const receipt=JSON.parse(ingested.stdout);assert.equal(receipt.recorded,true);assert.equal(receipt.promotionAuthorized,false);assert.equal(receipt.candidateIds.length,1);
 const queued=run(dir,'learning:queue-prevention',custody);assert.equal(queued.status,0,queued.stderr);assert.equal(JSON.parse(queued.stdout).promotionAuthorized,false);
 const measure=(id,observed,control)=>measureTestCase({t,testFile:'test/repairLearningCli.test.js',hypothesisId:'REPAIR-LEARNING-LOCAL-POLICY',caseId:id,metric:'process exit status',unit:'count',operator:'eq',expected:0,observe:()=>observed,negativeControl:()=>control});
 measure('ingest-resumption-boundary',ingested.status,denied['learning:devlog']);
 measure('prevention-resumption-boundary',queued.status,denied['learning:queue-prevention']);
 // The candidate queue requires an authentic mapping schema, not merely a
 // parseable array. This is an isolated copy of the mapping document.
 const mappings=path.join(dir,'governingDocuments/prevention-candidate-mappings.json');
 const original=fs.readFileSync(mappings);
 const malformed={...JSON.parse(original),schemaVersion:999};
 fs.writeFileSync(mappings,JSON.stringify(malformed));
 try{
  const control=run(dir,'learning:queue-prevention',custody);
  assert.match(control.stderr,/mapping document is invalid/);
  measure('mapping-schema-boundary',queued.status,control.status);
 }finally{fs.writeFileSync(mappings,original);}

});

preserve('repair workflow checks trusted policy before failed revision and never writes a branch',()=>{
  const s=fs.readFileSync(path.join(root,'.github/workflows/auto-repair-learning.yml'),'utf8');
  assert(s.indexOf('Check out trusted recovery policy')<s.indexOf('Enforce owner recovery-only hold'));
  assert(s.indexOf('Enforce owner recovery-only hold')<s.indexOf('Check out the exact failed revision'));
  assert.match(s,/head_repository\.id == 1344890806/);
  assert.match(s,/github\.workflow_sha/);
  assert.match(s,/policy\.normalWorkResumptionAuthorized !== true/);
  assert.match(s,/held-policy-or-origin/);
  assert.doesNotMatch(s,/contents:\s*write|pull-requests:\s*write|git push|gh pr create|persist-credentials:\s*true/);
  assert.match(s,/candidate\.patch/);
});

test('repair workflow contracts and actual hold refusal',t=>{
 for(const c of preserved)c.fn(t);
 const actual=fs.readFileSync(path.join(root,'.github/workflows/auto-repair-learning.yml'),'utf8');
 const before=(source)=>source.indexOf('Enforce owner recovery-only hold')<source.indexOf('Check out the exact failed revision')&&source.includes('Enforce owner recovery-only hold');
 const readonly=(source)=>!/contents:\s*write|pull-requests:\s*write|git push|gh pr create|persist-credentials:\s*true/.test(source);
 for(const [id,check,mutant] of [['policy-before-revision',before,actual.replaceAll('Enforce owner recovery-only hold','Missing hold')],['read-only-permissions',readonly,actual.replace('contents: read','contents: write')]]){
  assert.notEqual(actual,mutant);
  measureTestCase({t,testFile:'test/repairLearningCli.test.js',hypothesisId:'REPAIR-WORKFLOW-STATIC-CONTROL',caseId:id,metric:'static contract satisfied',unit:'count',operator:'eq',expected:1,observe:()=>Number(check(actual)),negativeControl:()=>Number(check(mutant))});
 }
});
