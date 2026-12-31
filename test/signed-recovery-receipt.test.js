'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {verifyReceipt}=require('../tools/testing/signed-recovery-receipt');
const {measureTestCase}=require('../src/testLifecycle');
const HEAD='1b1d5d5af2eb5133788dca7977801b5bcb222b10';
function synthetic(){
  const pair=crypto.generateKeyPairSync('ed25519');
  const expected={expectedRepository:'6076446993/The-Crucible',expectedHead:HEAD,expectedManifestSha256:'b'.repeat(64)};
  const claims={schemaVersion:1,scope:'independent-historical-cold-restore',repository:expected.expectedRepository,head:expected.expectedHead,manifestSha256:expected.expectedManifestSha256};
  const body=Buffer.from(JSON.stringify(claims));
  return {claims,expected,body,signature:crypto.sign(null,body,pair.privateKey).toString('base64'),externalPinnedPublicKeyPem:pair.publicKey.export({type:'spki',format:'pem'})};
}
const verify=(a,override={})=>verifyReceipt({body:a.body,signature:a.signature,externalPinnedPublicKeyPem:a.externalPinnedPublicKeyPem,...a.expected,...override});
const measured=(t,id,actual,negative,expected=1)=>measureTestCase({t,testFile:'test/signed-recovery-receipt.test.js',hypothesisId:'P0-EXACT-RECOVERY-SIGNATURE-CONTEXT',caseId:id,metric:'observed signature or context predicate',unit:'count',operator:'eq',expected,observe:()=>actual,negativeControl:()=>negative});
const accepted=r=>Number(r.state==='SIGNATURE_VALID_ONLY');
test('native exact SHA-1 context enables cryptographic signature verification only',t=>{
 const a=synthetic(),r=verify(a),different=verify(a,{expectedHead:'c'.repeat(40)});
 assert.equal(r.state,'SIGNATURE_VALID_ONLY');assert.equal(r.signatureCryptographicallyVerified,true);
 assert.equal(r.signerIdentityIndependentlyEstablished,false);assert.equal(r.physicalHistoricalRecoveryProven,false);assert.equal(r.keyPossessionProven,false);assert.equal(r.independentRecoveryAccepted,false);
 assert.equal(different.state,'BLOCKED');assert.ok(different.findings.includes('RECEIPT_CONTEXT_MISMATCH'));assert.equal(different.signatureCryptographicallyVerified,true);
 measured(t,'exact-head-admission',accepted(r),accepted(different));
 measured(t,'signature-not-independence',Number(!r.independentRecoveryAccepted&&!r.physicalHistoricalRecoveryProven&&!r.signerIdentityIndependentlyEstablished&&!r.keyPossessionProven),Number(r.independentRecoveryAccepted));
});
test('tampered valid JSON and wrong external signer cannot authenticate',t=>{
 const a=synthetic(),b=synthetic(),good=verify(a);
 const tampered=verify(a,{body:Buffer.from(JSON.stringify({...a.claims,manifestSha256:'c'.repeat(64)}))});
 const wrong=verify(a,{externalPinnedPublicKeyPem:b.externalPinnedPublicKeyPem});
 for(const r of [tampered,wrong]){assert.equal(r.state,'BLOCKED');assert.equal(r.signatureCryptographicallyVerified,false);assert.ok(r.findings.includes('SIGNATURE_MISMATCH'));assert.equal(r.independentRecoveryAccepted,false);}
 measured(t,'signed-byte-integrity',Number(good.signatureCryptographicallyVerified),Number(tampered.signatureCryptographicallyVerified));
 measured(t,'external-independent-public-key',Number(good.signatureCryptographicallyVerified),Number(wrong.signatureCryptographicallyVerified));
 assert.throws(()=>verify(a,{externalPinnedPublicKeyPem:undefined}),/INDEPENDENT_SIGNER_KEY_NOT_PINNED/);
});
test('manifest SHA-256 and native GitHub SHA-1 are distinct mandatory contexts',t=>{
 const a=synthetic(),good=verify(a);
 const rejects=opts=>{try{verify(a,opts);return 0;}catch(e){assert.match(e.message,/RECEIPT_EXPECTED_CONTEXT_INVALID/);return 1;}};
 for(const [id,opts] of [
 ['64-character-head',{expectedHead:'c'.repeat(64)}],
 ['40-character-manifest',{expectedManifestSha256:'d'.repeat(40)}],
 ['nonhex-native-head',{expectedHead:'z'.repeat(40)}],
 ['nonhex-manifest',{expectedManifestSha256:'z'.repeat(64)}]
 ]){assert.equal(rejects(opts),1);measured(t,id,rejects(opts),rejects({}));}
 assert.equal(good.state,'SIGNATURE_VALID_ONLY');
});
