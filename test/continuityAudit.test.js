const test=require('node:test'),assert=require('node:assert/strict'),{audit}=require('../src/continuityAudit');
const now=Date.parse('2026-12-21T15:43:00Z');
const first={id:'one',deliverable:'deliver',owner:'existing',nextAction:'retry',status:'blocked',evidence:'receipt',originatedAt:'2026-10-11',observedAt:new Date(now).toISOString(),maxEvidenceAgeHours:24};
const base=[first,{...first,id:'two'}],check=rows=>audit(base,rows,now).findings.map(f=>f.reason);
test('unchanged records',()=>assert.deepEqual(check(base),[]));
test('same count substitution',()=>assert.deepEqual(check([first,{...first,id:'three'}]),['missing-original','new-scope-review']));
test('duplicate masks removal',()=>assert.deepEqual(check([first,first]),['duplicate-current','missing-original']));
test('baseline unavailable',()=>assert.equal(audit(null,base,now).reviewRequired,true));
for(const [reason,patch] of Object.entries({
 'closure-review':{status:'verified'},'unchanged-evidence':{status:'rejected'},
 'missing-nextAction':{nextAction:''},'owner-changed':{owner:'other'},
 'originatedAt-changed':{originatedAt:'2026-12-21'},'review-due':{observedAt:'2026-10-11'},
 'invalid-clock':{observedAt:'2100-01-01'},'removed-from-scope':{relevant:false},
 'priority-changed':{priority:'P2'},'deliverable-changed':{deliverable:'replacement'},
 'unacknowledged':{handoff:{id:'h',recipient:'r',ack:{runId:1,receiptId:'x',recipient:'r',handoffId:'h',itemId:'two'}}}
}))test(reason,()=>assert.ok(check([{...first,...patch},base[1]]).includes(reason)));
