const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadConfig } = require('../src/config');
const { auditClutter } = require('../src/clutter');

const root = path.resolve(__dirname, '..');
const {measureTestCase}=require('../src/testLifecycle');
const contracts=[];
function contract(group,name,file,original,changed,verify) {
  contracts.push({group,name,file,original,changed,verify});
}
// Every original assertion remains in its actual contract. Controls are isolated
// in-memory source variations, never tracked workflow or policy mutations. This
// establishes static contract sensitivity, not actual hosted behavior.
function checkContract(entry, mutant) {
  let consumed=false;
  const read=(file,encoding)=>{
    const actual=fs.readFileSync(file,encoding);
    if(!mutant||path.resolve(file)!==path.resolve(root,entry.file))return actual;
    const text=String(actual);
    const replaced=text.replaceAll(entry.original,entry.changed);
    if(replaced===text)throw Error('Unchanged static control for '+entry.name);
    consumed=true;
    return replaced;
  };
  try { entry.verify(read); }
  catch(error) {
    if(mutant&&consumed&&error.code==='ERR_ASSERTION')return 0;
    throw error;
  }
  if(mutant&&!consumed)throw Error('Static control source never read: '+entry.file);
  return 1;
}


contract("required-test",'required Self-Test runs the complete repository through an unconditional Orchestrator step',".github/workflows/self-test.yml","run: node src/testCadence.js all","run: node src/testCadence.js changed", read => {
  const source=read(path.join(root,'.github/workflows/self-test.yml'),'utf8');
  for (const checkout of [source.replace(/\r\n/g,'\n'),source.replace(/\r?\n/g,'\r\n')]) {
    const active=checkout.split('\n').filter(line=>!/^\s*#/.test(line)).join('\n');
    const full=active.split(/^      - /m).find(step=>/^name: Run full repository proof through the existing Orchestrator\r?\n/.test(step));
    assert.ok(full,'commented historical commands and Code-only cadence cannot satisfy full repository proof');
    assert.match(full,/^\s+run: node src\/testCadence\.js all\s*$/m);
    assert.doesNotMatch(full,/^\s+(?:if|continue-on-error):/m,'the full baseline cannot be optional or failure-tolerant');
  }
});

contract("reusable-engine",'reusable workflow is read-only and uses the exact caller-supplied core ref',".github/workflows/the-crucible.yml","persist-credentials: false","persist-credentials: true", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'the-crucible.yml'), 'utf8');
  assert.match(workflow, /workflow_call:/);
  assert.match(workflow, /permissions:\s*\n\s*contents: read/);
  assert.match(workflow, /pull-requests: read/);
  assert.match(workflow, /issues: write/);
  assert.match(workflow, /ref: \$\{\{ inputs\.core_ref \}\}/);
  assert.match(workflow, /persist-credentials: false/);
  assert.doesNotMatch(workflow, /contents: write|git push/);
  assert.match(workflow, /CRUCIBLE_REPORT_PATH: \$\{\{ github\.workspace \}\}\/\.the-crucible-report\.json/);
  assert.doesNotMatch(workflow, /runner\.temp/);
  assert.match(workflow, /if: always\(\)[\s\S]*actions\/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02/);
  assert.match(workflow, /Run Security Gate[\s\S]*cli\.js security[\s\S]*Run verification and bounded workload/);
  assert.match(workflow, /overlapping open pull requests[\s\S]*cli\.js collisions/);
  assert.match(workflow, /Pre-check changed commit and code[\s\S]*cli\.js precheck/);
  assert.match(workflow, /cli\.js design-brief[\s\S]*cli\.js core-ref[\s\S]*cli\.js validate/);
  assert.match(workflow, /Scan the checked-out Crucible engine code for malicious patterns[\s\S]*CRUCIBLE_PROJECT_ROOT: \$\{\{ github\.workspace \}\}\/\.the-crucible-runtime[\s\S]*cli\.js security/);
  assert.match(workflow, /Diagnose opted-in project failure[\s\S]*CRUCIBLE_PROJECT_ID: github:\$\{\{ github\.repository \}\}/);
  assert.match(workflow, /ciDiagnosticOrgan\.js diagnose-local/);
  assert.match(workflow, /the-crucible-ci-diagnosis-/);
  assert.match(workflow, /Create or update the Crucible failure issue[\s\S]*if: failure\(\)[\s\S]*cli\.js failure-issue/);
  assert.match(workflow, /malware_scan:[\s\S]*type: boolean/);
  assert.match(workflow, /Install ClamAV for the malware scan[\s\S]*if: inputs\.malware_scan[\s\S]*apt-get install -y clamav[\s\S]*Run Security Gate/);
  assert.match(workflow, /Save quarantined flagged files[\s\S]*if: failure\(\)[\s\S]*the-crucible-quarantine-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}[\s\S]*if-no-files-found: ignore/);
});

