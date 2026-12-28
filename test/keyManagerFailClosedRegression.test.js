'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {decodeKey,inspect,fingerprint,inspectPreviousGeneration}=require('../src/sourceBundleKeyManager');
const {measureTestCase}=require('../src/testLifecycle');
function fixture(previous=null){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'crucible-synthetic-keys-'));const curr=crypto.randomBytes(32),f=path.join(dir,'registry.json');fs.writeFileSync(f,JSON.stringify({schemaVersion:1,families:{'raw-intake':{current:{id:'synthetic-current',sha256:fingerprint(curr)},previous}}}));return{dir,curr,f};}
function withFixture(t,previous=null){const x=fixture(previous);t.after(()=>fs.rmSync(x.dir,{recursive:true,force:true}));return x}
const envFor=x=>({CRUCIBLE_SOURCE_BUNDLE_KEY:x.curr.toString('base64')});
const read=x=>JSON.parse(fs.readFileSync(x.f,'utf8'));
const write=(x,r)=>fs.writeFileSync(x.f,JSON.stringify(r));
function accept(fn,expectedError){try{fn();return 1}catch(e){assert.match(e.message,expectedError);return 0}}
function measured(t,caseId,observe,negativeControl,metric='acceptance count',expected=1){
 return measureTestCase({t,testFile:'test/keyManagerFailClosedRegression.test.js',hypothesisId:'KEY-CUSTODY-FAIL-CLOSED',caseId,metric,unit:'count',operator:'eq',expected,observe,negativeControl});
}
test('canonical Base64 distinguishes valid exact key bytes from corrupted encodings',t=>{
 const k=crypto.randomBytes(32),e=k.toString('base64'),alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',last=alphabet.indexOf(e.at(-2)),noncanonical=e.slice(0,-2)+alphabet[last+1]+'=';
 assert.deepEqual(Buffer.from(noncanonical,'base64'),k);
 for(const [id,bad] of [['unexpected-suffix',e+'!!!'],['invalid-final-character',e.slice(0,-1)+'!'],['noncanonical-padding-bits',noncanonical]]){
  const good=()=>Number(decodeKey(e+'\n','synthetic').equals(k));
  measured(t,id,good,()=>accept(()=>decodeKey(bad,'synthetic'),/canonical base64/));
 }
});
test('previous-generation metadata and supplied material require independently matching identity',t=>{
 const unregistered=withFixture(t),env=envFor(unregistered);
 measured(t,'unregistered-previous',()=>accept(()=>inspect('raw',env,unregistered.f),/unexpected/),()=>accept(()=>inspect('raw',{...env,CRUCIBLE_SOURCE_BUNDLE_KEY_PREVIOUS:crypto.randomBytes(32).toString('base64')},unregistered.f),/no registered previous key identity/));
 const prior=crypto.randomBytes(32),x=withFixture(t,{id:'synthetic-previous',sha256:fingerprint(prior)}),valid=read(x);
 const current=envFor(x),correct={...current,CRUCIBLE_SOURCE_BUNDLE_KEY_PREVIOUS:prior.toString('base64')};
 const good=()=>{write(x,valid);const result=inspect('raw',correct,x.f);assert.equal(result.previousConfigured,true);return 1};
 measured(t,'wrong-previous-fingerprint',good,()=>accept(()=>inspect('raw',{...current,CRUCIBLE_SOURCE_BUNDLE_KEY_PREVIOUS:crypto.randomBytes(32).toString('base64')},x.f),/fingerprint does not match/));
 for(const [caseId,patch,pattern] of [['malformed-previous-metadata',{sha256:'invalid'},/previous-generation metadata/],['placeholder-previous-identity',{id:'REQUIRED_OWNER_KEY_ID'},/previous-generation metadata/],['aliased-previous-fingerprint',{id:'different-id',sha256:valid.families['raw-intake'].current.sha256},/aliases/],['aliased-previous-id',{id:valid.families['raw-intake'].current.id},/aliases/]]){
  measured(t,caseId,good,()=>{const bad=structuredClone(valid);Object.assign(bad.families['raw-intake'].previous,patch);write(x,bad);return accept(()=>inspect('raw',current,x.f),pattern)});
 }
});
test('current-generation identities reject placeholders and surrounding whitespace',t=>{
 const x=withFixture(t),original=read(x),env=envFor(x);
 for(const [i,id] of ['REQUIRED_OWNER_KEY_ID','required_owner_key_id','   ',' current '].entries()){
  measured(t,'current-id-'+i,()=>{write(x,original);return accept(()=>inspect('raw',env,x.f),/unexpected/)},()=>{const bad=structuredClone(original);bad.families['raw-intake'].current.id=id;write(x,bad);return accept(()=>inspect('raw',env,x.f),/incomplete/)});
 }
 measured(t,'current-fingerprint',()=>{write(x,original);return accept(()=>inspect('raw',env,x.f),/unexpected/)},()=>accept(()=>inspect('raw',{CRUCIBLE_SOURCE_BUNDLE_KEY:crypto.randomBytes(32).toString('base64')},x.f),/fingerprint does not match/));
 measured(t,'current-metadata-format',()=>{write(x,original);return accept(()=>inspect('raw',env,x.f),/unexpected/)},()=>{const bad=structuredClone(original);bad.families['raw-intake'].current.sha256='invalid';write(x,bad);return accept(()=>inspect('raw',env,x.f),/incomplete/)});
});
test('strict previous-generation verification rejects missing/unregistered history and does not claim restoration',t=>{
 const prior=crypto.randomBytes(32),x=withFixture(t,{id:'synthetic-previous',sha256:fingerprint(prior)}),env=envFor(x);
 const current=inspect('raw',env,x.f);assert.equal(current.previousGenerationStatus,'MISSING');assert.equal(current.historicalCustodyVerified,false);
 const good=()=>{const r=inspectPreviousGeneration('raw',{...env,CRUCIBLE_SOURCE_BUNDLE_KEY_PREVIOUS:prior.toString('base64')},x.f);assert.equal(r.previousGenerationStatus,'MATCHED');assert.equal(r.historicalCustodyVerified,false);return Number(r.previousGenerationStatus==='MATCHED')};
 measured(t,'missing-previous',good,()=>accept(()=>inspectPreviousGeneration('raw',env,x.f),/MISSING/));
 const y=withFixture(t),missing=envFor(y);
 assert.equal(inspect('raw',missing,y.f).previousGenerationStatus,'UNREGISTERED');
 measured(t,'unregistered-history',good,()=>accept(()=>inspectPreviousGeneration('raw',missing,y.f),/UNREGISTERED/));
});
test('dashboard family status reports actual key availability while withholding historical acceptance and material',t=>{
 const x=withFixture(t,{id:'prior',sha256:fingerprint(crypto.randomBytes(32))}),{familyStatus}=require('../src/sourceBundleKeyDashboard'),env=envFor(x);
 measured(t,'dashboard-key-availability',()=>{const a=familyStatus('raw',env,x.f);assert.equal(a.previousGenerationStatus,'MISSING');assert.equal(a.historicalCustodyVerified,false);assert.ok(!JSON.stringify(a).includes(env.CRUCIBLE_SOURCE_BUNDLE_KEY));return Number(a.ok)},()=>{const b=familyStatus('raw',{},x.f);assert.equal(b.previousGenerationStatus,'UNKNOWN');return Number(b.ok)});
});
test('real CLI exit status differentiates current key and strict previous-generation verification',t=>{
 const {spawnSync}=require('node:child_process'),prior=crypto.randomBytes(32),x=withFixture(t,{id:'prior',sha256:fingerprint(prior)}),script=path.resolve(__dirname,'../src/sourceBundleKeyManager.js'),env=envFor(x);
 const call=(action,e)=>spawnSync(process.execPath,[script,action,'raw',x.f],{env:e,encoding:'utf8',timeout:10000});
 const absent=()=>{const r=call('preflight-previous',env);assert.equal(r.status,1);assert.match(r.stderr,/MISSING/);assert.ok(!r.stderr.includes(env.CRUCIBLE_SOURCE_BUNDLE_KEY));return r.status};
 measured(t,'current-versus-strict-missing',()=>{const r=call('preflight',env);assert.equal(JSON.parse(r.stdout).previousGenerationStatus,'MISSING');return r.status},absent,'CLI exit status',0);
 measured(t,'matched-versus-missing',()=>{const r=call('preflight-previous',{...env,CRUCIBLE_SOURCE_BUNDLE_KEY_PREVIOUS:prior.toString('base64')});assert.equal(JSON.parse(r.stdout).historicalCustodyVerified,false);return r.status},absent,'CLI exit status',0);
});
test('dashboard refresh refuses stale readiness when the monitored request fails',async t=>{
 const vm=require('node:vm'),html=fs.readFileSync(path.resolve(__dirname,'../templates/source-bundle-key-dashboard.html'),'utf8'),script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 const nodes=Object.fromEntries(['raw','vetted','overall','attention','refresh','copy','command'].map(k=>[k,{addEventListener(){},textContent:'',innerHTML:''}]));
 let available=true;const context=vm.createContext({document:{getElementById:id=>nodes[id]},fetch:async()=>({ok:available,json:async()=>({raw:{ok:true,previousGenerationStatus:'MISSING'},vetted:{ok:true,previousGenerationStatus:'MATCHED'}})})});
 vm.runInContext(script,context);await vm.runInContext('refresh()',context);
 assert.match(nodes.overall.textContent,/history unverified/);assert.match(nodes.raw.innerHTML,/MISSING/);assert.match(nodes.vetted.innerHTML,/Full historical custody/);
 const before=Number(nodes.raw.textContent==='Unknown')+Number(nodes.vetted.textContent==='Unknown');
 available=false;await vm.runInContext('refresh()',context);
 assert.match(nodes.overall.textContent,/unverified/);
 measured(t,'stale-state-cleared',()=>Number(nodes.raw.textContent==='Unknown')+Number(nodes.vetted.textContent==='Unknown'),()=>before,'unknown family count',2);
});
