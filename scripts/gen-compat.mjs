#!/usr/bin/env node
/**
 * Generates compatibility.json (spec §11): the one-table answer to "which
 * standard release ships which wire version, document revision and fixture
 * set". CI runs `--check` so the checked-in file can never drift from the
 * package versions in the repo.
 *
 * Usage: node scripts/gen-compat.mjs [--check]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJSON = (p) => JSON.parse(readFileSync(join(root, p), 'utf-8'));

const rootPkg = readJSON('package.json');
const oumvPkg = readJSON('packages/oumv/package.json');
const protocolPkg = readJSON('packages/protocol/package.json');
const schemaPkg = readJSON('packages/schema/package.json');
const conformancePkg = readJSON('packages/conformance/package.json');
const fixtures = readJSON('fixtures/conformance-cases.json');
const errors = readJSON('schemas/errors.json');

/** Release history (append the next release on top; keep past rows frozen). */
const REVISIONS = [
  {
    release: 'v1.14.0',
    date: '2026-11-29',
    specRevision: 'v1.17-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 19,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.13.1',
    date: '2026-11-29',
    specRevision: 'v1.16-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 19,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.13.0',
    date: '2026-11-29',
    specRevision: 'v1.16-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 19,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.12.0',
    date: '2026-11-28',
    specRevision: 'v1.15-canonical',
    wireProtocolVersion: '1.7.0',
    fixtureVersion: 18,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.11.2',
    date: '2026-11-28',
    specRevision: 'v1.14-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 17,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.11.1',
    date: '2026-11-28',
    specRevision: 'v1.14-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 17,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.11.0',
    date: '2026-11-28',
    specRevision: 'v1.14-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 17,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.10.0',
    date: '2026-11-28',
    specRevision: 'v1.14-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 17,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.9.0',
    date: '2026-11-28',
    specRevision: 'v1.13-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 17,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.8.0',
    date: '2026-11-28',
    specRevision: 'v1.12-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 15,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.7.0',
    date: '2026-11-28',
    specRevision: 'v1.11-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 14,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.6.0',
    date: '2026-11-28',
    specRevision: 'v1.11-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 14,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.5.7',
    date: '2026-11-28',
    specRevision: 'v1.10-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 13,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.5.6',
    date: '2026-11-28',
    specRevision: 'v1.10-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 13,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.5.5',
    date: '2026-11-28',
    specRevision: 'v1.10-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 13,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.5.4',
    date: '2026-11-28',
    specRevision: 'v1.10-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 13,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.5.3',
    date: '2026-11-27',
    specRevision: 'v1.9-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 12,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.5.0',
    date: '2026-11-27',
    specRevision: 'v1.9-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 11,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  { release: 'v1.4.0', date: '2026-11-27', specRevision: 'v1.8-canonical', wireProtocolVersion: '1.5.0', fixtureVersion: 10, packages: { 'tokensafe-oumv': '1.4.0' } },
  { release: 'v1.3.0', date: '2026-11-27', specRevision: 'v1.7-canonical', wireProtocolVersion: '1.4.0', fixtureVersion: 9, packages: { 'tokensafe-oumv': '1.3.0' } },
  { release: 'v1.2.0', date: '2026-11-27', specRevision: 'v1.6-canonical', wireProtocolVersion: '1.3.0', fixtureVersion: 7, packages: { 'tokensafe-oumv': '1.2.0' } },
  { release: 'v1.1.0', date: '2026-11-26', specRevision: 'v1.5-canonical', wireProtocolVersion: '1.2.0', fixtureVersion: 6, packages: { 'tokensafe-oumv': '1.1.0' } },
  { release: 'v1.0.0', date: '2026-11-26', specRevision: 'v1.4-canonical', wireProtocolVersion: '1.1.0', fixtureVersion: 4, packages: { 'tokensafe-oumv': '1.0.0' } },
];

const [current, ...previous] = REVISIONS;
const currentRow = {
  ...current,
  rootPackageVersion: rootPkg.version,
  fixtureVersionOnDisk: fixtures.fixtureVersion,
  protocolVersionOnDisk: fixtures.protocolVersion,
};

const generated = {
  $comment: 'Generated by scripts/gen-compat.mjs — do not edit by hand. CI checks this file against the package versions on disk (spec §11).',
  current: currentRow,
  previous,
};

if (process.argv.includes('--check')) {
  const onDisk = JSON.parse(readFileSync('compatibility.json', 'utf-8'));
  const stale =
    JSON.stringify(onDisk.current) !== JSON.stringify(generated.current) ||
    JSON.stringify(onDisk.previous ?? []) !== JSON.stringify(generated.previous);
  if (stale) {
    console.error('compatibility.json is stale: run `node scripts/gen-compat.mjs`');
    process.exit(1);
  }
  console.log('compatibility.json is up to date.');
} else {
  writeFileSync(join(root, 'compatibility.json'), JSON.stringify(generated, null, 2) + '\n');
  console.log(`Wrote compatibility.json (current ${currentRow.release}, wire ${currentRow.wireProtocolVersion}, fixtures ${currentRow.fixtureVersion}).`);
}
