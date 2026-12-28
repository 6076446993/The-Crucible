'use strict';
// Compare read-only snapshots. This function never grants authority or closes an item.
function audit(previous,current,now=Date.now()){
 const findings=[];
 const flag=(id,reason)=>findings.push({id,reason});
 const index=(rows,label)=>{
   const out=new Map();
   if(!Array.isArray(rows)||!rows.length){flag(label,'missing-ledger');return out}
   for(const row of rows){
     const id=row?.id;
     if(typeof id!=='string'||!id.trim()||id!==id.trim()){flag(label,'invalid-id');continue}
     if(out.has(id))flag(id,'duplicate-'+label);
     else out.set(id,row);
   }
   return out;
 };
 const old=index(previous,'baseline'),live=index(current,'current');
 const closed=x=>['verified','rejected'].includes(x.status);
 for(const id of old.keys())if(!live.has(id))flag(id,'missing-original');
 for(const [id,row] of live){
   const before=old.get(id);
   if(!before)flag(id,'new-scope-review');
   if(before){
     for(const k of ['originatedAt','deliverable','priority','owner'])
       if(before[k]!==row[k])flag(id,k+'-changed');
     if(before.relevant!==false&&row.relevant===false)flag(id,'removed-from-scope');
     if(before.status!==row.status&&closed(row))flag(id,'closure-review');
     if(closed(before)&&!closed(row))flag(id,'reopened');
     if(before.status!==row.status&&before.evidence===row.evidence)flag(id,'unchanged-evidence');
     if(Date.parse(row.observedAt)<Date.parse(before.observedAt))flag(id,'older-evidence');
     if(row.maxEvidenceAgeHours!==before.maxEvidenceAgeHours)flag(id,'review-window-changed');
   }
   for(const k of ['owner','deliverable','status','evidence',...(!closed(row)?['nextAction']:[])])
     if(typeof row[k]!=='string'||!row[k].trim())flag(id,'missing-'+k);
   if(!Number.isFinite(Date.parse(row.originatedAt)))flag(id,'unknown-age');
   const age=now-Date.parse(row.observedAt),limit=row.maxEvidenceAgeHours;
   if(!Number.isFinite(age)||age<0||!Number.isFinite(limit)||limit<=0)flag(id,'invalid-clock');
   else if(age>limit*3600000)flag(id,'review-due');
   if(row.handoff?.recipient){
     const ack=row.handoff.ack;
     if(!ack?.runId||!ack.receiptId||ack.recipient!==row.handoff.recipient||
        ack.itemId!==id||!row.handoff.id||ack.handoffId!==row.handoff.id)
       flag(id,'unacknowledged');
   }
 }
 return {baseline:old.size,current:live.size,findings,reviewRequired:!!findings.length};
}


