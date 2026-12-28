const test=require('node:test'),assert=require('node:assert/strict'),{audit}=require('../src/continuityAudit'),{measureTestCase}=require('../src/testLifecycle');
const now=Date.parse('2026-12-21T15:43:00Z');
const first={id:'one',deliverable:'deliver',owner:'existing',nextAction:'retry',status:'blocked',evidence:'receipt',originatedAt:'2026-10-11',observedAt:new Date(now).toISOString(),maxEvidenceAgeHours:24};
const base=[first,{...first,id:'two'}],check=rows=>audit(base,rows,now).findings.map(f=>f.reason);
function boundary(t,caseId,observe,negativeControl){
 return measureTestCase({t,testFile:'test/continuityAudit.test.js',hypothesisId:'CONTINUITY-AUDIT-BOUNDARIES',caseId,metric:'target finding count',unit:'count',operator:'eq',expected:1,observe,negativeControl});
}
test('missing, substituted and duplicate IDs are distinguishable from an unchanged ledger',t=>{
 assert.deepEqual(check(base),[]);
 const substitution=[first,{...first,id:'three'}],duplicate=[first,first];
 assert.deepEqual(check(substitution),['missing-original','new-scope-review']);
 assert.deepEqual(check(duplicate),['duplicate-current','missing-original']);
 for(const [id,rows,reason] of [['substitution-missing',substitution,'missing-original'],['substitution-new',substitution,'new-scope-review'],['duplicate-id',duplicate,'duplicate-current'],['duplicate-missing',duplicate,'missing-original']]){
  boundary(t,id,()=>check(rows).filter(x=>x===reason).length,()=>check(base).filter(x=>x===reason).length);
 }
 boundary(t,'missing-baseline',()=>Number(audit(null,base,now).reviewRequired),()=>Number(audit(base,base,now).reviewRequired));
});
test('work continuity findings detect each distinct record boundary against unchanged input',t=>{
 for(const [reason,patch] of Object.entries({
  'closure-review':{status:'verified'},'unchanged-evidence':{status:'rejected'},
  'missing-nextAction':{nextAction:''},'owner-changed':{owner:'other'},
  'originatedAt-changed':{originatedAt:'2026-12-21'},'review-due':{observedAt:'2026-10-11'},
  'invalid-clock':{observedAt:'2100-01-01'},'removed-from-scope':{relevant:false},
  'priority-changed':{priority:'P2'},'deliverable-changed':{deliverable:'replacement'},
  'unacknowledged':{handoff:{id:'h',recipient:'r',ack:{runId:1,receiptId:'x',recipient:'r',handoffId:'h',itemId:'two'}}},
  'older-evidence':{observedAt:'2026-12-21T15:42:59Z'},
  'review-window-changed':{maxEvidenceAgeHours:25},
  'unknown-age':{originatedAt:'invalid'},
 }))boundary(t,reason,()=>check([{...first,...patch},base[1]]).filter(x=>x===reason).length,()=>check(base).filter(x=>x===reason).length);
});
test('valid acknowledgments and nonreopened terminal records prevent false continuity findings',t=>{
 const h={...first,handoff:{id:'h',recipient:'r',ack:{runId:'run',receiptId:'receipt',recipient:'r',handoffId:'h',itemId:'one'}}};
 boundary(t,'ack-identity',()=>Number(check([{...h,handoff:{...h.handoff,ack:{...h.handoff.ack,handoffId:'wrong'}}},base[1]]).includes('unacknowledged')),()=>Number(check([h,base[1]]).includes('unacknowledged')));
 const done={...first,status:'verified'};
 boundary(t,'reopened',()=>audit([done,base[1]],base,now).findings.filter(x=>x.reason==='reopened').length,()=>audit([done,base[1]],[done,base[1]],now).findings.filter(x=>x.reason==='reopened').length);
 boundary(t,'invalid-id',()=>check([first,{...base[1],id:' two'}]).filter(x=>x==='invalid-id').length,()=>check(base).filter(x=>x==='invalid-id').length);
});
