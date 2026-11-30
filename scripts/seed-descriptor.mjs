#!/usr/bin/env node
/**
 * Seeds and verifies the §9.2 discovery registry for a certification run.
 *
 * The conformance `discoveryCases` family asserts that a server adapter wrote
 * `~/.tokensafe/runtimes/<sha256(realpath(workspace))[:16]>.json`, preserved the
 * other profile's entry and used mode 0600. A backend certificate therefore needs
 * a frontend entry to exist *before* the server starts; this script writes it
 * (and, after the server stops, proves the backend removed only its own entry).
 *
 * Usage:
 *   node scripts/seed-descriptor.mjs --workspace <dir> [--home <dir>]
 *        [--profile frontend|backend] [--name <name>] [--url <url>]
 *   node scripts/seed-descriptor.mjs --workspace <dir> [--home <dir>] --check-cleanup
 */
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
let workspace = '';
let home = process.env.TOKENSAFE_HOME || join(homedir(), '.tokensafe');
let profile = 'frontend';
let name = 'conformance-frontend';
let url = 'http://127.0.0.1:1/__oumv/rpc';
let checkCleanup = false;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  const next = () => {
    const value = args[++i];
    if (value === undefined) fail(`missing value for ${arg}`);
    return value;
  };
  switch (arg) {
    case '--workspace':
      workspace = next();
      break;
    case '--home':
      home = next();
      break;
    case '--profile':
      profile = next();
      break;
    case '--name':
      name = next();
      break;
    case '--url':
      url = next();
      break;
    case '--check-cleanup':
      checkCleanup = true;
      break;
    case '--help':
    case '-h':
      console.log('usage: seed-descriptor.mjs --workspace <dir> [--home <dir>] [--profile frontend|backend] [--name <name>] [--url <url>] [--check-cleanup]');
      process.exit(0);
      break;
    default:
      fail(`unknown argument ${arg}`);
  }
}

if (!workspace) fail('--workspace is required');
if (profile !== 'frontend' && profile !== 'backend') fail('--profile must be frontend or backend');

let root;
try {
  root = realpathSync(resolve(workspace));
} catch (err) {
  fail(`workspace is not resolvable: ${err.message}`);
}
const digest = createHash('sha256').update(root, 'utf8').digest('hex').slice(0, 16);
const path = join(home, 'runtimes', `${digest}.json`);

if (checkCleanup) {
  let registry;
  try {
    registry = JSON.parse(readFileSync(path, 'utf-8'));
  } catch (err) {
    fail(`registry ${path} is unreadable after shutdown: ${err.message}`);
  }
  if (!registry[profile]) fail(`the seeded ${profile} entry was removed by the runtime`);
  const other = profile === 'frontend' ? 'backend' : 'frontend';
  if (registry[other]) fail(`the runtime did not remove its own ${other} entry on shutdown`);
  console.log(`✓ registry cleanup: ${profile} preserved, ${other} removed`);
  process.exit(0);
}

mkdirSync(dirname(path), { recursive: true });
let registry = {};
try {
  registry = JSON.parse(readFileSync(path, 'utf-8')) || {};
} catch {
  registry = {};
}
registry.workspaceRoot = root;
registry[profile] = {
  type: profile,
  name,
  version: '0.0.0-conformance',
  url,
  capabilities: { observeLevels: ['L0'], transports: ['http'] },
};
registry.updatedAt = Date.now();
writeFileSync(path, JSON.stringify(registry, null, 2) + '\n', { mode: 0o600 });
chmodSync(path, 0o600);
try {
  const mode = statSync(path).mode & 0o777;
  if (mode !== 0o600) fail(`registry mode is 0o${mode.toString(8)}, expected 0600`);
} catch (err) {
  fail(`cannot stat ${path}: ${err.message}`);
}
console.log(`✓ seeded ${profile} entry at ${path}`);