// This is a guard over existing workLedger records, not another store or scheduler.
// A receipt is only a reference until an independent, host-owned verifier checks it.
const crypto = require('node:crypto');
const { normalizeScopePath } = require('./mutationClaims');
const text = x => typeof x === 'string' && x.trim().length > 0 && x === x.trim();
const terminal = x => ['verified','rejected'].includes(x);
const protectedStatus = x => ['in-progress','implemented-local','verified','rejected'].includes(x);
function stable(value) {
  if (Array.isArray(value)) return '['+value.map(v=>stable(v ?? null)).join(',')+']';
  if (value && typeof value === 'object') return '{'+Object.keys(value).filter(k=>value[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+stable(value[k])).join(',')+'}';
  return JSON.stringify(value ?? null);
}
function digest(value) { return crypto.createHash('sha256').update(stable(value)).digest('hex'); }
function workDigest(row) {
  const { continuityReceipt, ...fields } = row || {};
  return digest(fields);
}
function sourceIdentity(link) { return stable([link.key,link.revision]); }
function validLink(link) { return !!link && text(link.key) && text(link.revision) && text(link.locator); }
function same(a,b) { return stable(a)===stable(b); }
function historyContains(history, entry) { return history.some(x=>same(x,entry)); }
function freshObservation(row, now) {
  if(!row)return false;
  const at=Date.parse(row.observedAt), limit=row.maxEvidenceAgeHours;
  return Number.isFinite(at)&&Number.isSafeInteger(limit)&&limit>=1&&at<=now&&now-at<=limit*3600000&&row.freshness!=='historical';
}
function validExecution(r) {
  const e=r?.execution;
  return !!e&&text(e.attemptId)&&text(e.runId)&&text(e.claimTaskId)&&text(e.operation)&&
    text(e.actor?.provider)&&text(e.actor?.agent)&&/^[0-9a-f]{40}$/i.test(e.sourceRevision||'')&&
    Array.isArray(e.paths)&&e.paths.length>0&&e.paths.every(p=>text(p)&&normalizeScopePath(p)===p&&!p.startsWith('/')&&!/^[a-z]:/i.test(p)&&p.split('/').every(part=>part&&part!=='.'&&part!=='..'))&&
    new Set(e.paths).size===e.paths.length;
}
function independentlyVerified(receipt, before, after, verify, now) {
  if (!freshObservation(after,now) || !receipt || !text(receipt.id) || receipt.workId!==after.id ||
      receipt.beforeDigest!==(before?workDigest(before):null) ||
      receipt.afterDigest!==workDigest(after) ||
      receipt.status!==after.status || (after.status==='in-progress'&&!validExecution(receipt)) || !text(receipt.evidenceRef) ||
      !text(receipt.verifierRef) || !Number.isFinite(Date.parse(receipt.issuedAt)) ||
      Date.parse(receipt.issuedAt)>now || Date.parse(receipt.issuedAt)<Date.parse(after.observedAt)) return false;
  try { return typeof verify==='function' && verify(receipt,{before,after,now})===true; }
  catch { return false; }
}
function currentReceiptVerified(row, verify, now, {requireFresh=false}={}) {
  const r=row?.continuityReceipt;
  if ((requireFresh&&!freshObservation(row,now)) || !r || !text(r.id) || r.workId!==row.id || r.afterDigest!==workDigest(row) ||
      r.status!==row.status || (row.status==='in-progress'&&!validExecution(r)) || !text(r.evidenceRef) || !text(r.verifierRef) ||
      !Number.isFinite(Date.parse(r.issuedAt)) || Date.parse(r.issuedAt)>now ||
      Date.parse(r.issuedAt)<Date.parse(row.observedAt)) return false;
  try { return typeof verify==='function' && verify(r,{after:row,now})===true; }
  catch { return false; }
}

// Every currently accepted source item must map to exactly one existing work ID.
// Revision and source item key are jointly bound: later revisions cannot erase earlier ones.
// The expected population is supplied by the independently checked existing plan/intake path;
// deriving it from the work ledger itself would make the coverage check meaningless.
function reconcileCoverage(inventory, rows, verifyInventory) {
  const findings=[], index=new Map(), received=new Map(), matchedRows=new Set();
  const flag=(id,reason)=>findings.push({id,reason});
  if(!Array.isArray(rows)) {flag('current','missing-ledger');rows=[];}
  for(const row of rows){
    if(!row || !text(row.id)){flag('current','invalid-id');continue}
    const links=row.sourceLinks;
    if(links===undefined){flag(row.id,'unregistered-work-origin');continue;}
    if(!Array.isArray(links)||!links.length){flag(row.id,'invalid-origin-links');continue}
    for(const link of links){
      if(!validLink(link)){flag(row.id,'invalid-origin-link');continue}
      const key=sourceIdentity(link);
      if(index.has(key)){flag(row.id,'duplicate-origin-link');continue}
      index.set(key,{id:row.id,link});
      const old=received.get(link.key);
      if(old&&old!==row.id)flag(row.id,'origin-mapped-to-multiple-items');
      received.set(link.key,row.id);
    }
  }
  let authenticated=false;
  if(inventory && Array.isArray(inventory.entries) && text(inventory.sourceRef) &&
     text(inventory.revision) && text(inventory.receiptRef)) {
    try{authenticated=typeof verifyInventory==='function'&&verifyInventory(inventory)===true}catch{}
    const expected=new Set();
    if(rows.length&&!inventory.entries.length)flag('inventory','empty-expected-population');
    for(const entry of inventory.entries){
      if(!validLink(entry)||!text(entry.workId)){flag('inventory','invalid-expected-origin');continue}
      const k=sourceIdentity(entry);
      if(expected.has(k))flag(entry.key,'duplicate-expected-origin');
      expected.add(k);
      if(!index.has(k))flag(entry.key,'unregistered-obligation');
      else if(index.get(k).link.locator!==entry.locator)flag(entry.key,'source-locator-mismatch');
      else if(index.get(k).id!==entry.workId)flag(entry.key,'incorrect-work-mapping');
      else matchedRows.add(index.get(k).id);
    }
    for(const row of rows)if(row?.id&&!matchedRows.has(row.id))flag(row.id,'work-not-in-expected-population');
  } else flag('inventory','missing-independent-population');
  if(!authenticated)flag('inventory','population-not-authenticated');
  return {coverageVerified:authenticated&&!findings.length,mappedSources:index.size,findings};
}
function acknowledged(row) {
 const h=row?.handoff,a=h?.ack;
 return !!h&&text(h.id)&&text(h.recipient)&&!!a&&text(a.runId)&&text(a.receiptId)&&
   a.recipient===h.recipient&&a.itemId===row.id&&a.handoffId===h.id;
}
function validateTransition(previous,current,{now=Date.now(),verifyReceipt,inventory,verifyInventory}={}) {
  const findings=[];
  const flag=(id,reason)=>findings.push({id,reason});
  if(previous && !Array.isArray(previous.items)) return {ok:false,findings:[{id:'baseline',reason:'invalid-predecessor-ledger'}]};
  const old=new Map((previous?.items||[]).map(r=>[r.id,r]));
  if(previous?.continuityMode==='enforced'&&current?.continuityMode!=='enforced')
    flag('ledger','continuity-enforcement-removed');
  const rows=current?.items||[];
  const origins=reconcileCoverage(inventory, rows, verifyInventory);
  for(const f of origins.findings.filter(f=>['invalid-origin-links','invalid-origin-link','duplicate-origin-link','origin-mapped-to-multiple-items'].includes(f.reason))) findings.push(f);
  if(current?.continuityMode==='enforced'&&!origins.coverageVerified) {
    findings.push(...origins.findings.filter(f=>!findings.some(x=>x.id===f.id&&x.reason===f.reason)));
  }
  for(const row of rows){
    const before=old.get(row.id);
    const receipt=row.continuityReceipt;
    if(!before) {
      if(!Number.isFinite(Date.parse(row.originatedAt))||!Array.isArray(row.sourceLinks)||!row.sourceLinks.length||row.sourceLinks.some(l=>!validLink(l))) flag(row.id,'unregistered-origin');
      if(row.handoff?.ack&&!acknowledged(row))flag(row.id,'handoff-ack-mismatch');
      if((protectedStatus(row.status)||row.handoff?.ack)&&!independentlyVerified(receipt,null,row,verifyReceipt,now)) flag(row.id,'unverified-new-state');
      continue;
    }
    const historic=Array.isArray(row.priorEvidence)?row.priorEvidence:[];
    for(const entry of Array.isArray(before.priorEvidence)?before.priorEvidence:[])if(!historyContains(historic,entry))flag(row.id,'evidence-history-removed');
    for(const link of Array.isArray(before.sourceLinks)?before.sourceLinks:[])if(!Array.isArray(row.sourceLinks)||!row.sourceLinks.some(x=>same(x,link)))flag(row.id,'origin-link-removed');
    const handoffChanged=!same(before.handoff,row.handoff);
    const protectedIdentity=['originatedAt','deliverable','owner','priority','relevant','maxEvidenceAgeHours'].some(k=>!same(before[k],row[k]))||handoffChanged;
    if(row.handoff?.ack&&!acknowledged(row))flag(row.id,'handoff-ack-mismatch');
    if(before.handoff?.recipient&&!acknowledged(before)&&
      (before.handoff.id!==row.handoff?.id||before.handoff.recipient!==row.handoff?.recipient||before.owner!==row.owner||terminal(row.status))&&
      !(acknowledged(row)&&before.handoff.id===row.handoff?.id&&before.handoff.recipient===row.handoff?.recipient))flag(row.id,'unacknowledged-handoff-cannot-disappear');
    if(before.handoff&&handoffChanged&&!historyContains(historic,{handoff:before.handoff}))flag(row.id,'prior-handoff-not-preserved');
    const changedStatus=before.status!==row.status;
    const protectedChange=protectedIdentity||(changedStatus&&protectedStatus(row.status));
    const observed=Date.parse(row.observedAt),prior=Date.parse(before.observedAt);
    const refreshed=observed>prior&&row.evidence===before.evidence;
    if(observed<prior)flag(row.id,'evidence-time-regressed');
    if(row.evidence!==before.evidence&&!historic.some(x=>x.at===before.observedAt&&x.evidence===before.evidence))flag(row.id,'superseded-evidence-not-preserved');
    if(before.continuityReceipt&&!same(before.continuityReceipt,receipt)&&!historyContains(historic,{continuityReceipt:before.continuityReceipt}))flag(row.id,'previous-receipt-not-preserved');
    if((protectedChange||refreshed)&&!independentlyVerified(receipt,before,row,verifyReceipt,now))flag(row.id,protectedChange?'transition-not-independently-verified':'refreshed-without-observation');
    if(changedStatus&&terminal(before.status)&&!terminal(row.status)&&!text(row.reason))flag(row.id,'reopen-requires-reason');
  }
  return {ok:!findings.length,findings};
}
function checkPlanClosure(active,ledger,options={}) {
  const ids=active?.workIds;
  if(!Array.isArray(ids)||!ids.length||ids.some(id=>!text(id))||new Set(ids).size!==ids.length) return {ok:false,message:'Plan closure requires explicit unique work IDs.'};
  if(!Array.isArray(ledger?.items))return {ok:false,message:'Plan closure requires an existing work ledger.'};
  const mapped=new Map(ledger.items.map(r=>[r.id,r]));
  const selected=ids.map(id=>mapped.get(id));
  if(selected.some(r=>!r||!terminal(r.status)||!currentReceiptVerified(r,options.verifyReceipt,options.now??Date.now()))) return {ok:false,message:'Plan closure requires each scoped work ID and independently verified terminal disposition.'};
  if(!reconcileCoverage(options.inventory,selected,options.verifyInventory).coverageVerified) return {ok:false,message:'Plan closure requires independently authenticated original obligation coverage.'};
  return {ok:true,message:'Scoped plan dispositions and coverage verified.'};
}
module.exports={audit,workDigest,validateTransition,reconcileCoverage,checkPlanClosure,currentReceiptVerified,validExecution};
