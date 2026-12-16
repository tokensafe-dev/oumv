#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUMV_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  let backendRoot = path.resolve(OUMV_ROOT, '..', 'tokensafe-backend');
  let oumvOnly = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--backend-root' && i + 1 < argv.length) {
      backendRoot = path.resolve(argv[++i]);
    } else if (arg === '--oumv-only') {
      oumvOnly = true;
    } else if (arg === '-h' || arg === '--help') {
      console.log('Usage: node scripts/check_fixture_version.mjs [--backend-root <dir>] [--oumv-only]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { backendRoot, oumvOnly };
}

function main() {
  const { backendRoot, oumvOnly } = parseArgs(process.argv.slice(2));
  const errorsDoc = JSON.parse(fs.readFileSync(path.join(OUMV_ROOT, 'schemas', 'errors.json'), 'utf8'));
  const vectorsDoc = JSON.parse(fs.readFileSync(path.join(OUMV_ROOT, 'fixtures', 'path-origin-vectors.json'), 'utf8'));
  const regVer = Number(errorsDoc.registryVersion);
  const vecVer = Number(vectorsDoc.vectorVersion);
  if (!Number.isInteger(regVer) || regVer <= 0) {
    throw new Error(`Invalid registryVersion in schemas/errors.json: ${errorsDoc.registryVersion}`);
  }
  if (!Number.isInteger(vecVer) || vecVer <= 0) {
    throw new Error(`Invalid vectorVersion in fixtures/path-origin-vectors.json: ${vectorsDoc.vectorVersion}`);
  }

  const tsErrors = fs.readFileSync(path.join(OUMV_ROOT, 'packages', 'protocol', 'src', 'errors.ts'), 'utf8');
  if (!tsErrors.includes(`registryVersion ${regVer}`)) {
    throw new Error(`packages/protocol/src/errors.ts drifted from registryVersion ${regVer}`);
  }

  if (oumvOnly) {
    console.log(`OK (oumv-only): registryVersion=${regVer}, vectorVersion=${vecVer}`);
    return;
  }

  execFileSync(
    process.execPath,
    [path.join(__dirname, 'gen-protocol-artifacts.mjs'), '--target', 'all', '--backend-root', backendRoot, '--check'],
    { stdio: 'inherit' }
  );
  console.log(`OK: all 6 language protocol artifacts match registryVersion=${regVer}, vectorVersion=${vecVer}`);
}

main();
