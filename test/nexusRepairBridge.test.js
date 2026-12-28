'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const {classifyNexusDiagnosis,verifyNexusRepair}=require('../src/nexusRepairBridge');
test('one Nexus repair-boundary experiment measures classification and necessary supplied-result checks',t=>{
 const {measureTestCase}=require('../src/testLifecycle');
 const coded={diagnosis:{evidenceDigest:'b'.repeat(64),summary:{errorCount:1},findings:[{message:'[CRU-0008] workflow invalid'}]}};
 const prose={diagnosis:{evidenceDigest:'a'.repeat(64),summary:{errorCount:1},findings:[{message:'something failed'}]}};
 measureTestCase({t,testFile:'test/nexusRepairBridge.test.js',hypothesisId:'NEXUS-REGISTERED-BOUNDARY',caseId:'registered-classification',metric:'classified result',unit:'count',operator:'eq',expected:1,observe:()=>{const r=classifyNexusDiagnosis(coded);assert.deepEqual(r.codes,['CRU-0008']);assert.ok(r.classifiedFailures[0].remedy);assert.ok(r.classifiedFailures[0].testRequest);return Number(r.classified)},negativeControl:()=>{const r=classifyNexusDiagnosis(prose);assert.equal(r.repairEligible,false);return Number(r.classified)}});
 const base={evidenceDigest:'c'.repeat(64),summary:{errorCount:1}},after={evidenceDigest:'d'.repeat(64),summary:{errorCount:0}};
 const supplied={beforeDiagnosis:base,afterDiagnosis:after,classification:{codes:['CRU-0008']},test:{passed:true},repair:{commit:'abc1234'}};
 for(const [caseId,fault] of [['failed-test',{...supplied,test:{passed:false}}],['dirty-rediagnosis',{...supplied,afterDiagnosis:base}],['missing-commit',{...supplied,repair:{}}]])measureTestCase({t,testFile:'test/nexusRepairBridge.test.js',hypothesisId:'NEXUS-REGISTERED-BOUNDARY',caseId,metric:'supplied-result check',unit:'count',operator:'eq',expected:1,observe:()=>Number(verifyNexusRepair(supplied).passed),negativeControl:()=>Number(verifyNexusRepair(fault).passed)});
 // This only verifies the function's current handling of supplied data, not the
 // authenticity of the supplied proof or any actual Nexus deployment.
});

test('Nexus bridge CLI preserves registered classifications and refuses invalid input',t=>{
 const {spawnSync}=require('node:child_process'),path=require('node:path'),{measureTestCase}=require('../src/testLifecycle');
 const call=(action,input)=>spawnSync(process.execPath,[path.resolve(__dirname,'../src/nexusRepairBridgeCli.js'),action],{input,encoding:'utf8',env:{...process.env},timeout:10000});
 const valid=JSON.stringify({diagnosis:{evidenceDigest:'b'.repeat(64),summary:{errorCount:1},findings:[{message:'[CRU-0008] workflow invalid'}]}});
 measureTestCase({t,testFile:'test/nexusRepairBridge.test.js',hypothesisId:'NEXUS-REPAIR-CLI',caseId:'registered-vs-malformed',metric:'exit code',unit:'count',operator:'eq',expected:0,observe:()=>{const r=call('classify',valid);assert.deepEqual(JSON.parse(r.stdout).result.codes,['CRU-0008']);return r.status},negativeControl:()=>call('classify','{').status});
 assert.equal(call('unknown',valid).status,1);
});
