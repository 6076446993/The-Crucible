'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {decodeKey,inspect,fingerprint}=require('../src/sourceBundleKeyManager');
function fixture(previous=null){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'crucible-synthetic-keys-'));const curr=crypto.randomBytes(32),f=path.join(dir,'registry.json');fs.writeFileSync(f,JSON.stringify({schemaVersion:1,families:{'raw-intake':{current:{id:'synthetic-current',sha256:fingerprint(curr)},previous}}}));return{dir,curr,f};}
test('canonical Base64 rejects ignored unexpected characters, accepts legitimate outer newline',()=>{const k=crypto.randomBytes(32),e=k.toString('base64');assert.throws(()=>decodeKey(e+'!!!','synthetic'),/canonical base64/);assert.throws(()=>decodeKey(e.slice(0,-1)+'!','synthetic'),/canonical base64/);assert.deepEqual(decodeKey(e+'\n','synthetic'),k);});
test('previous key supplied with no registry identity is rejected',()=>{const x=fixture();try{assert.throws(()=>inspect('raw',{CRUCIBLE_SOURCE_BUNDLE_KEY:x.curr.toString('base64'),CRUCIBLE_SOURCE_BUNDLE_KEY_PREVIOUS:crypto.randomBytes(32).toString('base64')},x.f),/no registered previous key identity/);}finally{fs.rmSync(x.dir,{recursive:true,force:true});}});
test('malformed previous-generation metadata is rejected even without previous secret',()=>{const x=fixture({id:'synthetic-previous',sha256:'invalid'});try{assert.throws(()=>inspect('raw',{CRUCIBLE_SOURCE_BUNDLE_KEY:x.curr.toString('base64')},x.f),/previous-generation metadata/);}finally{fs.rmSync(x.dir,{recursive:true,force:true});}});
test('previous key validates only against its independent registered fingerprint',()=>{const old=crypto.randomBytes(32),x=fixture({id:'synthetic-previous',sha256:fingerprint(old)});try{const a=inspect('raw',{CRUCIBLE_SOURCE_BUNDLE_KEY:x.curr.toString('base64'),CRUCIBLE_SOURCE_BUNDLE_KEY_PREVIOUS:old.toString('base64')},x.f);assert.equal(a.previousConfigured,true);assert.throws(()=>inspect('raw',{CRUCIBLE_SOURCE_BUNDLE_KEY:x.curr.toString('base64'),CRUCIBLE_SOURCE_BUNDLE_KEY_PREVIOUS:crypto.randomBytes(32).toString('base64')},x.f),/fingerprint does not match/);}finally{fs.rmSync(x.dir,{recursive:true,force:true});}});

