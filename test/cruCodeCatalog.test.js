'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const {buildCruCodeCatalog,validateCruCodeCatalog}=require('../src/cruCodeCatalog');
test('one catalog experiment proves complete unique vocabulary and detects stale or authorization-altered data',t=>{
 const {measureTestCase}=require('../src/testLifecycle');
 const published=JSON.parse(fs.readFileSync(path.join(__dirname,'..','governingDocuments','cru-code-catalog.json'),'utf8'));
 const generated=buildCruCodeCatalog({sourceCommit:null});
 assert.equal(published.schemaVersion,1);assert.equal(published.authority,'The-Crucible');assert.deepEqual(published,generated);
 assert.equal(new Set(published.codes.map(x=>x.code)).size,published.codes.length);
 assert.ok(published.codes.some(x=>x.status==='active-classification'));assert.ok(published.codes.some(x=>x.status==='operational-or-historical'));
 assert.match(published.semantics,/not repair authorization/i);
 for(const entry of published.codes){assert.match(entry.code,/^CRU-\d{4}$/);assert.ok(entry.meaning);assert.ok(entry.remedy);assert.ok(entry.remedy.kind);assert.ok(['active-classification','operational-or-historical','diagnosis-coverage-marker'].includes(entry.status));}
 const accepts=x=>{try{return Number(validateCruCodeCatalog(x))}catch{return 0}};
 for(const [caseId,fault] of [['missing-code',{...published,codes:published.codes.slice(1)}],['duplicate-code',{...published,codes:[...published.codes,published.codes[0]]}],['authorization-claim',{...published,semantics:'repair authorized'}],['wrong-authority',{...published,authority:'fixture other'}]])measureTestCase({t,testFile:'test/cruCodeCatalog.test.js',hypothesisId:'CRU-CATALOG-COMPLETE-IMMUTABLE',caseId,metric:'accepted exact catalog',unit:'count',operator:'eq',expected:1,observe:()=>accepts(published),negativeControl:()=>accepts(fault)});
});

test('catalog CLI validates published bytes and refuses unsupported commands',t=>{
 const {spawnSync}=require('node:child_process');const {measureTestCase}=require('../src/testLifecycle');
 const cli=path.resolve(__dirname,'../src/cruCodeCatalogCli.js');
 const invoke=action=>spawnSync(process.execPath,[cli,action],{encoding:'utf8',env:{...process.env},timeout:10000});
 measureTestCase({t,testFile:'test/cruCodeCatalog.test.js',hypothesisId:'CRU-CATALOG-CLI',caseId:'check-vs-invalid',metric:'exit code',unit:'count',operator:'eq',expected:0,observe:()=>invoke('check').status,negativeControl:()=>invoke('unknown-fixture-action').status});
});
