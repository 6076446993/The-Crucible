'use strict';
// A monitor observes; the existing orchestrator owns execution and independent
// Oversight owns its own attestation. Workflow chronology is never custody or proof.
const https=require('node:https'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const CRU='CRU-0056',STALE_MS=20*60*1000;
const PROJECT='github:6076446993/The-Crucible';
const PROJECT_IDS=new Set([PROJECT,'github:jonathanblunt1214-lgtm/The-Crucible']);
const sha256=x=>/^[a-f0-9]{64}$/.test(x||''),sha40=x=>/^[a-f0-9]{40}$/.test(x||'');
const text=x=>typeof x==='string'&&x.trim().length>0;
const timestamp=x=>Date.parse(x||'');
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x??null);
const receiptDigest=x=>crypto.createHash('sha256').update(canonical(x)).digest('hex');
const newest=(a,p=()=>true)=>(Array.isArray(a)?a:[]).filter(p).slice().sort((x,y)=>(timestamp(y.created_at)||0)-(timestamp(x.created_at)||0)||(Number(y.id)||0)-(Number(x.id)||0))[0]||null;
function observe(r){return r?{runId:r.id,attempt:r.run_attempt??null,headSha:r.head_sha??null,status:r.status??'unknown',conclusion:r.conclusion??null,createdAt:r.created_at??null,updatedAt:r.updated_at??null}:{status:'missing'};}
function exactIdentity(r){return !!r&&Number.isSafeInteger(Number(r.id))&&Number(r.id)>0&&Number.isSafeInteger(r.run_attempt)&&r.run_attempt>0&&sha40(r.head_sha);}
function matches(actual,claimed){return exactIdentity(actual)&&!!claimed&&String(actual.id)===String(claimed.id)&&actual.run_attempt===claimed.attempt&&actual.head_sha===claimed.headSha;}
function processAllowed(policy){return policy?.repository==='6076446993/The-Crucible'&&policy.branch==='development'&&policy.mode==='normal'&&policy.independentRecoveryAccepted===true&&policy.normalWorkResumptionAuthorized===true;}
function authenticated(adapter,receipt){try{return !!adapter&&adapter.authorityId===receipt?.verifierId&&sha256(adapter.keyFingerprint)&&typeof adapter.verify==='function'&&adapter.verify(receipt)===true;}catch{return false;}}
function separate(a,b){return !!a&&!!b&&a.authorityId!==b.authorityId&&a.keyFingerprint!==b.keyFingerprint&&a.verify!==b.verify;}
function matchesReceipt(r,stage,projectId,run){return !!r&&r.schemaVersion===1&&r.stage===stage&&r.projectId===projectId&&matches(run,r.run)&&text(r.verifierId);}
function completedSuccess(r){return r?.status==='completed'&&r.conclusion==='success';}
// This is a read-only contract for existing authenticator adapters. It does not
// create a signing authority. The live monitor has no authenticated receipt
// adapters today and must never synthesize one from run metadata or timestamps.
function verifyLineage({worker,oversight,proof,evidence={},authenticators={}}){
 const w=evidence.orchestration,o=evidence.oversight,p=evidence.proof,projectId=w?.projectId;
 const result={orchestrationVerified:false,oversightVerified:false,proofVerified:false,reason:null};
 if(!completedSuccess(worker)||!PROJECT_IDS.has(projectId)||!matchesReceipt(w,'orchestration-process',projectId,worker)||w.processVerified!==true||!sha40(w.inputVettedSha)||!sha256(w.workerExportSha256)||!authenticated(authenticators.orchestration,w)){
  return {...result,reason:'missing or unauthenticated orchestrator receipt for exact Worker run/attempt/source and export'};
 }
 result.orchestrationVerified=true;
 if(!completedSuccess(oversight)||!matchesReceipt(o,'independent-oversight',projectId,oversight)||o.decision!=='accepted'||o.independent!==true||o.orchestrationReceiptSha256!==receiptDigest(w)||o.workerExportSha256!==w.workerExportSha256||!sha256(o.vettedOutputSha256)||o.verifierId===w.verifierId||!separate(authenticators.oversight,authenticators.orchestration)||!authenticated(authenticators.oversight,o)){
  return {...result,reason:'missing or unauthenticated separate Oversight receipt for exact Worker export and vetted output'};
 }
 result.oversightVerified=true;
 if(!proof)return {...result,reason:'proof not yet executed by the authorized orchestrator'};
 if(!completedSuccess(proof)||!matchesReceipt(p,'orchestration-proof',projectId,proof)||p.processVerified!==true||p.oversightReceiptSha256!==receiptDigest(o)||p.vettedInputSha256!==o.vettedOutputSha256||p.verifierId===o.verifierId||!separate(authenticators.proof,authenticators.oversight)||!authenticated(authenticators.proof,p)){
  return {...result,reason:'missing or unauthenticated proof receipt bound to exact independent vetted input and proof run'};
 }
 return {...result,proofVerified:true,reason:null};
}
function evaluatePipeline({workerRuns,oversightRuns,proofRuns,policy,evidence,authenticators,readErrors={},now=Date.now()}={}){
 const worker=newest(workerRuns),oversight=newest(oversightRuns),proof=newest(proofRuns);
 const observations={worker:observe(worker),independentOversight:observe(oversight),proof:observe(proof)};
 const base={pipelineHealthy:false,authorizesDispatch:false,authorizesPromotion:false,observations,readErrors,orchestrationVerified:false,oversightVerified:false,proofVerified:false};
 // Observe all three organs even if the project is held or the first organ fails.
 // A successful monitor invocation is not a successful learning cycle.
 if(!processAllowed(policy))return {...base,state:'recovery-held',code:'OPS-0049',reason:'Normal learning inhibited by recovery policy or missing acceptance',firstUnresolvedPrerequisite:policy?.firstUnresolvedPrerequisite||'verified-recovery-policy-and-acceptance',independentOversightNeedsReview:!completedSuccess(oversight)||!!readErrors.independentOversight,nextAction:'existing authorized recovery orchestrator: protected versioned escrow, separate independent cold restoration, governed owner resumption'};
 if(Object.keys(readErrors).length)return {...base,state:'verification-required',code:CRU,reason:'One or more actual stage observations are unavailable'};
 if(!worker)return {...base,state:'blocked',code:CRU,stage:'worker',reason:'No Worker run observed'};
 if(worker.status!=='completed')return {...base,state:'waiting',stage:'worker',runId:worker.id};
 if(!completedSuccess(worker))return {...base,state:'repair-required',code:CRU,stage:'worker',runId:worker.id,reason:'Latest Worker run failed'};
 if(!oversight){
  return now-(timestamp(worker.updated_at)||timestamp(worker.created_at))>STALE_MS?{...base,state:'repair-required',code:CRU,stage:'oversight-handoff',runId:worker.id,reason:'No Oversight run observed within the existing handoff window'}:{...base,state:'waiting',stage:'oversight-handoff',runId:worker.id};
 }
 if(oversight.status!=='completed')return {...base,state:'waiting',stage:'oversight',runId:oversight.id};
 if(!completedSuccess(oversight))return {...base,state:'repair-required',code:CRU,stage:'oversight',runId:oversight.id,reason:'Latest independent Oversight run failed'};
 const verified=verifyLineage({worker,oversight,proof:proof?.status==='completed'?proof:null,evidence,authenticators});
 if(!verified.orchestrationVerified||!verified.oversightVerified)return {...base,...verified,state:'verification-required',code:CRU,stage:verified.orchestrationVerified?'oversight-lineage':'orchestration-process'};
 if(!proof||proof.status!=='completed')return {...base,...verified,state:'ready-for-orchestration-review',stage:'crucible-proof',reason:'Only the existing authorized orchestrator may request proof; monitor never dispatches',workerRunId:worker.id,oversightRunId:oversight.id};
 if(!completedSuccess(proof))return {...base,...verified,state:'repair-required',code:CRU,stage:'crucible-proof',runId:proof.id,reason:'Latest durable proof failed'};
 if(!verified.proofVerified)return {...base,...verified,state:'verification-required',code:CRU,stage:'crucible-proof-lineage'};
 return {...base,...verified,state:'healthy',pipelineHealthy:true,workerRunId:worker.id,oversightRunId:oversight.id,proofRunId:proof.id};
}
// GET only. No monitor endpoint can dispatch a workflow or change custody.
function api(url,{token}={}){return new Promise((resolve,reject)=>{const req=https.request(url,{method:'GET',headers:{Accept:'application/vnd.github+json','User-Agent':'crucible-native-monitor','X-GitHub-Api-Version':'2022-11-28',Authorization:`Bearer ${token}`}},res=>{let s='';res.on('data',c=>s+=c);res.on('end',()=>{if(res.statusCode<200||res.statusCode>=300)return reject(new Error(`GitHub HTTP ${res.statusCode}`));try{resolve(s?JSON.parse(s):{});}catch{reject(Error('GitHub run metadata was not valid JSON'));}});});req.on('error',reject);req.end();});}
async function runs(repo,wf,token,branch,apiClient=api){const q=new URLSearchParams({per_page:'20',branch});const value=await apiClient(`https://api.github.com/repos/${repo}/actions/workflows/${wf}/runs?${q}`,{token});if(!Array.isArray(value?.workflow_runs))throw Error('GitHub workflow runs missing');return value.workflow_runs;}
function readPolicy(){try{return JSON.parse(fs.readFileSync(path.join(__dirname,'..','governingDocuments','recovery-operation-policy.json'),'utf8'));}catch{return null;}}
async function runGithubMonitor(token=process.env.GITHUB_TOKEN,{apiClient=api,policyLoader=readPolicy,report=console.log}={}){
 const policy=policyLoader();
 if(!token)throw Error(`[${CRU}] GITHUB_TOKEN missing; no stages verified`);
 const specs=[['worker','6076446993/Learning-Worker','extract.yml','main'],['independentOversight','6076446993/Vetting-and-Governance-oversite.','independent-oversight.yml','main'],['proof','6076446993/The-Crucible','hosted-learning-proof.yml','development']];
 const settled=await Promise.allSettled(specs.map(([,repo,wf,branch])=>runs(repo,wf,token,branch,apiClient)));
 const data={},readErrors={};for(let i=0;i<specs.length;i++){const name=specs[i][0],r=settled[i];data[name]=r.status==='fulfilled'?r.value:[];if(r.status==='rejected')readErrors[name]=String(r.reason?.message||'read failed').slice(0,160);}
 // The existing authenticated receipt adapters are not yet wired. Fail closed
 // rather than returning healthy, or invoking a workflow by chronology.
 const result=evaluatePipeline({workerRuns:data.worker,oversightRuns:data.independentOversight,proofRuns:data.proof,policy,readErrors});
 report(JSON.stringify(result));
 if(['repair-required','blocked','verification-required'].includes(result.state))throw Error(`[${CRU}] ${result.stage||'monitor'}: ${result.reason}`);
 return result;
}
module.exports={CRU,STALE_MS,receiptDigest,verifyLineage,evaluatePipeline,runGithubMonitor};
if(require.main===module)runGithubMonitor().catch(e=>{console.error(e.message||e);process.exitCode=1;});