test('placeholder and whitespace current identities are rejected independently of fingerprint',()=>{
  const x=fixture();try{
    const original=JSON.parse(fs.readFileSync(x.f,'utf8'));
    for(const id of ['REQUIRED_OWNER_KEY_ID','required_owner_key_id','   ',' current ']){
      original.families['raw-intake'].current.id=id;fs.writeFileSync(x.f,JSON.stringify(original));
      assert.throws(()=>inspect('raw',{CRUCIBLE_SOURCE_BUNDLE_KEY:x.curr.toString('base64')},x.f),/incomplete/);
    }
  }finally{fs.rmSync(x.dir,{recursive:true,force:true});}
});
test('placeholder previous identity rejected even when slot absent',()=>{
  const x=fixture({id:'REQUIRED_OWNER_KEY_ID',sha256:fingerprint(crypto.randomBytes(32))});
  try{assert.throws(()=>inspect('raw',{CRUCIBLE_SOURCE_BUNDLE_KEY:x.curr.toString('base64')},x.f),/previous-generation metadata/);}
  finally{fs.rmSync(x.dir,{recursive:true,force:true});}
});
test('missing registered previous distinguishes current validation from strict previous-generation gate',()=>{
  const prior=crypto.randomBytes(32), x=fixture({id:'synthetic-previous',sha256:fingerprint(prior)});
  const {inspectPreviousGeneration}=require('../src/sourceBundleKeyManager');
  try{
    const env={CRUCIBLE_SOURCE_BUNDLE_KEY:x.curr.toString('base64')};
    const current=inspect('raw',env,x.f);
    assert.equal(current.previousGenerationStatus,'MISSING');assert.equal(current.historicalCustodyVerified,false);
    assert.throws(()=>inspectPreviousGeneration('raw',env,x.f),/MISSING/);
    const matched=inspectPreviousGeneration('raw',{...env,CRUCIBLE_SOURCE_BUNDLE_KEY_PREVIOUS:prior.toString('base64')},x.f);
    assert.equal(matched.previousGenerationStatus,'MATCHED');assert.equal(matched.historicalCustodyVerified,false);
  }finally{fs.rmSync(x.dir,{recursive:true,force:true});}
});
test('unregistered history never passes strict previous-generation gate',()=>{
  const x=fixture();const {inspectPreviousGeneration}=require('../src/sourceBundleKeyManager');
  try{const env={CRUCIBLE_SOURCE_BUNDLE_KEY:x.curr.toString('base64')};
    assert.equal(inspect('raw',env,x.f).previousGenerationStatus,'UNREGISTERED');
    assert.throws(()=>inspectPreviousGeneration('raw',env,x.f),/UNREGISTERED/);
  }finally{fs.rmSync(x.dir,{recursive:true,force:true});}
});
test('aliased key generation is not legitimate previous evidence',()=>{
  const x=fixture();try{const r=JSON.parse(fs.readFileSync(x.f,'utf8'));const f=r.families['raw-intake'];
    f.previous={id:'different-id',sha256:f.current.sha256};fs.writeFileSync(x.f,JSON.stringify(r));
    assert.throws(()=>inspect('raw',{CRUCIBLE_SOURCE_BUNDLE_KEY:x.curr.toString('base64')},x.f),/aliases/);
  }finally{fs.rmSync(x.dir,{recursive:true,force:true});}
});
test('existing dashboard distinguishes current, missing and unverified history without secrets',()=>{
  const x=fixture({id:'prior',sha256:fingerprint(crypto.randomBytes(32))});
  const {familyStatus}=require('../src/sourceBundleKeyDashboard');
  try{
    const env={CRUCIBLE_SOURCE_BUNDLE_KEY:x.curr.toString('base64')};
    const a=familyStatus('raw',env,x.f);
    assert.equal(a.ok,true);assert.equal(a.previousGenerationStatus,'MISSING');assert.equal(a.historicalCustodyVerified,false);
    assert.ok(!JSON.stringify(a).includes(env.CRUCIBLE_SOURCE_BUNDLE_KEY));
    const b=familyStatus('raw',{},x.f);assert.equal(b.ok,false);assert.equal(b.previousGenerationStatus,'UNKNOWN');
  }finally{fs.rmSync(x.dir,{recursive:true,force:true});}
});
test('real CLI strict previous check returns failure when missing and success only for matching generation',()=>{
  const {spawnSync}=require('node:child_process');
  const prior=crypto.randomBytes(32),x=fixture({id:'prior',sha256:fingerprint(prior)});
  try{
    const script=path.resolve(__dirname,'../src/sourceBundleKeyManager.js');
    const env={CRUCIBLE_SOURCE_BUNDLE_KEY:x.curr.toString('base64')};
    const current=spawnSync(process.execPath,[script,'preflight','raw',x.f],{env,encoding:'utf8'});
    assert.equal(current.status,0);assert.equal(JSON.parse(current.stdout).previousGenerationStatus,'MISSING');
    const absent=spawnSync(process.execPath,[script,'preflight-previous','raw',x.f],{env,encoding:'utf8'});
    assert.equal(absent.status,1);assert.match(absent.stderr,/MISSING/);assert.ok(!absent.stderr.includes(env.CRUCIBLE_SOURCE_BUNDLE_KEY));
    const matched=spawnSync(process.execPath,[script,'preflight-previous','raw',x.f],{env:{...env,CRUCIBLE_SOURCE_BUNDLE_KEY_PREVIOUS:prior.toString('base64')},encoding:'utf8'});
    assert.equal(matched.status,0);assert.equal(JSON.parse(matched.stdout).historicalCustodyVerified,false);
  }finally{fs.rmSync(x.dir,{recursive:true,force:true});}
});
test('existing dashboard script never displays full readiness and clears stale state on refresh failure',async()=>{
  const vm=require('node:vm');
  const html=fs.readFileSync(path.resolve(__dirname,'../templates/source-bundle-key-dashboard.html'),'utf8');
  const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const nodes=Object.fromEntries(['raw','vetted','overall','attention','refresh','copy','command'].map(k=>[k,{addEventListener(){},textContent:'',innerHTML:''}]));
  let available=true;
  const context=vm.createContext({document:{getElementById:id=>nodes[id]},fetch:async()=>({ok:available,json:async()=>({raw:{ok:true,previousGenerationStatus:'MISSING'},vetted:{ok:true,previousGenerationStatus:'MATCHED'}})})});
  vm.runInContext(script,context);await vm.runInContext('refresh()',context);
  assert.match(nodes.overall.textContent,/history unverified/);
  assert.match(nodes.raw.innerHTML,/MISSING/);assert.match(nodes.vetted.innerHTML,/Full historical custody/);
  available=false;await vm.runInContext('refresh()',context);
  assert.match(nodes.overall.textContent,/unverified/);assert.equal(nodes.raw.textContent,'Unknown');assert.equal(nodes.vetted.textContent,'Unknown');
});