contract("policy-document",'a severed design-brief link fails every check, unconditionally, before anything else',"templates/the-crucible-design-brief.md","not yours to delete","may be deleted", read => {
  const brief = read(path.join(root, 'templates', 'the-crucible-design-brief.md'), 'utf8');
  const boundaries = read(path.join(root, 'templates', 'agent-boundaries.md'), 'utf8');
  const readme = read(path.join(root, 'README.md'), 'utf8');
  for (const doc of [brief, boundaries]) assert.match(doc, /not yours to delete/i);
  assert.match(readme, /Severing: what happens if the installed design brief is deleted/);
  assert.match(readme, /never installed in this repository's history at all/);
  assert.match(readme, /removing the caller workflow and `\.thecrucible\.json` entirely/);
});

contract("reusable-engine",'caller template schedules daily clutter and weekly maintenance',"templates/caller-workflow.yml","17 3 * * *","18 3 * * *", read => {
  const workflow = read(path.join(root, 'templates', 'caller-workflow.yml'), 'utf8');
  assert.match(workflow, /cron: '17 3 \* \* \*'/);
  assert.match(workflow, /cron: '47 4 \* \* 0'/);
  assert.match(workflow, /weekly_maintenance:.*47 4 \* \* 0/);
  assert.equal((workflow.match(/REPLACE_WITH_EXACT_COMMIT_SHA/g) || []).length, 2);
  assert.match(workflow, /issues: write/);
});

contract("policy-document",'documentation explicitly covers behavior, limits, and non-goals',"README.md","What it deliberately does not do","Boundary statement absent", read => {
  const readme = read(path.join(root, 'README.md'), 'utf8');
  for (const statement of ['Exactly what it does', 'Every 24 hours', 'Weekly', 'does not rebase', 'does not silently delete clutter', 'What it deliberately does not do']) assert.match(readme, new RegExp(statement, 'i'));
});

contract("policy-document",'agent boundaries document forbids touching anything installed to run the Crucible, and self-repair',"templates/agent-boundaries.md","Never modify anything installed to run The Crucible","modify installed files", read => {
  const boundaries = read(path.join(root, 'templates', 'agent-boundaries.md'), 'utf8');
  assert.match(boundaries, /never modify anything installed to run The Crucible/i);
  assert.match(boundaries, /core_ref/);
  assert.match(boundaries, /never self-repair/i);
  assert.match(boundaries, /human-reviewed pull request/i);
  assert.match(boundaries, /not this repository's bug/i);
  assert.match(boundaries, /untrusted input/i);
  assert.match(boundaries, /not a two-way link/i);
  assert.match(boundaries, /belongs to The Crucible\s*\n?\s*repository, not to this one/i);
  assert.match(boundaries, /not a collaborator/i);
  assert.match(boundaries, /zero access to The Crucible unless a check\s*\n?\s*is actively running/i);
  assert.match(boundaries, /severed the moment the check/i);
  assert.match(boundaries, /persist-credentials: false/);
  const readme = read(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /agent-boundaries\.md/);
  assert.match(readme, /persist-credentials: false.*ephemeral runner/);
});

contract("policy-document",'host isolation is a selectively permeable governed membrane, not a ban on interaction',"governingDocuments/host-isolation-policy.md","selectively permeable cell membrane","unbounded interaction", read => {
  const policy = read(path.join(root, 'governingDocuments', 'host-isolation-policy.md'), 'utf8');
  assert.match(policy, /selectively permeable cell membrane/i);
  assert.match(policy, /Authenticated, typed, project-bound, size-bounded, purpose-bound, and audited signals/i);
  assert.match(policy, /rejected or quarantined/i);
  assert.match(policy, /grants neither assimilation nor proof authority/i);
});

contract("bootstrap",'connect workflow requires main and a development branch in its two-phase project bootstrap',"templates/connect-workflow.yml","workflow_dispatch:","push:", read => {
  const workflow = read(path.join(root, 'templates', 'connect-workflow.yml'), 'utf8');
  assert.match(workflow, /^on:\s*\n\s*workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /\n\s*push:|\n\s*pull_request:|\n\s*schedule:/);
  assert.match(workflow, /permissions:\s*\n\s*contents: write/);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /options: \[install, activate\]/);
  assert.match(workflow, /default branch must be main/);
  assert.match(workflow, /test "\$DEFAULT_BRANCH" = main/);
  assert.match(workflow, /test "\$SELECTED_BRANCH" = main/);
  assert.match(workflow, /git ls-remote --exit-code --heads origin refs\/heads\/Development-branch/);
  assert.match(workflow, /HEAD:refs\/heads\/Development-branch/);
  assert.match(workflow, /Refusing to replace existing Development-branch/);
  assert.match(workflow, /Both required branches now exist: main and Development-branch/);
  assert.match(workflow, /THE-CRUCIBLE-DESIGN-BRIEF\.md/);
  assert.match(workflow, /AI-CONFLICTS\.json/);
  assert.match(workflow, /AI-HANDOFF\.json/);
  assert.match(workflow, /ai-conflict-governance\.yml/);
  assert.match(workflow, /ai-handoff-policy\.yml/);
  assert.match(workflow, /templates\/the-crucible-design-brief\.md/);
  assert.match(workflow, /git status --porcelain/);
  assert.match(workflow, /Refusing to commit/);
  assert.match(workflow, /ACTIVATE_CRUCIBLE_GOVERNANCE/);
  assert.match(workflow, /CRUCIBLE_ADMIN_TOKEN/);
  assert.match(workflow, /representative pull request/i);
  assert.match(workflow, /AI conflict governance/);
  assert.match(workflow, /AI handoff policy/);
  assert.match(workflow, /bypass_actors:\[\]/);
  assert.match(workflow, /~DEFAULT_BRANCH/);
  assert.match(workflow, /exclude:\["refs\/heads\/main","refs\/heads\/Development-branch"\]/);
  assert.equal((workflow.match(/REPLACE_WITH_EXACT_COMMIT_SHA/g) || []).length, 1);
});

contract("bootstrap",'connect workflow install/branch-creation steps are resumable after a partial failure, never stuck half-applied',"templates/connect-workflow.yml","if [ \"$count\" -eq 0 ]","if [ \"$count\" -eq 1 ]", read => {
  const workflow = read(path.join(root, 'templates', 'connect-workflow.yml'), 'utf8');
  // If a prior run committed governance files to main but then failed before
  // creating Development-branch, re-running install must finish the job
  // instead of refusing an already-correct "nothing changed" diff.
  assert.match(workflow, /if \[ "\$count" -eq 0 \]/);
  assert.match(workflow, /already installed and unchanged/);
  // ls-remote's exit code must be inspected, not just treated as boolean:
  // exit 2 means "branch doesn't exist" (safe to create), any other nonzero
  // is a real failure that must not be silently treated the same way.
  assert.match(workflow, /status=\$\?/);
  assert.match(workflow, /if \[ "\$status" -eq 0 \]/);
  assert.match(workflow, /elif \[ "\$status" -ne 2 \]/);
  assert.match(workflow, /Could not confirm whether Development-branch exists/);
  // The original fail-closed behaviors must survive unchanged.
  assert.match(workflow, /git ls-remote --exit-code --heads origin refs\/heads\/Development-branch/);
  assert.match(workflow, /Refusing to replace existing Development-branch/);
  assert.match(workflow, /git status --porcelain/);
  assert.match(workflow, /Refusing to commit/);
});

contract("bootstrap",'connect workflow installs the governingDocuments templates it references, only when not already present',"templates/connect-workflow.yml","[ -f templates/ai-conflict-resolution.md ] || cp","cp", read => {
  const workflow = read(path.join(root, 'templates', 'connect-workflow.yml'), 'utf8');
  assert.match(workflow, /\[ -f templates\/ai-conflict-resolution\.md \] \|\| cp \.the-crucible-runtime\/templates\/ai-conflict-resolution\.md templates\/ai-conflict-resolution\.md/);
  assert.match(workflow, /\[ -f templates\/required-check-rollout\.md \] \|\| cp \.the-crucible-runtime\/templates\/required-check-rollout\.md templates\/required-check-rollout\.md/);
  // -uall is mandatory here: a brand-new `templates/` directory is entirely
  // untracked, and plain `git status --porcelain` collapses a wholly-new
  // directory into one "?? templates/" line instead of listing the files
  // inside it, which would silently defeat the exact-file verification below.
  assert.match(workflow, /git status --porcelain -uall/);
  const handoff = JSON.parse(read(path.join(root, 'templates', 'ai-handoff.example.json'), 'utf8'));
  assert.ok(handoff.governingDocuments, 'the adopter AI-HANDOFF.json template must declare governingDocuments');
  for (const doc of ['AI-HANDOFF.json', 'AI-CONFLICTS.json', 'THE-CRUCIBLE-DESIGN-BRIEF.md', 'templates/ai-conflict-resolution.md', 'templates/required-check-rollout.md', '.github/workflows/ai-conflict-governance.yml', '.github/workflows/ai-handoff-policy.yml']) {
    assert.ok(typeof handoff.governingDocuments[doc] === 'string' && handoff.governingDocuments[doc].trim(), `governingDocuments must describe ${doc}`);
    // Every governingDocuments entry must name a file the one-time install
    // step actually installs (or that already exists in every adopter
    // repository, like AI-HANDOFF.json itself) - a governing document that
    // does not exist in the adopting repository is not something its own
    // AI agents could ever actually re-read.
    const installed = doc === 'AI-HANDOFF.json' || doc === 'AI-CONFLICTS.json' || doc === 'THE-CRUCIBLE-DESIGN-BRIEF.md' || workflow.includes(doc);
    assert.ok(installed, `${doc} is declared in governingDocuments but the connect workflow never installs it`);
  }
});

contract("bootstrap",'installed design brief matches the agent-boundaries rules and explains the one-time write',"templates/the-crucible-design-brief.md","Never modify anything installed to run The Crucible","modify installed files", read => {
  const brief = read(path.join(root, 'templates', 'the-crucible-design-brief.md'), 'utf8');
  assert.match(brief, /never modify anything installed to run The Crucible/i);
  assert.match(brief, /never self-repair/i);
  assert.match(brief, /not your bug/i);
  assert.match(brief, /connect-workflow\.yml/);
  assert.match(brief, /it is spent/i);
  const readme = read(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /connect-workflow\.yml/);
  assert.match(readme, /delete `\.github\/workflows\/connect-the-crucible\.yml`/);
});

contract("required-test",'engine changes test across supported operating systems before adoption',".github/workflows/self-test.yml","os: [ubuntu-latest, windows-2022, macos-latest]","os: [ubuntu-latest]", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'self-test.yml'), 'utf8');
  const codeql = read(path.join(root, '.github', 'workflows', 'codeql.yml'), 'utf8');
  assert.match(workflow, /push:\s*\n\s*branches: \[main, development\]/);
  assert.match(codeql, /push:\s*\n\s*branches: \[main, development\]/);
  assert.match(workflow, /os: \[ubuntu-latest, windows-2022, macos-latest\]/);
  assert.match(workflow, /node: \[20, 22, 24\]/);
  assert.match(workflow, /Enforce canonical task route on development pushes[\s\S]*github\.event_name == 'push' && github\.ref == 'refs\/heads\/development'[\s\S]*CRUCIBLE_BASE_SHA: \$\{\{ github\.event\.before \}\}[\s\S]*npm run route:verify-ci/);
  const active=workflow.split('\n').filter(line=>!/^\s*#/.test(line)).join('\n');
  assert.match(active, /run: node src\/testCadence\.js all[\s\S]*npm run validate[\s\S]*npm run audit:clutter[\s\S]*npm run audit:security[\s\S]*npm run precheck[\s\S]*npm run run/);
});

contract("custody-report",'GitHub hosts encrypted restart-safe R4-R8 proof without production authority',".github/workflows/hosted-learning-proof.yml","include-hidden-files: true","include-hidden-files: false", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'hosted-learning-proof.yml'), 'utf8');
  assert.match(workflow, /push:\s*\n\s*branches:\s*\n\s*- development/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/development'/);
  // State used to return through an actions/cache entry, which GitHub evicts after seven
  // untouched days - so R7 could never accumulate the prior promoted version it must supersede.
  // The restore path is now the previous run's own retained artifact, which is kept for 90 days
  // and written even by a failed run. These assertions are what stop that silently regressing:
  // the read-back has to exist, it has to be reachable (actions: read), and the dot-directory
  // the state lives in has to be retained explicitly rather than by the upload default.
  assert.match(workflow, /Restore retained learning state from the previous run/);
  assert.match(workflow, /actions\/runs\/\$id\/artifacts/);
  assert.match(workflow, /store\.envelope\.json/);
  assert.match(workflow, /^\s*actions: read$/m);
  assert.match(workflow, /include-hidden-files: true/);
  assert.doesNotMatch(workflow, /actions\/cache\/(restore|save)@/, 'the evictable cache must not come back as the restore path');
  assert.match(workflow, /CRUCIBLE_HOSTED_STORE_KEY: \$\{\{ secrets\.CRUCIBLE_HOSTED_STORE_KEY \}\}/);
  assert.match(workflow, /CRUCIBLE_VETTED_STATE_READ_KEY/);
  assert.match(workflow, /CRUCIBLE_VETTED_BUNDLE_KEY/);
  assert.match(workflow, /Crucible-Vetted-Learning-State\.git/);
  assert.doesNotMatch(workflow, /CRUCIBLE_LEARNING_STATE_DEPLOY_KEY|secrets\.CRUCIBLE_SOURCE_BUNDLE_KEY|Crucible-Learning-State\.git/);
  assert.match(workflow, /node src\/hostedLearningProof\.js/);
  assert.match(workflow, /gate-evidence\.json/, 'gate evidence travels with the retained state');
  assert.match(workflow, /retention-days: 90/);
  assert.doesNotMatch(workflow, /contents: write|pull-requests: write|issues: write/);
});

