'use strict';

const fs = require('node:fs');
const path = require('node:path');

const STATES = Object.freeze(['active', 'challenged', 'reduced-cadence', 'archived', 'superseded', 'obsolete']);
const EVOLUTION_KIND = 'test-evolution-candidate';
const crypto = require('node:crypto');

function text(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must be non-empty text.`);
  return value.trim();
}
function iso(value, label) {
  text(value, label);
  if (!Number.isFinite(Date.parse(value))) throw new Error(`${label} must be an ISO timestamp.`);
}

function validateEntry(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('test lifecycle entry must be an object.');
  const state = text(value.state, 'state');
  if (!STATES.includes(state)) throw new Error(`test lifecycle state must be one of: ${STATES.join(', ')}.`);
  const entry = {
    test: text(value.test, 'test'),
    state,
    hypothesisId: text(value.hypothesisId, 'hypothesisId'),
    successorHypothesisId: value.successorHypothesisId ? text(value.successorHypothesisId, 'successorHypothesisId') : null,
    evidence: Array.isArray(value.evidence) ? value.evidence.map((item) => text(item, 'evidence item')) : [],
    reason: text(value.reason, 'reason'),
    reviewedAt: value.reviewedAt,
  };
  iso(entry.reviewedAt, 'reviewedAt');
  if ((state === 'superseded' || state === 'obsolete') && !entry.successorHypothesisId && !entry.evidence.length) throw new Error('superseded/obsolete tests require a successor hypothesis or explicit evidence.');
  return Object.freeze(entry);
}

function readTestLifecycle(file) {
  if (!file || !fs.existsSync(file)) return { schemaVersion:1, tests:[] };
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (value.schemaVersion !== 1 || !Array.isArray(value.tests)) throw new Error('test lifecycle registry is invalid.');
  const tests = value.tests.map(validateEntry);
  if (new Set(tests.map(entry => entry.test)).size !== tests.length) throw new Error('Duplicate test lifecycle entries are forbidden.');
  return { schemaVersion:1, tests };
}

function executableTests(tests, { registryFile = path.join('governingDocuments', 'test-lifecycle.json'), includeHistorical = false } = {}) {
  const registry = readTestLifecycle(registryFile);
  const byTest = new Map(registry.tests.map((entry) => [entry.test, entry]));
  const selected = [], skipped = [], challenged = [];
  for (const test of tests) {
    const lifecycle = byTest.get(test);
    if (!lifecycle || lifecycle.state === 'active') selected.push(test);
    else if (lifecycle.state === 'challenged') { selected.push(test); challenged.push(lifecycle); }
    else if (lifecycle.state === 'reduced-cadence' && !includeHistorical) skipped.push(lifecycle);
    else if (includeHistorical) selected.push(test);
    else skipped.push(lifecycle);
  }
  return { selected, skipped, challenged };
}

function marginalUtilityAssessment({ test, uniqueFailures = 0, uniqueBoundaries = 0, uniquePlatforms = 0, historicalRegressions = 0, overlapRatio = 0, executionMs = 0, storageBytes = 0, flakyRate = 0 }) {
  text(test, 'test');
  const values = { uniqueFailures, uniqueBoundaries, uniquePlatforms, historicalRegressions, overlapRatio, executionMs, storageBytes, flakyRate };
  for (const [label, value] of Object.entries(values)) if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error(`${label} must be a non-negative finite number.`);
  if (overlapRatio > 1 || flakyRate > 1) throw new Error('overlapRatio and flakyRate must be between 0 and 1.');
  const uniqueProtection = uniqueFailures + uniqueBoundaries + uniquePlatforms + historicalRegressions;
  return Object.freeze({ test, ...values, uniqueProtection, redundant: uniqueProtection === 0 && overlapRatio === 1 });
}

function proposeTestDisposition({ entry, assessment, preservedCoverage, reason, reviewedAt = new Date().toISOString() }) {
  const current = validateEntry(entry); iso(reviewedAt, 'reviewedAt'); text(reason, 'reason');
  if (typeof preservedCoverage !== 'boolean') throw new Error('preservedCoverage must be explicit.');
  if (!assessment || assessment.test !== current.test) throw new Error('marginal utility assessment must match the test.');
  if (!preservedCoverage) return Object.freeze({ proposedState:'active', reason:'Coverage would be lost; keep active.', current, assessment });
  if (assessment.uniqueProtection > 0) return Object.freeze({ proposedState:'active', reason:'Unique protection remains; keep active.', current, assessment });
  if (assessment.overlapRatio < 1) return Object.freeze({ proposedState:'reduced-cadence', reason, current, assessment, reviewedAt });
  return Object.freeze({ proposedState:'archived', reason, current, assessment, reviewedAt });
}

function reactivateFromEvidence({ entry, evidence, reason, reviewedAt = new Date().toISOString() }) {
  const current = validateEntry(entry); text(evidence, 'evidence'); text(reason, 'reason'); iso(reviewedAt, 'reviewedAt');
  if (!['archived','reduced-cadence','superseded','obsolete'].includes(current.state)) throw new Error('reactivation applies only to non-routine tests.');
  return validateEntry({ ...current, state:'challenged', evidence:[...current.evidence, evidence], reason, reviewedAt });
}

function stableSha(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function testEvolutionCandidate({ projectId, test, hypothesisId, successorHypothesisId, currentCoverage, proposedCoverage, currentCost, proposedCost, evidenceOutcomeIds, claimBoundary, observedAt = new Date().toISOString() }) {
  text(projectId, 'projectId'); text(test, 'test'); text(hypothesisId, 'hypothesisId'); text(successorHypothesisId, 'successorHypothesisId'); text(claimBoundary, 'claimBoundary'); iso(observedAt, 'observedAt');
  for (const [label, value] of Object.entries({ currentCoverage, proposedCoverage, currentCost, proposedCost })) if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error(`${label} must be a non-negative finite number.`);
  if (!Array.isArray(evidenceOutcomeIds) || evidenceOutcomeIds.length < 2 ||
      evidenceOutcomeIds.some(id => typeof id !== 'string' || !id.trim() || id !== id.trim()) ||
      new Set(evidenceOutcomeIds).size !== evidenceOutcomeIds.length)
    throw new Error('test evolution requires at least two distinct, non-empty canonical outcome evidence ids.');
  // This is a shape/uniqueness gate only. The existing independent scientific
  // verifier must authenticate each actual outcome and its experiment boundary.
  if (proposedCoverage < currentCoverage) throw new Error('test evolution cannot reduce measured coverage within the declared boundary.');
  if (proposedCoverage === currentCoverage && proposedCost >= currentCost) throw new Error('test evolution must improve coverage or reduce execution cost without reducing coverage.');
  const evidence = { test, hypothesisId, successorHypothesisId, currentCoverage, proposedCoverage, currentCost, proposedCost, evidenceOutcomeIds:[...new Set(evidenceOutcomeIds)].sort(), claimBoundary };
  return Object.freeze({
    schemaVersion:1,
    id:`test-evolution-candidate-${stableSha(evidence)}`,
    projectId,
    claim:`Within ${claimBoundary}, successor ${successorHypothesisId} preserves or improves measured coverage (${currentCoverage} -> ${proposedCoverage}) while test execution cost changes from ${currentCost} to ${proposedCost}.`,
    claimBoundary,
    generalizationBoundary:'A test may be superseded only after the successor is scientifically verified within this exact boundary. Failed or incomplete replacement proof leaves the existing test active.',
    kind:EVOLUTION_KIND,
    provenance:{
      sourceType:'adaptive-test-outcome-analysis', sourceId:`test-evolution:${stableSha(evidence)}`, retrievedAt:observedAt,
      author:'the-crucible-adaptive-testing', license:'project-private-test-evidence', contentSha256:stableSha(evidence), lifecycleStage:'test-evolution-candidate',
    },
    createdAt:observedAt,
  });
}

function transitionFromVerifiedEvolution({ current, verifiedRecord, reviewedAt = new Date().toISOString() }) {
  const entry = validateEntry(current);
  if (!verifiedRecord || verifiedRecord.state !== 'verified' || verifiedRecord.candidate?.kind !== EVOLUTION_KIND) throw new Error('test lifecycle evolution requires a scientifically verified test-evolution candidate.');
  if (verifiedRecord.proof?.experimentBoundary !== verifiedRecord.candidate.claimBoundary) throw new Error('verified test evolution proof exceeds its declared boundary.');
  return validateEntry({
    ...entry, state:'superseded', successorHypothesisId:verifiedRecord.candidate.id,
    evidence:[...entry.evidence, `verified:${verifiedRecord.candidate.id}`],
    reason:`Scientifically verified successor: ${verifiedRecord.candidate.claim}`, reviewedAt,
  });
}

module.exports = { STATES, EVOLUTION_KIND, validateEntry, readTestLifecycle, executableTests, marginalUtilityAssessment, proposeTestDisposition, reactivateFromEvidence, testEvolutionCandidate, transitionFromVerifiedEvolution };


// Read-only maintenance inventory. Missing review evidence is a gap, never permission
// to retire a test. Exact duplicates are review candidates, not coverage equivalence.
function lifecycleAudit({root = process.cwd(), now = Date.now(), maxAgeDays = 30} = {}) {
  const files = fs.readdirSync(path.join(root,'test')).filter(f => f.endsWith('.test.js')).sort().map(f => `test/${f}`);
  const registry = readTestLifecycle(path.join(root,'governingDocuments','test-lifecycle.json'));
  const byTest = new Map(registry.tests.map(entry => [entry.test,entry]));
  const groups = new Map();
  for (const file of files) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');
    groups.set(hash,[...(groups.get(hash)||[]),file]);
  }
  return {schemaVersion:1,testFiles:files.length,registryPresent:fs.existsSync(path.join(root,'governingDocuments','test-lifecycle.json')),
    unreviewed:files.filter(file => !byTest.has(file)),
    staleReviews:registry.tests.filter(entry => now-Date.parse(entry.reviewedAt)>maxAgeDays*86400000).map(entry=>entry.test),
    missingTests:registry.tests.filter(entry=>!files.includes(entry.test)).map(entry=>entry.test),
    exactDuplicateCandidates:[...groups.values()].filter(group=>group.length>1),
    retirementAuthorized:false};
}
module.exports.lifecycleAudit = lifecycleAudit;
if (require.main === module) console.log(JSON.stringify(lifecycleAudit(), null, 2));
