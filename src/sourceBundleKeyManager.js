'use strict';

// Non-secret key lifecycle guard. Secret values remain in the runner secret
// store; this module only compares their length and SHA-256 fingerprint with
// checked-in rotation metadata before any custody operation starts.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_REGISTRY = path.join(__dirname, '..', 'governingDocuments', 'source-bundle-key-registry.json');
const FAMILIES = {
  raw: { current: 'CRUCIBLE_SOURCE_BUNDLE_KEY', previous: 'CRUCIBLE_SOURCE_BUNDLE_KEY_PREVIOUS', registry: 'raw-intake' },
  vetted: { current: 'CRUCIBLE_VETTED_BUNDLE_KEY', previous: 'CRUCIBLE_VETTED_BUNDLE_KEY_PREVIOUS', registry: 'oversight-vetted' },
};

function readRegistry(file = DEFAULT_REGISTRY) {
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!value || value.schemaVersion !== 1 || !value.families) throw new Error('Key registry is invalid: expected schemaVersion 1 and families.');
  return value;
}

function decodeKey(value, name) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') throw new Error(`${name} must be a base64 string.`);
  // GitHub's secret-file route may retain an outer newline, but arbitrary
  // characters silently ignored by Buffer.from(base64) are never acceptable.
  const encoded = value.trim();
  if (!/^[A-Za-z0-9+/]{43}=$/.test(encoded)) throw new Error(`${name} is not canonical base64 for a 32-byte key.`);
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) {
    throw new Error(`${name} must be a canonical base64-encoded 32-byte key.`);
  }
  return key;
}

function fingerprint(key) { return crypto.createHash('sha256').update(key).digest('hex'); }

// Keep current-generation preflight compatible, but never equate it with
// historical custody. Reuse the automation manager's REQUIRED_ convention.
function validId(id) {
  return typeof id === 'string' && id.trim() === id && id.length > 0 &&
    !/^REQUIRED_/i.test(id);
}

function inspect(familyName, env = process.env, registryFile = DEFAULT_REGISTRY) {
  const family = FAMILIES[familyName];
  if (!family) throw new Error(`Unknown key family: ${familyName}.`);
  const registry = readRegistry(registryFile);
  const metadata = registry.families[family.registry];
  if (!metadata || !metadata.current || !validId(metadata.current.id) || !/^[a-f0-9]{64}$/.test(metadata.current.sha256)) {
    throw new Error(`Key registry entry ${family.registry} is incomplete; record a non-secret key id and SHA-256 fingerprint before use.`);
  }
  const current = decodeKey(env[family.current], family.current);
  if (!current) throw new Error(`${family.current} is missing; custody is blocked before decrypt/re-encrypt.`);
  const currentFingerprint = fingerprint(current);
  if (currentFingerprint !== metadata.current.sha256) {
    throw new Error(`${family.current} fingerprint does not match registered key id ${metadata.current.id}; update rotation metadata through the governed process.`);
  }
  const previous = decodeKey(env[family.previous], family.previous);
  if (metadata.previous && (!validId(metadata.previous.id) ||
      !/^[a-f0-9]{64}$/.test(metadata.previous.sha256 || ''))) {
    throw new Error(`Key registry previous-generation metadata for ${family.registry} is incomplete.`);
  }
  if (previous && !metadata.previous) {
    throw new Error(`${family.previous} has no registered previous key identity; historical custody cannot be trusted.`);
  }
  if (previous && fingerprint(previous) !== metadata.previous.sha256) {
    throw new Error(`${family.previous} fingerprint does not match registered previous key id ${metadata.previous.id}.`);
  }
  if (metadata.previous && (metadata.previous.id === metadata.current.id ||
      metadata.previous.sha256 === metadata.current.sha256)) {
    throw new Error(`Key registry previous-generation metadata for ${family.registry} aliases the current generation.`);
  }
  return {
    family: family.registry, currentKeyId: metadata.current.id, currentFingerprint,
    previousConfigured: Boolean(previous),
    previousGenerationStatus: previous ? 'MATCHED' : metadata.previous ? 'MISSING' : 'UNREGISTERED',
    // Local key equality cannot verify complete history, escrow or independent restoration.
    historicalCustodyVerified: false
  };
}

function inspectPreviousGeneration(familyName, env = process.env, registryFile = DEFAULT_REGISTRY) {
  const result = inspect(familyName, env, registryFile);
  if (result.previousGenerationStatus !== 'MATCHED') {
    throw new Error(`Previous generation is ${result.previousGenerationStatus}; historical custody is blocked pending authorized reconciliation.`);
  }
  return result;
}

function main(argv = process.argv.slice(2)) {
  if (!['preflight', 'preflight-previous'].includes(argv[0]) || !argv[1]) throw new Error('Usage: sourceBundleKeyManager.js <preflight|preflight-previous> <raw|vetted> [registry-path]');
  const check = argv[0] === 'preflight-previous' ? inspectPreviousGeneration : inspect;
  const result = check(argv[1], process.env, argv[2] ? path.resolve(argv[2]) : DEFAULT_REGISTRY);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

module.exports = { FAMILIES, readRegistry, decodeKey, fingerprint, inspect, inspectPreviousGeneration };
if (require.main === module) {
  try { main(); } catch (error) { console.error(`KEY_PREFLIGHT_FAILED: ${error.message}`); process.exitCode = 1; }
}