contract("custody-report",'daily Perplexity discovery retains a candidate-only holding queue without state-repository authority',".github/workflows/perplexity-research.yml","30 11 * * *","31 11 * * *", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'perplexity-research.yml'), 'utf8');
  assert.match(workflow, /cron: '30 11 \* \* \*'/);
  assert.match(workflow, /permissions:\s*\n\s*contents: read/);
  assert.match(workflow, /ref: development/);
  assert.match(workflow, /CRUCIBLE_PERPLEXITY_MAX_QUERIES: '50'/);
  assert.match(workflow, /PERPLEXITY_API_KEY: \$\{\{ secrets\.PERPLEXITY_API_KEY \}\}/);
  assert.match(workflow, /PERPLEXITY_MODEL: \$\{\{ secrets\.PERPLEXITY_MODEL \}\}/);
  assert.match(workflow, /actions\/cache\/restore@0057852bfaa89a56745cba8c7296529d2fc39830/);
  assert.match(workflow, /actions\/cache\/save@0057852bfaa89a56745cba8c7296529d2fc39830/);
  assert.match(workflow, /learning:perplexity-research-init/);
  assert.match(workflow, /learning:perplexity-research/);
  assert.match(workflow, /source-queue\.json/);
  assert.doesNotMatch(workflow, /Crucible-(Vetted-)?Learning-State|git\s+push|contents: write|pull-requests: write|issues: write/);
});

contract("custody-report",'GitHub authenticates retained raw ciphertext without publishing or replacing state',".github/workflows/hosted-source-bootstrap.yml","node src/hostedSourceBundle.js join","node src/hostedSourceBundle.js inspect", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'hosted-source-bootstrap.yml'), 'utf8');
  assert.match(workflow, /branches:\s*\n\s*- development/);
  assert.match(workflow, /CRUCIBLE_LEARNING_STATE_DEPLOY_KEY/);
  assert.match(workflow, /git clone --depth 1 git@github\.com:6076446993\/Crucible-Learning-State\.git/);
  assert.match(workflow, /github\.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl/);
  assert.match(workflow, /node src\/hostedSourceBundle\.js join/);
  assert.match(workflow, /node src\/hostedSourceBundle\.js join/);
  assert.match(workflow, /decrypted:false/);
  assert.match(workflow, /--keys CRUCIBLE_SOURCE_BUNDLE_KEY,CRUCIBLE_SOURCE_BUNDLE_KEY_PREVIOUS/);
  assert.match(workflow, /hostedSourceBundle\.js decrypt/);
  assert.doesNotMatch(workflow, /git .*push|key-manager|generate|hostedSourceBundle\.js encrypt/);
  const upload = workflow.slice(workflow.indexOf('name: Retain bounded ciphertext report only'));
  assert.doesNotMatch(upload, /authenticated\.tar\.gz|source-bundle\.enc/);
  assert.match(workflow, /Destroy runner ciphertext and credentials[\s\S]*if: always\(\)/);
  assert.doesNotMatch(workflow, /contents: write|pull-requests: write|issues: write/);
  assert.doesNotMatch(workflow, /CRUCIBLE_SOURCE_BOOTSTRAP_TOKEN|CRUCIBLE_SOURCE_BUNDLE_ASSET_API_URL/);
});

contract("custody-report",'hosted multi-repository integration remains manual and report-only',".github/workflows/multi-repository-integration.yml","workflow_dispatch:","schedule:", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'multi-repository-integration.yml'), 'utf8');
  assert.match(workflow, /^on:\s*\n\s*workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /\n\s*push:|\n\s*pull_request:|\n\s*schedule:/);
  assert.match(workflow, /contents: read/);
  assert.doesNotMatch(workflow, /contents: write|pull-requests: write|issues: write/);
  assert.match(workflow, /Multi-repository integration report/);
  assert.match(workflow, /hostedMultiRepositoryIntegration\.js/);
});

contract("recovery",'canonical source is refreshed every 15 minutes only after verification',".github/workflows/canonical-snapshot.yml","*/15 * * * *","*/30 * * * *", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'canonical-snapshot.yml'), 'utf8');
  assert.match(workflow, /cron: '\*\/15 \* \* \* \*'/);
  assert.match(workflow, /npm test[\s\S]*npm run validate[\s\S]*npm run audit:security/);
  assert.match(workflow, /git merge-base --is-ancestor/);
  assert.match(workflow, /git push origin "\$verified:refs\/heads\/crucible-canonical"/);
  assert.match(workflow, /git ls-remote --exit-code --refs origin refs\/heads\/crucible-canonical/);
  assert.doesNotMatch(workflow, /git push[^\n]*(?:--force|--force-with-lease)/);
});

contract("recovery",'recovery from the canonical snapshot requires a human to manually dispatch it with the exact failing SHA',".github/workflows/internal-recovery.yml","workflow_dispatch:","schedule:", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'internal-recovery.yml'), 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /\n\s*workflow_run:|\n\s*schedule:|\n\s*push:/);
  assert.match(workflow, /failed_sha:[\s\S]*required: true/);
  assert.match(workflow, /invisible self-repair/i);
  assert.match(workflow, /git read-tree --reset -u origin\/crucible-canonical/);
  assert.match(workflow, /git commit -m "Recover Crucible/);
  assert.match(workflow, /RECOVERY_BRANCH: crucible-recovery-/);
  assert.match(workflow, /refs\/heads\/\$RECOVERY_BRANCH/);
  assert.match(workflow, /--force-with-lease=refs\/heads\/main/);
  assert.doesNotMatch(workflow, /repository_dispatch|issues:|pull_request_target/);
});

contract("protected-branches",'a dedicated check blocks every locked monitoring PR, past and present, and no other',".github/workflows/block-pr-7.yml","\"7 9 11\"","\"7 9\"", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'block-pr-7.yml'), 'utf8');
  assert.match(workflow, /^on:\s*\n\s*push:\s*\n\s*branches: \[development\]\s*\n\s*pull_request:\s*$/m);
  assert.match(workflow, /permissions:\s*\n\s*contents: read/);
  assert.match(workflow, /LOCKED_PR_NUMBERS:\s*"7 9 11"/);
  assert.match(workflow, /must never be merged/i);
  assert.match(workflow, /Wait for the Crucible PR monitor aggregate gate/);
  const agents = read(path.join(root, 'AGENTS.md'), 'utf8');
  assert.match(agents, /never merged or closed, under any circumstances/i);
  assert.match(agents, /no technical backstop/i);
  assert.match(agents, /block-pr-7\.yml/);
  assert.match(agents, /required status check on\s+`main`/);
  assert.match(agents, /PR #9/);
  assert.match(agents, /PR #11/);
});

contract("protected-branches",'the monitoring branch syncs development content via distinct commits, never by reusing development\'s real commits',".github/workflows/sync-ci-monitor.yml","git checkout origin/development -- .","git merge origin/development", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'sync-ci-monitor.yml'), 'utf8');
  assert.match(workflow, /^on:\s*\n\s*push:\s*\n\s*branches: \[development\]\s*$/m);
  assert.match(workflow, /permissions:\s*\n\s*contents: write/);
  assert.match(workflow, /ref: ci-monitor/);
  assert.match(workflow, /git checkout origin\/development -- \./);
  assert.match(workflow, /git push origin HEAD:refs\/heads\/ci-monitor/);
  assert.match(workflow, /never change this workflow to merge, rebase, or/i);
  assert.match(workflow, /fast-forward ci-monitor from development directly/i);
  const agents = read(path.join(root, 'AGENTS.md'), 'utf8');
  assert.match(agents, /auto-merged and auto-closed by GitHub/);
  assert.match(agents, /never `development`'s actual commit\s*\n\s*objects/);
  assert.match(agents, /sync-ci-monitor\.yml/);
  assert.match(agents, /ci-monitor.*is an explicit exception to the no-new-branches rule/s);
});

