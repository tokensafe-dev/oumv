#!/usr/bin/env node
/**
 * Profile-completeness gate: every capability a profile *can* have must either be
 * claimed by the adapter manifest or waived with a written reason.
 *
 * `check_adapter_capabilities.mjs` proves that a claim is evidence (a PASSED case in
 * that adapter's own certificate). This gate closes the other half of the honesty
 * question: an adapter that silently lacks an applicable capability is not "Level 3
 * and done", it is incomplete — and an adapter whose waiver has gone stale is
 * advertising less than it proves.
 *
 * Applicability is a property of the profile, not of an adapter:
 *   - universal   — every adapter must have it;
 *   - backend     — meaningless for a browser runtime (no database connection);
 *   - bridge      — §7.4: advertised only while a live page is attached through a
 *                   browser bridge, so only a runtime that mounts one can claim it.
 *
 * Usage: node scripts/check_profile_completeness.mjs [--json]
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const ADAPTERS_DIR = join(ROOT, 'adapters');
const WAIVERS = join(ROOT, 'scripts', 'profile-waivers.json');

/** Capabilities every profile can serve. */
const UNIVERSAL = [
  'observe.pulse',
  'observe.surface',
  'observe.contract',
  'observe.source',
  'observe.traces',
  'understand.impact',
  'understand.causality',
  'mutate.source',
  'mutate.multiFile',
  'mutate.preview',
  'mutate.inlineVerify',
  'verify.behavior',
  'verify.build',
  'sessions.ttlSeconds',
  'sessions.cancel',
  'sessions.idempotency',
  'sessions.rateLimit',
  'index.symbols',
  'deployment.read_only',
];

/** Backend-profile capabilities: a browser runtime has no database to reach. */
const BACKEND_ONLY = ['observeQuery.readOnly', 'verify.sandboxRollback'];

/** §7.4 bridge capabilities: only a runtime that mounts a bridge can serve them. */
const BRIDGE_ONLY = ['mutate.ephemeralDispatch', 'verify.surfaceDiff'];

const manifests = readdirSync(ADAPTERS_DIR)
  .filter((name) => name.endsWith('.json'))
  .map((name) => ({ file: name, ...JSON.parse(readFileSync(join(ADAPTERS_DIR, name), 'utf-8')) }));

const waiverFile = JSON.parse(readFileSync(WAIVERS, 'utf-8'));
const waivers = new Map();
for (const group of waiverFile.waivers ?? []) {
  if (!group.reason || typeof group.reason !== 'string' || group.reason.length < 20) {
    throw new Error(`waiver for ${group.capability} has no usable reason`);
  }
  for (const adapter of group.adapters ?? []) {
    waivers.set(`${adapter}\u0000${group.capability}`, group.reason);
  }
}

const known = new Set(manifests.map((manifest) => manifest.identity.id));
const knownCapabilities = new Set([...UNIVERSAL, ...BACKEND_ONLY, ...BRIDGE_ONLY]);
const problems = [];
let applicable = 0;
let waived = 0;
let claimed = 0;

for (const manifest of manifests) {
  const adapter = manifest.identity.id;
  const profiles = manifest.profiles ?? [];
  const isBackend = profiles.includes('backend');
  const claims = new Set((manifest.capabilities ?? []).map((capability) => capability.name));

  const required = new Set(UNIVERSAL);
  if (isBackend) BACKEND_ONLY.forEach((capability) => required.add(capability));
  BRIDGE_ONLY.forEach((capability) => required.add(capability));

  for (const capability of required) {
    applicable += 1;
    const key = `${adapter}\u0000${capability}`;
    if (claims.has(capability)) {
      claimed += 1;
      if (waivers.has(key)) {
        problems.push(`${adapter}: ${capability} is claimed but also waived — delete the stale waiver`);
      }
      continue;
    }
    if (waivers.has(key)) {
      waived += 1;
      continue;
    }
    problems.push(`${adapter}: ${capability} is applicable but neither claimed nor waived`);
  }
}

for (const [key, reason] of waivers) {
  const [adapter, capability] = key.split('\u0000');
  if (!known.has(adapter)) {
    problems.push(`waiver names an unknown adapter ${adapter} (${capability}) — ${reason.slice(0, 40)}…`);
  }
  if (!knownCapabilities.has(capability)) {
    problems.push(`waiver names an unknown capability ${capability} on ${adapter}`);
  }
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ applicable, claimed, waived, problems }, null, 2));
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`✗ ${problem}`);
  console.error(`\n${problems.length} profile-completeness problem(s)`);
  process.exit(1);
}

console.log(
  `Profile-complete: ${claimed} claimed + ${waived} waived with reasons = ${applicable} applicable slots ` +
    `across ${manifests.length} manifests, 0 unaccounted`
);
