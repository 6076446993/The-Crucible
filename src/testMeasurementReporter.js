'use strict';
// Node's actual test event stream is the source of timing and outcome, not a
// prose claim. Claim-level numeric measurements are reported separately; a
// passing legacy test without a measured hypothesis is not presented as proof.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {MEASUREMENT_PREFIX,validateMeasurement,evaluateTestQuality,isTestSourcePath}=require('./testLifecycle');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
function safeTestFile(file,root=process.cwd()) {
 if(typeof file!=='string'||!file)return null;
 const full=path.resolve(root,file),relative=path.relative(root,full).split(path.sep).join('/');
 return isTestSourcePath(relative)?relative:null;
}
// Verify the actual checked-out bytes against the exact commit's source/test
// blobs. Git's normal diff can conceal line-ending transformations; the raw
// Git blob digest makes platform checkout differences visible.
function verifyCheckoutSourceBytes(root=process.cwd()) {
 const {execFileSync}=require('node:child_process');
 const entries=execFileSync('git',['ls-tree','-r','-z','HEAD','--','src','test'],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024}).split('\0').filter(Boolean);
 if(!entries.length)throw Error('No tracked source/test files found in exact commit.');
 const mismatches=[];let checked=0;
 for(const entry of entries){
  const match=/^(100644|100755) blob ([a-f0-9]{40})\t((?:src|test)\/[^\0]+)$/.exec(entry);
  if(!match)throw Error('Unsupported source/test tree entry.');
  const [,mode,expected,relative]=match;
  if(relative.split('/').some(p=>p==='..'||p==='.'||!p)||path.isAbsolute(relative))throw Error('Unsafe source/test tree path.');
  const filename=path.join(root,relative);checked++;
  try{
   if(!fs.lstatSync(filename).isFile())throw Error('not a regular file');
   const bytes=fs.readFileSync(filename);
   const actual=crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
   if(actual!==expected)mismatches.push(relative);
  }catch{mismatches.push(relative)}
 }
 return {verified:mismatches.length===0,checked,mismatches};
}
function sourceCoverage(summary,root) {
 const inventory=fs.readdirSync(path.join(root,'src'),{recursive:true}).filter(x=>typeof x==='string'&&/\.(?:js|cjs|mjs)$/.test(x)).map(x=>'src/'+x.split(path.sep).join('/')).sort();
 const files=(summary?.files||[]).map(f=>({...f,path:path.relative(root,path.resolve(root,f.path)).split(path.sep).join('/')})).filter(f=>inventory.includes(f.path));
 const seen=new Set(files.map(f=>f.path)),missingFiles=inventory.filter(f=>!seen.has(f));
 const keys=['coveredLineCount','totalLineCount','coveredBranchCount','totalBranchCount','coveredFunctionCount','totalFunctionCount'];
 const counts=Object.fromEntries(keys.map(k=>[k,files.reduce((a,b)=>a+(Number.isSafeInteger(b[k])?b[k]:0),0)]));
 const perFile=files.map(f=>({path:f.path,sourceSha256:sha(fs.readFileSync(path.join(root,f.path))),...Object.fromEntries(keys.map(k=>[k,f[k]])),uncoveredLines:(f.lines||[]).filter(x=>x.count===0&&Number.isSafeInteger(x.line)).map(x=>x.line)})).sort((a,b)=>a.path.localeCompare(b.path));
 return {...counts,complete:inventory.length>0&&missingFiles.length===0&&files.length===seen.size&&files.every(f=>['Line','Branch','Function'].every(k=>Number.isSafeInteger(f['covered'+k+'Count'])&&Number.isSafeInteger(f['total'+k+'Count'])&&f['covered'+k+'Count']>=0&&f['covered'+k+'Count']<=f['total'+k+'Count'])),inventoryFiles:inventory.length,measuredFiles:seen.size,missingFiles,perFile};
}
function safeLabel(value) {
 const text=typeof value==='string'?value:'unattributed';
 return text.replace(/github_pat_[A-Za-z0-9_]+|gh[pousr]_[A-Za-z0-9_]+|Bearer\s+\S+|sk-[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|[\r\n\x00-\x1f]/g,'[redacted]').slice(0,240);
}
async function* testMeasurementReporter(events) {
 const root=process.cwd(),runId=process.env.CRUCIBLE_TEST_MEASUREMENT_RUN_ID||crypto.randomUUID();
 const commit=process.env.GITHUB_SHA||process.env.CRUCIBLE_HEAD_SHA||'';
 const sourceCommit=/^[a-f0-9]{40}$/.test(commit)?commit:null;
 const caseRows=[],diagnostics=new Map(),fileHashes=new Map();let unattributedDiagnostics=0,summary=null,coverage=null;const qualityRows=[],legacyTotals=new Map();let legacyInvalid=false;
 const key=(file,name,line,nesting)=>JSON.stringify([file,name,line??null,nesting??null]);
 for await(const event of events){
  const d=event.data||{};
  if(event.type==='test:pass'||event.type==='test:fail'){
   const file=safeTestFile(d.file,root),name=safeLabel(d.name),rawKey=key(file,name,d.line,d.nesting);
   if(file&&!fileHashes.has(file)){try{fileHashes.set(file,sha(fs.readFileSync(path.join(root,file))))}catch{fileHashes.set(file,null)}}
   const duration=typeof d.details?.duration_ms==='number'&&Number.isFinite(d.details.duration_ms)&&d.details.duration_ms>=0?d.details.duration_ms:null;
   caseRows.push({rawKey,file,name,line:Number.isSafeInteger(d.line)?d.line:null,nesting:Number.isSafeInteger(d.nesting)?d.nesting:null,fileSha256:fileHashes.get(file)||null,status:d.skip?'skipped':d.todo?'todo':event.type==='test:pass'?'passed':'failed',durationMs:duration});
  }else if(event.type==='test:diagnostic'&&typeof d.message==='string'&&d.message.startsWith(MEASUREMENT_PREFIX)){
   try{
    // Only validated, bounded numeric evidence is accepted; never copy exception or stdout content.
    const m=validateMeasurement(JSON.parse(d.message.slice(MEASUREMENT_PREFIX.length)));
    const file=safeTestFile(m.testFile,root);if(!file||safeTestFile(d.file,root)!==file||!Number.isSafeInteger(d.line)||!Number.isSafeInteger(d.nesting))throw Error('invalid or unrelated diagnostic source');
    const name=safeLabel(m.testName),k=key(file,name,d.line,d.nesting);
    const safe={...m,testName:name,hypothesisId:safeLabel(m.hypothesisId),caseId:safeLabel(m.caseId),metric:safeLabel(m.metric),unit:safeLabel(m.unit)};
    diagnostics.set(k,[...(diagnostics.get(k)||[]),safe]);
   }catch{unattributedDiagnostics++}
  }else if(event.type==='test:diagnostic'&&d.nesting===0&&!d.file&&typeof d.message==='string'){
   // Node 20 has no test:summary event. Its root diagnostic counts are real
   // TestsStream events, not test-authored diagnostics or parsed console text.
   const match=/^(tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) (\d+(?:\.\d+)?)$/.exec(d.message);
   if(match){const [_,k,v]=match,n=Number(v);if(legacyTotals.has(k)||!Number.isFinite(n)||n<0||(k!=='duration_ms'&&!Number.isSafeInteger(n)))legacyInvalid=true;else legacyTotals.set(k,n);}
  }else if(event.type==='test:coverage'){coverage=sourceCoverage(d.summary,root);}else if(event.type==='test:summary'&&!d.file){summary={counts:d.counts,success:d.success===true,durationMs:Number.isFinite(d.duration_ms)?d.duration_ms:null}}
 }
 // Require all root counters and independently reconcile their total; never
 // fabricate a summary from the number of rows emitted by this reporter.
 if(!summary&&!legacyInvalid&&['tests','suites','pass','fail','cancelled','skipped','todo','duration_ms'].every(k=>legacyTotals.has(k))){
  const counts={tests:legacyTotals.get('tests'),suites:legacyTotals.get('suites'),passed:legacyTotals.get('pass'),failed:legacyTotals.get('fail'),cancelled:legacyTotals.get('cancelled'),skipped:legacyTotals.get('skipped'),todo:legacyTotals.get('todo')};
  if(counts.tests===counts.passed+counts.failed+counts.cancelled+counts.skipped+counts.todo)summary={counts,success:counts.failed===0&&counts.cancelled===0,durationMs:legacyTotals.get('duration_ms'),source:'node20-root-diagnostics'};
 }
 const occurrences=new Map();for(const r of caseRows)occurrences.set(r.rawKey,(occurrences.get(r.rawKey)||0)+1);
 let measured=0,executionOnly=0,ambiguous=0;
 for(const r of caseRows){
  const evidence=diagnostics.get(r.rawKey)||[],unique=new Set(evidence.map(m=>m.caseId));
  const good=!!r.file&&!!r.fileSha256&&occurrences.get(r.rawKey)===1&&evidence.length>0&&unique.size===evidence.length&&evidence.every(m=>m.passed&&m.controlFailed)&&r.status==='passed';
  const status=good?'measured-claim':evidence.length?'unverified-claim-measurement':'execution-only';
  if(good)measured++;else if(evidence.length)ambiguous++;else executionOnly++;
  const {rawKey,...row}=r,caseId='test-case-'+sha(JSON.stringify([r.file,r.line,r.nesting,r.name]));
  qualityRows.push({runId,sourceCommit,caseId,file:r.file,fileSha256:r.fileSha256,status:r.status,measurementStatus:status,measurements:evidence});
  yield JSON.stringify({schemaVersion:1,type:'test-outcome',runId,sourceCommit,caseId,...row,measurementStatus:status,measurements:evidence,independentAcceptance:false})+'\n';
 }
 const unused=[...diagnostics.keys()].filter(k=>!occurrences.has(k)).length;
 yield JSON.stringify({schemaVersion:1,type:'run-summary',runId,sourceCommit,testOutcomes:caseRows.length,measuredClaims:measured,executionOnly,unverifiedClaimMeasurements:ambiguous,unattributedMeasurements:unattributedDiagnostics+unused,unboundOutcomeSources:caseRows.filter(r=>!r.file||!r.fileSha256).length,summary,coverage,quality:evaluateTestQuality({coverage,outcomes:qualityRows}),independentAcceptance:false})+'\n';
}
module.exports=testMeasurementReporter;
module.exports.verifyCheckoutSourceBytes=verifyCheckoutSourceBytes;