contract("protected-branches",'the ci-monitor pull request is automatically reopened if closed without being merged',".github/workflows/guard-ci-monitor-pr.yml","types: [closed]","types: [opened]", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'guard-ci-monitor-pr.yml'), 'utf8');
  assert.match(workflow, /^on:\s*\n\s*pull_request:\s*\n\s*types: \[closed\]\s*$/m);
  assert.match(workflow, /permissions:\s*\n\s*contents: read\s*\n\s*pull-requests: write/);
  assert.match(workflow, /if: github\.event\.pull_request\.head\.ref == 'ci-monitor' && github\.event\.pull_request\.merged == false/);
  assert.match(workflow, /gh pr reopen "\$number" --repo "\$REPOSITORY"/);
  assert.match(workflow, /does NOT try to silently open a replacement/);
  const agents = read(path.join(root, 'AGENTS.md'), 'utf8');
  assert.match(agents, /guard-ci-monitor-pr\.yml.*reopens PR #11\s*\n\s*automatically/s);
  assert.match(agents, /invisible self-repair/);
  assert.match(agents, /Never deliberately close or merge PR #11 to "test"/);
});

contract("protected-branches",'release to main promotion is automated: opens or reuses a pull request, waits for every check, then merges',".github/workflows/promote-release.yml","gh pr checks \"$number\" --repo \"$REPOSITORY\" --watch","echo checks omitted", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'promote-release.yml'), 'utf8');
  assert.match(workflow, /^on:\s*\n\s*push:\s*\n\s*branches: \[release\]\s*$/m);
  assert.match(workflow, /permissions:\s*\n\s*contents: write\s*\n\s*pull-requests: write/);
  assert.match(workflow, /gh pr list --repo "\$REPOSITORY" --head release --base main/);
  assert.match(workflow, /gh pr create --repo "\$REPOSITORY" --head release --base main/);
  assert.match(workflow, /No commits between/);
  assert.match(workflow, /gh pr checks "\$number" --repo "\$REPOSITORY" --watch/);
  assert.match(workflow, /gh pr merge "\$number" --repo "\$REPOSITORY" --merge/);
  const agents = read(path.join(root, 'AGENTS.md'), 'utf8');
  assert.match(agents, /Never push directly to `main`, even with that explicit instruction/);
  assert.match(agents, /promote-release\.yml/);
  assert.match(agents, /release.*is an exception/s);
});

contract("governance",'GitHub checks every development change and main PR for a current DEVLOG handoff',".github/workflows/handoff-policy.yml","fetch-depth: 0","fetch-depth: 1", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'handoff-policy.yml'), 'utf8');
  assert.match(workflow, /name: AI handoff policy/);
  assert.match(workflow, /workflow_dispatch:[\s\S]*base_sha:[\s\S]*required: true/);
  assert.match(workflow, /push:\s*\n\s*branches: \[development, main\]/);
  assert.match(workflow, /pull_request:\s*\n\s*branches: \[main\]/);
  assert.match(workflow, /fetch-depth: 0/);
  assert.match(workflow, /HANDOFF_BASE_SHA:/);
  assert.match(workflow, /HANDOFF_HEAD_SHA:/);
  assert.match(workflow, /npm run audit:handoff/);
  assert.match(workflow, /takeover-ready AI development plan/);
  assert.match(workflow, /archive-pruned-devlog:/);
  assert.match(workflow, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/development'/);
  assert.match(workflow, /permissions:\s*\n\s*contents: write/);
  assert.match(workflow, /DEVLOG_BASE_SHA: \$\{\{ github\.event\.before \}\}/);
  assert.match(workflow, /DEVLOG_HEAD_SHA: \$\{\{ github\.sha \}\}/);
  assert.match(workflow, /node src\/devlogPruneArchive\.js/);
});

contract("governance",'governingDocuments must be rechecked at the start of every session, same or different agent, after any 10+ minute gap',"AGENTS.md","more than 10 minutes have passed","more than 30 minutes have passed", read => {
  const agents = read(path.join(root, 'AGENTS.md'), 'utf8');
  assert.match(agents, /Recheck `governingDocuments` at the start of every session/);
  assert.match(agents, /no matter which agent or tool is\s*\n\s*running it/);
  assert.match(agents, /more than 10 minutes have passed/);
  assert.match(agents, /even if it is the same agent continuing the\s*\n\s*same conversation/);
  assert.match(agents, /sessionPolicy\.lastActionAt/);
  const handoff = JSON.parse(read(path.join(root, 'AI-HANDOFF.json'), 'utf8'));
  assert.ok(handoff.sessionPolicy, 'AI-HANDOFF.json must have a top-level sessionPolicy object');
  assert.match(handoff.sessionPolicy.recheckGoverningDocuments, /more than 10 minutes/);
  assert.match(handoff.sessionPolicy.recheckGoverningDocuments, /even if it is the same agent/);
  assert.ok(!Number.isNaN(Date.parse(handoff.sessionPolicy.lastActionAt)), 'sessionPolicy.lastActionAt must be a parseable timestamp');
});

contract("governance",'DEVLOG.md is required to work as a chain of custody: dev-plan reference plus a command log archive capped at 10 sessions and 180 days',"AGENTS.md","`DEVLOG.md` is a chain of custody","DEVLOG is optional", read => {
  const { validateDevlogChainOfCustody, MAX_ARCHIVE_SESSIONS, MAX_ARCHIVE_AGE_DAYS } = require('../src/handoffPolicy');
  const agents = read(path.join(root, 'AGENTS.md'), 'utf8');
  assert.match(agents, /`DEVLOG\.md` is a chain of custody/);
  assert.match(agents, /Reference the dev\s*\n\s*plan instead of restating it/);
  assert.match(agents, /activePlan`:\s*`currentPrompt`/);
  assert.match(agents, /## Command log archive/);
  assert.match(agents, /capped at the 10 most recent sessions/);
  assert.match(agents, /180-day backup limit/);
  assert.match(agents, /started TIMESTAMP, finished TIMESTAMP, exit CODE/);
  assert.match(agents, /no\s*\n\s*more than 10 `### Session:` entries and none older than 180 days/);
  assert.match(agents, /validateDevlogChainOfCustody/);
  const devlog = read(path.join(root, 'DEVLOG.md'), 'utf8');
  const result = validateDevlogChainOfCustody(devlog);
  assert.equal(result.ok, true, result.message);
  const archiveSection = /^## Command log archive.*$/m.exec(devlog);
  assert.ok(archiveSection, 'DEVLOG.md must have a Command log archive section');
  const archiveBody = devlog.slice(archiveSection.index + archiveSection[0].length).split(/\n##\s/)[0];
  const sessionEntries = archiveBody.match(/^### Session: /gm) || [];
  assert.ok(sessionEntries.length >= 1, 'Command log archive must have at least one Session entry');
  assert.ok(sessionEntries.length <= MAX_ARCHIVE_SESSIONS, `Command log archive must hold at most ${MAX_ARCHIVE_SESSIONS} sessions (found ${sessionEntries.length})`);
  const newestEntry = archiveBody.split(/^### Session: /m)[1] || '';
  assert.match(newestEntry, /\bstart(?:ed)?\b[\s\S]*?\bfinish(?:ed)?\b/i);
  assert.equal(MAX_ARCHIVE_AGE_DAYS, 180);
  const handoff = JSON.parse(read(path.join(root, 'AI-HANDOFF.json'), 'utf8'));
  assert.equal(typeof handoff.activePlan.currentPrompt, 'string');
  assert.ok(handoff.activePlan.currentPrompt.trim().length > 0);
  assert.ok(['regular/default', 'work'].includes(handoff.activePlan.executionMode.mode));
  assert.equal(handoff.activePlan.executionMode.agent, handoff.activePlan.agent);
  assert.match(handoff.activePlan.executionMode.distinction, /agent/i);
  assert.match(handoff.activePlan.executionMode.distinction, /workflow/i);
  assert.ok(handoff.governingDocuments['src/handoffPolicy.js'], 'governingDocuments must reference src/handoffPolicy.js, the code that enforces the chain-of-custody requirement it just added');
  assert.match(handoff.governingDocuments['src/handoffPolicy.js'], /validateDevlogChainOfCustody/);
});

contract("governance",'AI conflict governance is unavoidable in the reusable workflow and monitored near real time',".github/workflows/the-crucible.yml","cli.js ai-conflicts","cli.js validate", read => {
  const reusable = read(path.join(root, '.github', 'workflows', 'the-crucible.yml'), 'utf8');
  const monitor = read(path.join(root, '.github', 'workflows', 'ai-conflict-governance.yml'), 'utf8');
  const adopter = read(path.join(root, 'templates', 'ai-conflict-monitor-workflow.yml'), 'utf8');
  assert.match(reusable, /name: AI conflict governance[\s\S]*cli\.js ai-conflicts/);
  assert.match(monitor, /fetch-depth: 0[\s\S]*cli\.js coordination/, 'the coordination gate must be able to read Archive:Devlog-Pruned after the current DEVLOG prunes a recorded claim');
  for (const workflow of [monitor, adopter]) {
    assert.match(workflow, /name: AI conflict governance/);
    assert.match(workflow, /push:/);
    assert.match(workflow, /pull_request:/);
    assert.match(workflow, /pull_request_review:/);
    assert.match(workflow, /issue_comment:/);
    assert.match(workflow, /cron: '\*\/5 \* \* \* \*'/);
    assert.match(workflow, /cancel-in-progress: true/);
    assert.match(workflow, /cli\.js ai-conflicts/);
    assert.doesNotMatch(workflow, /contents: write|git push/);
  }
});

contract("governance",'the pre-push hook is tracked as executable and runs the fast offline verification set',".githooks/pre-push","node src/taskRoutingCli.js verify-push","node src/taskRoutingCli.js classify", read => {
  const tracked = execFileSync('git', ['ls-files', '-s', '.githooks/pre-push'], { cwd: root, encoding: 'utf8' });
  assert.match(tracked, /^100755 /, 'the pre-push hook must be tracked with the executable bit (mode 100755), or Git silently skips it');
  const hook = read(path.join(root, '.githooks', 'pre-push'), 'utf8');
  assert.match(hook, /git rev-parse --local-env-vars/, 'the pre-push hook must isolate temporary-repository tests from the live push repository');
  assert.match(hook, /node src\/taskRoutingCli\.js verify-push --remote "\$1" --url "\$2"/);
  assert.ok(hook.indexOf('taskRoutingCli.js verify-push') < hook.indexOf('git rev-parse --local-env-vars'), 'routing must inspect the proposed refs before repository bindings are removed');
  assert.match(hook, /^#!\/bin\/sh/);
  for (const script of ['lint:workflows', 'docs:check', 'audit:clutter', 'audit:privacy', 'audit:security']) {
    assert.match(hook, new RegExp(`npm run ${script.replace(':', '\\:')}`));
  }
  assert.match(hook, /npm test/);
});

test('the clutter audit passes against this repository\'s own real, current tracked snapshot', t => {
  // `npm test` and `npm run audit:clutter` are separate commands - it's easy to run only
  // the former, see "196/196 pass," and ship a commit that never actually cleared the
  // latter (this exact gap let a duplicate-content finding reach a pushed commit once
  // already). Running the real audit against the real repo here, inside `npm test` itself,
  // closes that gap for any environment that runs the test suite at all.
  const config = loadConfig(root);
  const result = auditClutter(root, config);
  assert.deepEqual(result.findings, []);
  const fixture=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'crucible-clutter-control-'));
  t.after(()=>fs.rmSync(fixture,{recursive:true,force:true}));
  const git=args=>execFileSync('git',args,{cwd:fixture,stdio:'pipe'});
  git(['init','-q']);
  fs.writeFileSync(path.join(fixture,'proof-a.txt'),'first isolated evidence');
  git(['add','proof-a.txt']);
  const policy={clutter:{allow:[],allowDuplicateContent:false,blockTrackedIgnored:true}};
  const clean=auditClutter(fixture,policy);
  assert.deepEqual(clean.findings,[]);
  fs.writeFileSync(path.join(fixture,'proof-b.txt'),'first isolated evidence');
  git(['add','proof-b.txt']);
  const changed=auditClutter(fixture,policy);
  assert.equal(changed.findings.filter(f=>f.type==='duplicate tracked content').length,1);
  measureTestCase({t,testFile:'test/workflow.test.js',hypothesisId:'CLUTTER-REAL-TRACKED-INDEX',caseId:'duplicate-content',metric:'duplicate findings',unit:'count',operator:'eq',expected:0,observe:()=>result.findings.filter(f=>f.type==='duplicate tracked content').length,negativeControl:()=>changed.findings.filter(f=>f.type==='duplicate tracked content').length});
});

contract("required-test",'scheduled diagnostics run cadence tiers on a schedule without ever becoming a required check',".github/workflows/scheduled-diagnostics.yml","node src/testCadence.js \"${{ steps.tier.outputs.tier }}\"","node src/testCadence.js all", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'scheduled-diagnostics.yml'), 'utf8');
  assert.match(workflow, /^on:\s*\n\s*workflow_dispatch:/m);
  assert.match(workflow, /cron: '0 7 \* \* \*'/);
  assert.match(workflow, /cron: '0 8 \* \* 1'/);
  assert.match(workflow, /cron: '0 9 1 \* \*'/);
  assert.match(workflow, /permissions:\s*\n\s*contents: read/);
  assert.match(workflow, /node src\/testCadence\.js "\$\{\{ steps\.tier\.outputs\.tier \}\}"/);
  assert.doesNotMatch(workflow, /pull_request:|push:/);
});

contract("required-test",'the required Self-Test job runs an additive, non-blocking on-error diagnostic step on failure',".github/workflows/self-test.yml","continue-on-error: true","continue-on-error: false", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'self-test.yml'), 'utf8');
  assert.match(workflow, /if: failure\(\)\s*\n\s*continue-on-error: true\s*\n\s*run: node src\/testCadence\.js on-error self-test-failure/);
  // Required full proof and audits must be executable steps, not comments.
  const active=workflow.split('\n').filter(line=>!/^\s*#/.test(line)).join('\n');
  assert.match(active, /run: node src\/testCadence\.js all\r?\n/);
  assert.match(workflow, /- run: npm run validate\r?\n/);
  assert.match(workflow, /node src\/ciDiagnosticOrgan\.js capture-npm-ci/);
  assert.match(workflow, /node src\/ciDiagnosticOrgan\.js diagnose-local/);
  assert.match(workflow, /crucible-ci-diagnosis-/);
  assert.match(workflow, /os: \[ubuntu-latest, windows-2022, macos-latest\]/);
});

contract("policy-document",'the cadence registry itself is documented in AGENTS.md, including the no-invisible-self-repair boundary for on-error triggers',"AGENTS.md","On-error triggers may never fix or repair anything unattended","On-error triggers may fix anything", read => {
  const agents = read(path.join(root, 'AGENTS.md'), 'utf8');
  assert.match(agents, /## Test and audit cadence/);
  assert.match(agents, /src\/testCadence\.js/);
  assert.match(agents, /never\s+changes what the required Self-Test workflow runs\s+on every\s+push/i);
  assert.match(agents, /On-error triggers may never fix or repair anything unattended/i);
});

// Independent Oversight remains the only vetted-custody writer. The owner-authorized
// manual R8 and bounded SI publishers may retain raw ciphertext through a separate
// deploy key; GITHUB_TOKEN contents:read alone cannot enforce that SSH boundary.
contract("custody-report",'only owner-authorized manual publishers may push ciphertext to raw custody',".github/workflows/owner-file-intake.yml","request_sha256:","request_name:", read => {
  const workflowDir = path.join(root, '.github', 'workflows');
  const stateRepositories = /Crucible-Vetted-Learning-State|Crucible-Learning-State/;
  const offenders = [];
  for (const file of fs.readdirSync(workflowDir).filter((name) => /\.ya?ml$/i.test(name))) {
    const text = read(path.join(workflowDir, file), 'utf8');
    if (!stateRepositories.test(text)) continue;
    if (file === 'nexus-check-monitor.yml') {
      // Repository names in the installation scope grant observation, never custody.
      assert.match(text, /permission-checks: read/);
      assert.match(text, /permission-pull-requests: read/);
      assert.match(text, /permission-metadata: read/);
      assert.doesNotMatch(text, /permission-[a-z-]+: write|\bgit\s|STATE_DEPLOY_KEY|SOURCE_BUNDLE_KEY/);
      continue;
    }
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      if (/git\s+(?:-C\s+[^\n]+?\s+)?push\b/.test(line) && !['r8-executable-canary-publisher.yml', 'raw-custody-publisher.yml', 'owner-file-intake.yml'].includes(file)) offenders.push(`${file}:${index + 1}: ${line.trim()}`);
    }
    // Every state reference is cloned first; the two manual publishers are the
    // bounded exceptions that write regenerated ciphertext back to raw intake.
    const historicalReadOnlyAudits = new Set(['vetted-custody-redundancy.yml', 'vetted-history-metadata-audit.yml', 'vetted-version-content-comparison.yml']);
    if (historicalReadOnlyAudits.has(file)) {
      assert.match(text, /^permissions:\r?\n  contents: read\r?$/m);
      assert.doesNotMatch(text, /contents: write|git[^\n]*(?:push|filter-branch|filter-repo|\bgc\b)/);
      assert.match(text, /git clone (?:(?:--filter=blob:none|--filter=blob:limit=200k|--single-branch|--no-checkout|--depth(?:=| )[12]) )*git@github\.com:6076446993\/Crucible-Vetted-Learning-State\.git/, `${file} must clone only the named vetted repository for historical reads`);
    } else {
      assert.match(text, /git clone --depth 1 git@github\.com:6076446993\/Crucible-(Vetted-)?Learning-State\.git/, `${file} reaches a state repository other than by cloning it`);
    }
  }
  const intake = read(path.join(workflowDir, 'owner-file-intake.yml'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(intake, /workflow_dispatch:/);
  assert.doesNotMatch(intake.slice(0, intake.indexOf('permissions:')), /\bpush:|\bschedule:/);
  assert.match(intake, /^permissions:\n  contents: read\n/m);
  assert.match(intake, /github.ref == 'refs\/heads\/development'/);
  assert.match(intake, /request_sha256:/);
  assert.match(intake, /node src\/ownerFileTransport\.js prepare/);
  assert.match(intake, /Destroy runner plaintext and credentials[\s\S]*if: always\(\)[\s\S]*rm -rf/);
  assert.doesNotMatch(intake, /Crucible-Vetted-Learning-State|git[^\n]*push[^\n]*--force/);
  assert.deepEqual(offenders, [], `only designated manual publishers may push raw state ciphertext:\n${offenders.join('\n')}`);
  const publisher = read(path.join(workflowDir, 'r8-executable-canary-publisher.yml'), 'utf8').replace(/\r\n/g, '\n');
  const triggers = publisher.slice(publisher.indexOf('\non:'), publisher.indexOf('\npermissions:'));
  assert.match(triggers, /workflow_dispatch:/);
  assert.doesNotMatch(triggers, /\bpush:|\bschedule:/);
  assert.match(publisher, /^permissions:\n  contents: read\n/m);
  assert.match(publisher, /Crucible-Learning-State\.git/);
  assert.doesNotMatch(publisher, /Crucible-Vetted-Learning-State\.git/);
  assert.match(publisher, /CRUCIBLE_SOURCE_BUNDLE_KEY/);
  assert.match(publisher, /CRUCIBLE_R8_EXECUTABLE_CANARY_URL/);
  assert.match(publisher, /node src\/r8ExecutableCanaryPublisher\.js prepare/);
  assert.match(publisher, /Destroy runner plaintext and credentials[\s\S]*if: always\(\)[\s\S]*rm -rf/);
});

// The corpus reaches the proof under a read key and the plaintext does not outlive the job.
// Both are load-bearing for "the backlog cannot be drained here".
contract("custody-report",'the hosted proof reads the corpus under a read key and destroys the plaintext',".github/workflows/hosted-learning-proof.yml","Destroy runner plaintext","Retain runner plaintext", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'hosted-learning-proof.yml'), 'utf8');
  assert.match(workflow, /STATE_DEPLOY_KEY: \$\{\{ secrets\.CRUCIBLE_VETTED_STATE_READ_KEY \}\}/);
  assert.match(workflow, /Destroy runner plaintext[\s\S]*if: always\(\)[\s\S]*rm -rf/);
  assert.doesNotMatch(workflow, /git\s+push/);
});

// The one workflow that deliberately sends repository content to an external AI service. The
// owner authorized it on 2026-09-16 and the Selective Membrane mandate is what made that an
// owner decision rather than an agent's, so the properties that keep it inside the mandate are
// asserted here instead of only described in its comments. Whoever widens this has to delete an
// assertion to do it.
contract("custody-report",'the council consult egresses only on a human dispatch, sends only its input, and authorizes nothing',".github/workflows/council-consult.yml","authorizes no promotion","authorizes promotion", read => {
  const file = path.join(root, '.github', 'workflows', 'council-consult.yml');
  const workflow = read(file, 'utf8').replace(/\r\n/g, '\n');

  // Egress happens when a person asks and at no other time. The absence of an automatic trigger
  // is the offline hard stop; a schedule or a push trigger would make it continuous.
  const triggers = workflow.slice(workflow.indexOf('\non:'), workflow.indexOf('\npermissions:'));
  assert.match(triggers, /workflow_dispatch:/);
  assert.doesNotMatch(triggers, /\bschedule:/, 'a scheduled consult is continuous egress, not an authorized one');
  assert.doesNotMatch(triggers, /^\s{2}push:/m, 'a push-triggered consult egresses on every commit');

  // It may read the repository and nothing else, and it holds no credential but the provider key.
  assert.match(workflow, /^permissions:\n  contents: read\n/m);
  for (const forbidden of ['contents: write', 'packages:', 'id-token:', 'pull-requests: write']) {
    assert.ok(!workflow.includes(forbidden), `the consult job must not request ${forbidden}`);
  }
  for (const credential of ['CRUCIBLE_HOSTED_STORE_KEY', 'CRUCIBLE_VETTED_BUNDLE_KEY', 'CRUCIBLE_VETTED_STATE_READ_KEY']) {
    assert.ok(!workflow.includes(credential), `${credential} has no business in a job that talks to a provider`);
  }
  // The Crucible consults the free part of the council only, because it is the owner's expense.
  // coordinationCli enforces this regardless, so a paid key here would be refused rather than
  // billed - but it has no reason to be here either, and its absence is the cheaper guard.
  const { PAID_PROVIDER_IDS, PROVIDERS } = require('../src/aiProviderRegistry');
  for (const id of PAID_PROVIDER_IDS) {
    assert.ok(!workflow.includes(PROVIDERS[id].credentialEnv), `${PROVIDERS[id].credentialEnv} is billable and must not reach a Crucible job`);
  }
  assert.match(workflow, /NVIDIA_NIM_API_KEY: \$\{\{ secrets\.NVIDIA_NIM_API_KEY \}\}/, 'the free provider is the one it calls');

  // Nothing implicit leaves the repository: the prompt is the dispatch input, and the corpus,
  // the durable store and the vetted state repositories are not read into the request.
  // Through the environment, not interpolated into the script: an inline ${{ inputs.prompt }} is
  // substituted before bash parses the line, so free-form text could run as shell.
  assert.match(workflow, /CONSULT_PROMPT: \$\{\{ inputs\.prompt \}\}/);
  assert.match(workflow, /--prompt "\$CONSULT_PROMPT"/);
  assert.doesNotMatch(workflow, /--prompt "\$\{\{ inputs\.prompt \}\}"/, 'the prompt must not be interpolated into the shell');
  for (const source of ['Crucible-Vetted-Learning-State', 'Crucible-Learning-State', 'CRUCIBLE_HOSTED_BUNDLE_ROOT', 'source-queue.json', 'store.envelope.json']) {
    assert.ok(!workflow.includes(source), `a consult must not read ${source} into an outbound request`);
  }

  // The answer is advice. It is retained and printed, and written into no governed record.
  for (const sink of ['.hosted-learning-cache', 'governingDocuments/', 'hosted-learning-proof/']) {
    assert.ok(!workflow.includes(sink), `a consult answer must not be written into ${sink}`);
  }
  assert.match(workflow, /authorizes no promotion/);

  // A consult that failed closed must not leave the job green. Piping node into tee reports
  // tee's status, which is exactly how a CRU-0034 refusal would have read as success.
  assert.doesNotMatch(workflow, /coordinationCli\.js consult[\s\S]{0,200}\|\s*tee/, 'piping the consult into tee masks its exit status');
});

contract("governance",'Crucible PR monitor is PR-scoped and cannot self-block on its own check',".github/workflows/nexus-check-monitor.yml","permission-checks: read","permission-checks: write", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'nexus-check-monitor.yml'), 'utf8');
  assert.match(workflow, /name:\s+Crucible PR monitor/);
  assert.match(workflow, /group:\s+crucible-pr-monitor-\$\{\{ github\.event\.pull_request\.number \|\| github\.run_id \}\}/);
  assert.match(workflow, /GITHUB_TOKEN:\s+\$\{\{ github\.token \}\}/);
  assert.match(workflow, /CRUCIBLE_MONITOR_READ_TOKEN:\s+\$\{\{ steps\.monitor-token\.outputs\.token \|\| secrets\.CRUCIBLE_MONITOR_READ_TOKEN \|\| secrets\.NEXUS_MONITOR_READ_TOKEN \}\}/);
  assert.match(workflow, /actions\/create-github-app-token@bcd2ba49218906704ab6c1aa796996da409d3eb1/);
  const tokenStep = workflow.split('- name: Create read-only organization monitor token')[1].split('- name: Run Crucible PR monitor')[0];
  assert.match(tokenStep, /owner: '6076446993'/);
  for (const permission of ['checks', 'pull-requests', 'metadata']) assert.match(tokenStep, new RegExp(`permission-${permission}: read`));
  assert.doesNotMatch(tokenStep, /permission-[a-z-]+: write|skip-token-revoke: true/);
  const grantedRepositories = tokenStep.split('repositories: |')[1].split('permission-checks:')[0].trim().split(/\r?\n/).map((line) => line.trim()).sort();
  const monitoredRepositories = JSON.parse(read(path.join(root, 'governingDocuments', 'crucible-monitored-repositories.json'), 'utf8')).repositories.filter((repo) => repo.enabled).map((repo) => repo.name.split('/')[1]).sort();
  assert.deepEqual(grantedRepositories, monitoredRepositories);
  assert.match(workflow, /CRUCIBLE_MONITOR_WAIT_FOR_CHECKS_MS: '600000'/);
  assert.doesNotMatch(workflow, /^\s{2}push:/m);
  assert.match(workflow, /uses:\s+actions\/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02/);
});

contract("governance",'the key manager may share the monitor App installation without sharing monitor authority',".github/workflows/source-bundle-key-manager.yml","CRUCIBLE_KEY_MANAGER_APP_ID || vars.CRUCIBLE_MONITOR_APP_CLIENT_ID","CRUCIBLE_KEY_MANAGER_APP_ID", read => {
  const keyManager = read(path.join(root, '.github', 'workflows', 'source-bundle-key-manager.yml'), 'utf8');
  const monitor = read(path.join(root, '.github', 'workflows', 'nexus-check-monitor.yml'), 'utf8');
  assert.match(keyManager, /CRUCIBLE_KEY_MANAGER_APP_ID \|\| vars\.CRUCIBLE_MONITOR_APP_CLIENT_ID/);
  assert.match(keyManager, /CRUCIBLE_KEY_MANAGER_PRIVATE_KEY \|\| secrets\.CRUCIBLE_MONITOR_APP_PRIVATE_KEY/);
  assert.match(keyManager, /permissions:\s*\n  contents: write/);
  assert.doesNotMatch(keyManager, /CRUCIBLE_MONITOR_READ_TOKEN|NEXUS_MONITOR_READ_TOKEN/);
  assert.match(monitor, /permission-checks: read/);
  assert.doesNotMatch(monitor, /permission-[a-z-]+: write/);
});


contract("protected-branches",'the required block gate delegates to the PR monitor without recursion',".github/workflows/block-pr-7.yml","Wait for the Crucible PR monitor aggregate gate","Skip the monitor", read => {
  const workflow = read(path.join(root,'.github','workflows','block-pr-7.yml'),'utf8');
  assert.match(workflow,/checks: read/);
  assert.match(workflow,/Wait for the Crucible PR monitor aggregate gate/);
  assert.match(workflow,/Monitor all Crucible-monitored PRs/);
  assert.match(workflow,/github\.event\.pull_request\.head\.sha/);
});


contract("recovery",'auto-repair learning is bound to the organization repository and remains candidate-only',".github/workflows/auto-repair-learning.yml","learning:queue-prevention","learning:skip-prevention", read => {
  const workflow = read(path.join(root, '.github', 'workflows', 'auto-repair-learning.yml'), 'utf8');
  assert.match(workflow, /repository\.full_name == '6076446993\/The-Crucible'/);
  assert.doesNotMatch(workflow, /repository\.full_name == 'jonathanblunt1214-lgtm\/The-Crucible'/);
  assert.match(workflow, /learning:queue-prevention/);
  assert.match(workflow, /promotionAuthorized:\s*false/);
  assert.match(workflow, /Repair observations are learned evidence only/);
});


contract("required-test",'scheduled cadence installs locked dependencies before executing compiler-backed tests',".github/workflows/scheduled-diagnostics.yml","run: npm ci","run: npm install", read => {
  const workflow = read(path.join(root, '.github/workflows/scheduled-diagnostics.yml'), 'utf8');
  assert.match(workflow, /run: npm ci[\s\S]*name: Run Orchestrator-owned scheduled category cadence/);
});

test('injection lifecycle verifier rejects each missing protection and proves terminal shutdown',t=>{
  const os=require('node:os');const {verifyInjectionMonitor,MANIFEST_PATH}=require('../src/injectionMonitor');
  const {measureTestCase}=require('../src/testLifecycle');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'crucible-injection-fixture-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,MANIFEST_PATH);fs.mkdirSync(path.dirname(file),{recursive:true});
  const now=Date.parse('2026-12-28T12:00:00Z'),expected={CRUCIBLE_INJECTION_TARGET_REPOSITORY:'fixture/repository',CRUCIBLE_INJECTION_DEVELOPMENT_BRANCH:'development'};
  const valid={injectionLifecycle:{status:'active',startedAt:'2026-12-28T11:00:00Z',expiresAt:'2026-12-28T13:00:00Z',authorizationId:'fixture-only'},monitoringLink:{state:'monitoring',mechanismType:'fixture',mechanismIdentity:'fixture-mechanism',activationProof:'fixture-proof',targetRepository:'fixture/repository',developmentBranch:'development',allowedWorkflowOrCheckScope:['fixture-check'],secretValueStored:false},activation:{monitoringMechanismVerified:true,monitorEvidenceRetrievalVerified:true,monitorRepairCapabilityVerified:true},secretValueStorageForbidden:true,injectionCredential:{enabled:false}};
  const flags=['evidenceRetrievalVerified','repairCapabilityVerified','autonomousRepairRequiredWhenAuthorized','automaticRepairAndRetestWhenAuthorized','statusUpdatesDoNotSatisfyRepairObligation','deduplicateByUnderlyingDefect','developmentFirstRepairRequired','directProductionMutationForbidden','nonInjectionUseForbidden','disableWhenNoActiveInjection'];
  for(const k of flags)valid.monitoringLink[k]=true;
  const inspect=m=>{fs.writeFileSync(file,JSON.stringify(m));return verifyInjectionMonitor(dir,expected,now);};
  assert.equal(verifyInjectionMonitor(dir,expected,now).skipped,true);
  fs.writeFileSync(file,'{');assert.equal(verifyInjectionMonitor(dir,expected,now).ok,false);
  const changes=[...flags.map(k=>[k,m=>m.monitoringLink[k]=false]),
    ['expired',m=>m.injectionLifecycle.expiresAt='2026-12-28T11:59:00Z'],
    ['future',m=>m.injectionLifecycle.startedAt='2026-12-28T12:01:00Z'],
    ['wrong-target',m=>m.monitoringLink.targetRepository='fixture/other'],
    ['wrong-branch',m=>m.monitoringLink.developmentBranch='main'],
    ['scope-empty',m=>m.monitoringLink.allowedWorkflowOrCheckScope=[]],
    ['missing-auth',m=>m.injectionLifecycle.authorizationId='unknown'],
    ['secret-storage',m=>m.monitoringLink.secretValueStored=true],
    ['capability-missing',m=>m.activation.monitorRepairCapabilityVerified=false],
    ['monitor-disabled',m=>m.monitoringLink.state='disabled'],
    ['overlong',m=>m.injectionLifecycle.expiresAt='2026-12-30T13:00:00Z']];
  for(const [caseId,change] of changes)measureTestCase({t,testFile:'test/workflow.test.js',hypothesisId:'INJECTION-MONITOR-GOVERNANCE',caseId,metric:'validation findings',unit:'count',operator:'eq',expected:0,observe:()=>inspect(valid).findings.length,negativeControl:()=>{const m=structuredClone(valid);change(m);return inspect(m).findings.length}});
  const terminal=structuredClone(valid);terminal.injectionLifecycle.status='completed';terminal.monitoringLink.state='disabled';
  measureTestCase({t,testFile:'test/workflow.test.js',hypothesisId:'INJECTION-MONITOR-GOVERNANCE',caseId:'terminal-disabled',metric:'validation findings',unit:'count',operator:'eq',expected:0,observe:()=>inspect(terminal).findings.length,negativeControl:()=>inspect({...terminal,injectionCredential:{enabled:true}}).findings.length});
});

// Distinct source and policy contracts grouped by the boundary they protect.
// Each mutation is observed by the exact same original assertion function.
for(const group of [...new Set(contracts.map(c=>c.group))])test('controlled workflow and policy contracts: '+group,t=>{
  for(const [index,entry] of contracts.filter(c=>c.group===group).entries())measureTestCase({
    t,testFile:'test/workflow.test.js',hypothesisId:'WORKFLOW-STATIC-CONTROLLED-'+group,
    caseId:group+'-'+index,metric:'static contract accepted',unit:'count',operator:'eq',expected:1,
    observe:()=>checkContract(entry,false),negativeControl:()=>checkContract(entry,true),
  });
});

test('native internal failure evidence queues original incident candidate before any bounded repair', async t=>{
  const {measureTestCase}=require('../src/testLifecycle');
  const vm=require('node:vm');
  const workflow=fs.readFileSync(path.join(root,'.github','workflows','auto-repair-learning.yml'),'utf8');
  assert.match(workflow,/  queue:[\s\S]*?permissions:\n      contents: read\n      actions: read/);
  assert.match(workflow,/Retain the native repair queue receipt before any repair[\s\S]*?  repair:\n    needs: queue/);
  assert.match(workflow,/needs\.queue\.outputs\.existing_recipe_eligible == 'true'/);
  const embedded=workflow.split("<<'NATIVE_QUEUE'\n")[1].split('\n          NATIVE_QUEUE')[0].split('\n').map(l=>l.slice(10)).join('\n');
  const mod={exports:{}};vm.runInNewContext(embedded,{module:mod,require,process,console,Date,Set,Number,String,JSON,Error,Array,Buffer});
  const {queueRecords,ingestOrBlock}=mod.exports;
  const repo={id:1344890806,full_name:'6076446993/The-Crucible'};
  const run={id:53173197790,run_attempt:1,workflow_id:347003382,name:'GitHub-hosted durable learning proof',repository:repo,head_repository:repo,head_branch:'development',head_sha:'e8b5238bf5b86037ff2ea151a44e49afd1cca292',event:'workflow_dispatch',status:'completed',conclusion:'failure',updated_at:'2027-01-01T17:27:36Z'};
  const job={id:164659819275,run_id:run.id,run_attempt:1,head_sha:run.head_sha,status:'completed',name:'Verify recovery eligibility before accessing proof custody',conclusion:'failure',completed_at:run.updated_at,steps:[{number:3,name:'Fail closed before restoring state or accessing credentials',conclusion:'failure'}]};
  const at='2027-01-01T17:32:36Z',q=queueRecords(run,[job],at);
  measureTestCase({t,testFile:'test/workflow.test.js',hypothesisId:'NATIVE-QUEUE-BEFORE-REPAIR',caseId:'executed-failure',metric:'verified queue record count',unit:'count',operator:'eq',expected:1,
    observe:()=>q.records.length,negativeControl:()=>queueRecords({...run,conclusion:'success'},[{...job,conclusion:'success',steps:[]}],at).records.length});
  const rec=q.records[0];assert.equal(rec.jobId,String(job.id));assert.equal(rec.stepNumber,3);assert.equal(rec.detectionSeconds,300);assert.equal(rec.detectedWithin15m,true);assert.equal(rec.mutationAuthorized,false);assert.equal(q.existingRecipeEligible,false);
  assert.equal(queueRecords(run,[job],at).records[0].occurrence,rec.occurrence);
  assert.notEqual(queueRecords({...run,run_attempt:2},[{...job,run_attempt:2}],at).records[0].occurrence,rec.occurrence);
  assert.notEqual(queueRecords({...run,head_sha:'b'.repeat(40)},[{...job,head_sha:'b'.repeat(40)}],at).records[0].id,rec.id);
  assert.equal(queueRecords({...run,conclusion:'success'},[job],at).healthy,false);
  const parent=queueRecords({...run,name:'Dispatch learning schedules',conclusion:'success'},[],at);assert.equal(parent.healthy,false);assert.equal(parent.childEvidenceRequired,true);
  assert.throws(()=>queueRecords({...run,head_repository:{id:1}},[job],at));
  assert.throws(()=>queueRecords(run,[{...job,run_id:1}],at));
  assert.equal(queueRecords({...run,name:'The Crucible Self-Test',event:'push'},[job],at).existingRecipeEligible,true);
  assert.equal(queueRecords({...run,name:'The Crucible Self-Test',event:'pull_request',head_branch:'repair/example'},[job],at).existingRecipeEligible,false);
  const blocked=await ingestOrBlock({workflow_run:run},async()=>({ok:false,status:403}),()=>at);
  assert.equal(blocked.records[0].state,'BLOCKED_EVIDENCE');assert.equal(blocked.existingRecipeEligible,false);
  assert.equal(queueRecords(run,[job],'2027-01-01T18:20:00Z').records[0].detectedWithin15m,false);
  for(const patch of [{run_attempt:2},{head_sha:'1'.repeat(40)},{status:'in_progress'}])assert.throws(()=>queueRecords(run,[{...job,...patch}],at));
  for(const conclusion of ['neutral','skipped',null])assert.equal(queueRecords({...run,conclusion},[],at).records[0].state,'UNCERTAIN_OUTCOME');
  assert.match(workflow,/Read back the exact queue artifact[\s\S]*?Verify publication and measure durable queue latency[\s\S]*?  repair:\n    needs: queue/);
});

test('SI pilot preflight emits held or unverified evidence without normal queue initialization', async t=>{
  const vm=require('node:vm');
  const workflow=fs.readFileSync(path.join(root,'.github/workflows/si-gate-sandbox.yml'),'utf8');
  const pilot=workflow.slice(workflow.indexOf('  si-real-retrieval-pilot:'));
  const embedded=pilot.split("<<'POLICY'\n")[1].split('\n          POLICY')[0].split('\n').map(l=>l.slice(10)).join('\n');
  const repo='6076446993/The-Crucible',sha='a'.repeat(40),env={GITHUB_REPOSITORY:repo,GITHUB_REPOSITORY_ID:'1344890806',GITHUB_REF:'refs/heads/development',GITHUB_SHA:sha,GITHUB_RUN_ID:'53183148149',GITHUB_OUTPUT:'/fixture/output',GH_TOKEN:'fixture'};
  const normal={schemaVersion:1,repository:repo,branch:'development',mode:'normal',independentRecoveryAccepted:true,normalWorkResumptionAuthorized:true};
  const ref={ref:'refs/heads/development',object:{type:'commit',sha}};
  const normalSteps=pilot.split(/^      - /m).filter(s=>/^uses: actions\/setup-node|^if: steps\.pilot-policy[\s\S]*?run: npm ci|^name: (?:Initialize disposable SI queue|Retrieve the real SI source|Extract bounded SI candidate|Summarize candidate-only pilot)/.test(s));
  assert.equal(normalSteps.length,6);
  assert.ok(normalSteps.every(s=>s.includes("if: steps.pilot-policy.outputs.eligible == 'true'")));
  assert.match(pilot,/Retain metadata-only SI pilot evidence\n        if: always\(\)/);
  const execute=async({policy=normal,head=ref,environment=env,checkout=sha,ok=true,readError=false}={})=>{
    const writes=[],outputs=[];let requests=0,report;
    const mockFs={mkdirSync:p=>writes.push(p),writeFileSync:(p,v)=>{writes.push(p);report=JSON.parse(v);},appendFileSync:(p,v)=>outputs.push(v),readFileSync:()=>{if(readError)throw Error('missing policy');return JSON.stringify(policy);}};
    const context={require:n=>n==='node:fs'?mockFs:{execFileSync:()=>checkout},process:{env:environment,exitCode:0},fetch:async()=>{requests++;return {ok,json:async()=>head};},console:{log:()=>{},error:()=>{}}};
    await vm.runInNewContext(embedded,context);
    return {report,writes,outputs,requests,exit:context.process.exitCode,normalActions:outputs.includes('eligible=true\n')?normalSteps.length:0};
  };
  const good=await execute();
  assert.equal(good.report.status,'ELIGIBLE');assert.equal(good.normalActions,6);assert.equal(good.exit,0);
  for(const [caseId,input,status] of [
    ['exact-hold',{policy:{...normal,mode:'recovery-only',independentRecoveryAccepted:false,normalWorkResumptionAuthorized:false}},'HELD'],
    ['no-independent',{policy:{...normal,independentRecoveryAccepted:false}},'HELD'],
    ['no-owner',{policy:{...normal,normalWorkResumptionAuthorized:false}},'HELD'],
    ['unknown-mode',{policy:{...normal,mode:'unknown'}},'UNVERIFIED'],
    ['bad-schema',{policy:{...normal,schemaVersion:2}},'UNVERIFIED'],
    ['bad-repo',{environment:{...env,GITHUB_REPOSITORY_ID:'1'}},'UNVERIFIED'],
    ['stale-checkout',{checkout:'b'.repeat(40)},'UNVERIFIED'],
    ['moving-head',{head:{...ref,object:{type:'commit',sha:'b'.repeat(40)}}},'UNVERIFIED'],
    ['ref-unavailable',{ok:false},'UNVERIFIED'],
    ['policy-unavailable',{readError:true},'UNVERIFIED'],
  ]){
    const denied=await execute(input);
    assert.equal(denied.report.status,status);
    assert.equal(denied.exit,status==='HELD'?0:1);
    assert.equal(denied.report.proofStageSatisfied,false);assert.equal(denied.report.promotionAuthorized,false);
    assert.equal(denied.report.eligible,false);assert.deepEqual(denied.writes,['.si-pilot-report','.si-pilot-report/preflight.json']);
    measureTestCase({t,testFile:'test/workflow.test.js',hypothesisId:'SI-PILOT-RECOVERY-BOUNDARY',caseId,metric:'normal action eligibility before initialization',unit:'count',operator:'eq',expected:1,observe:()=>Number(denied.normalActions===0&&denied.outputs[0]==='eligible=false\n'),negativeControl:()=>Number(good.normalActions===0)});
  }
});
