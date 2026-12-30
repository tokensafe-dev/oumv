#!/usr/bin/env node
/**
 * Generates compatibility.json (spec §11): the one-table answer to "which
 * standard release ships which wire version, document revision, fixture set
 * and package versions". Only the newest row reads the versions from disk;
 * every past row carries frozen literals, because a historical row that read
 * the live package.json rewrote history — v1.12.0 claimed to ship
 * tokensafe-oumv 1.14.0. CI runs `--check` so the file cannot drift.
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
const runtimeCorePkg = readJSON('packages/runtime-core/package.json');
const protocolPkg = readJSON('packages/protocol/package.json');
const schemaPkg = readJSON('packages/schema/package.json');
const conformancePkg = readJSON('packages/conformance/package.json');
const fixtures = readJSON('fixtures/conformance-cases.json');
const errors = readJSON('schemas/errors.json');

/** Release history (append the next release on top; keep past rows frozen). */
const REVISIONS = [
  {
    release: 'v1.21.5',
    date: '2026-12-30',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: fixtures.fixtureVersion,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': oumvPkg.version,
      '@oumv/runtime-core': runtimeCorePkg.version,
      '@oumv/protocol': protocolPkg.version,
      '@oumv/schema': schemaPkg.version,
      '@oumv/conformance': conformancePkg.version,
    },
  },
  {
    release: 'v1.21.4',
    date: '2026-12-30',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.21.4',
      '@oumv/runtime-core': '0.1.0',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.21.3',
    date: '2026-12-30',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.21.3',
      '@oumv/runtime-core': '0.1.0',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.21.2',
    date: '2026-12-26',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.21.2',
      '@oumv/runtime-core': '0.1.0',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.21.1',
    date: '2026-12-24',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.21.1',
      '@oumv/runtime-core': '0.1.0',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.21.0',
    date: '2026-12-23',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.21.0',
      '@oumv/runtime-core': '0.1.0',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.20.1',
    date: '2026-12-20',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.20.1',
      '@oumv/runtime-core': '0.1.0',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.20.0',
    date: '2026-12-18',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.20.0',
      '@oumv/runtime-core': '0.1.0',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.19.1',
    date: '2026-12-16',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.19.1',
      '@oumv/runtime-core': '0.1.0',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.19.0',
    date: '2026-12-16',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.19.0',
      '@oumv/runtime-core': '0.1.0',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.18.3',
    date: '2026-12-15',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.18.3',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.18.2',
    date: '2026-12-14',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.18.2',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.18.1',
    date: '2026-12-13',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.18.1',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.18.0',
    date: '2026-12-12',
    specRevision: 'v1.40-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 33,
    errorRegistryVersion: 5,
    packages: {
      'tokensafe-oumv': '1.18.0',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.17',
    date: '2026-12-03',
    specRevision: 'v1.37-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 32,
    errorRegistryVersion: 4,
    packages: {
      'tokensafe-oumv': '1.17.17',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.15',
    date: '2026-12-02',
    specRevision: 'v1.36-canonical',
    wireProtocolVersion: '1.11.0',
    fixtureVersion: 30,
    errorRegistryVersion: 4,
    packages: {
      'tokensafe-oumv': '1.17.15',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.14',
    date: '2026-12-02',
    specRevision: 'v1.35-canonical',
    wireProtocolVersion: '1.10.0',
    fixtureVersion: 29,
    errorRegistryVersion: 3,
    packages: {
      'tokensafe-oumv': '1.17.14',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.13',
    date: '2026-12-02',
    specRevision: 'v1.34-canonical',
    wireProtocolVersion: '1.10.0',
    fixtureVersion: 29,
    errorRegistryVersion: 3,
    packages: {
      'tokensafe-oumv': '1.17.13',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.12',
    date: '2026-12-02',
    specRevision: 'v1.33-canonical',
    wireProtocolVersion: '1.9.0',
    fixtureVersion: 28,
    errorRegistryVersion: 3,
    packages: {
      'tokensafe-oumv': '1.17.12',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.11',
    date: '2026-12-02',
    specRevision: 'v1.32-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 28,
    errorRegistryVersion: 3,
    packages: {
      'tokensafe-oumv': '1.17.11',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.10',
    date: '2026-12-02',
    specRevision: 'v1.31-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 27,
    errorRegistryVersion: 3,
    packages: {
      'tokensafe-oumv': '1.17.10',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.9',
    date: '2026-12-02',
    specRevision: 'v1.30-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 26,
    errorRegistryVersion: 3,
    packages: {
      'tokensafe-oumv': '1.17.9',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.8',
    date: '2026-12-02',
    specRevision: 'v1.29-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 25,
    errorRegistryVersion: 3,
    packages: {
      'tokensafe-oumv': '1.17.8',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.7',
    date: '2026-12-02',
    specRevision: 'v1.29-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 25,
    errorRegistryVersion: 3,
    packages: {
      'tokensafe-oumv': '1.17.7',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.6',
    date: '2026-12-02',
    specRevision: 'v1.28-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 25,
    errorRegistryVersion: 3,
    packages: {
      'tokensafe-oumv': '1.17.6',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.5',
    date: '2026-12-02',
    specRevision: 'v1.27-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 24,
    errorRegistryVersion: 3,
    packages: {
      'tokensafe-oumv': '1.17.5',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.4',
    date: '2026-12-01',
    specRevision: 'v1.26-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 23,
    errorRegistryVersion: 3,
    packages: {
      'tokensafe-oumv': '1.17.4',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.3',
    date: '2026-12-01',
    specRevision: 'v1.25-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 23,
    errorRegistryVersion: 3,
    packages: {
      'tokensafe-oumv': '1.17.3',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.2',
    date: '2026-12-01',
    specRevision: 'v1.24-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 23,
    errorRegistryVersion: 2,
    packages: {
      'tokensafe-oumv': '1.17.2',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.1',
    date: '2026-12-01',
    specRevision: 'v1.23-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 23,
    errorRegistryVersion: 2,
    packages: {
      'tokensafe-oumv': '1.17.1',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.17.0',
    date: '2026-12-01',
    specRevision: 'v1.22-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 23,
    errorRegistryVersion: 2,
    packages: {
      'tokensafe-oumv': '1.17.0',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.16.0',
    date: '2026-12-01',
    specRevision: 'v1.21-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 22,
    errorRegistryVersion: 2,
    packages: {
      'tokensafe-oumv': '1.16.0',
      '@oumv/protocol': '0.4.0',
      '@oumv/schema': '0.4.0',
      '@oumv/conformance': '0.4.0',
    },
  },
  {
    release: 'v1.15.0',
    date: '2026-11-30',
    specRevision: 'v1.20-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 22,
    errorRegistryVersion: 2,
    packages: {
      'tokensafe-oumv': '1.15.0',
      '@oumv/protocol': '0.3.3',
      '@oumv/schema': '0.3.4',
      '@oumv/conformance': '0.3.1',
    },
  },
  {
    release: 'v1.14.1',
    date: '2026-11-30',
    specRevision: 'v1.17-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 19,
    errorRegistryVersion: errors.registryVersion,
    packages: {
      'tokensafe-oumv': '1.14.1',
      '@oumv/protocol': '0.3.3',
      '@oumv/schema': '0.3.4',
      '@oumv/conformance': '0.3.1',
    },
  },
  {
    release: 'v1.14.0',
    date: '2026-11-29',
    specRevision: 'v1.17-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 19,
    errorRegistryVersion: 2,
    packages: {
      'tokensafe-oumv': '1.14.0',
      '@oumv/protocol': '0.3.3',
      '@oumv/schema': '0.3.4',
      '@oumv/conformance': '0.3.1',
    },
  },
  {
    release: 'v1.13.1',
    date: '2026-11-29',
    specRevision: 'v1.16-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 19,
    errorRegistryVersion: 2,
    packages: {
      'tokensafe-oumv': '1.13.1',
      '@oumv/protocol': '0.3.3',
      '@oumv/schema': '0.3.4',
      '@oumv/conformance': '0.3.1',
    },
  },
  {
    release: 'v1.13.0',
    date: '2026-11-29',
    specRevision: 'v1.16-canonical',
    wireProtocolVersion: '1.8.0',
    fixtureVersion: 19,
    errorRegistryVersion: 2,
    packages: {
      'tokensafe-oumv': '1.13.0',
      '@oumv/protocol': '0.3.3',
      '@oumv/schema': '0.3.4',
      '@oumv/conformance': '0.3.1',
    },
  },
  {
    release: 'v1.12.0',
    date: '2026-11-28',
    specRevision: 'v1.15-canonical',
    wireProtocolVersion: '1.7.0',
    fixtureVersion: 18,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.12.0',
      '@oumv/protocol': '0.3.2',
      '@oumv/schema': '0.3.3',
      '@oumv/conformance': '0.3.0',
    },
  },
  {
    release: 'v1.11.2',
    date: '2026-11-28',
    specRevision: 'v1.14-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 17,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.11.2',
      '@oumv/protocol': '0.3.2',
      '@oumv/schema': '0.3.3',
      '@oumv/conformance': '0.3.0',
    },
  },
  {
    release: 'v1.11.1',
    date: '2026-11-28',
    specRevision: 'v1.14-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 17,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.11.1',
      '@oumv/protocol': '0.3.2',
      '@oumv/schema': '0.3.3',
      '@oumv/conformance': '0.3.0',
    },
  },
  {
    release: 'v1.11.0',
    date: '2026-11-28',
    specRevision: 'v1.14-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 17,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.11.0',
      '@oumv/protocol': '0.3.2',
      '@oumv/schema': '0.3.3',
      '@oumv/conformance': '0.3.0',
    },
  },
  {
    release: 'v1.10.0',
    date: '2026-11-28',
    specRevision: 'v1.14-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 17,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.10.0',
      '@oumv/protocol': '0.3.2',
      '@oumv/schema': '0.3.3',
      '@oumv/conformance': '0.3.0',
    },
  },
  {
    release: 'v1.9.0',
    date: '2026-11-28',
    specRevision: 'v1.13-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 17,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.9.0',
      '@oumv/protocol': '0.3.2',
      '@oumv/schema': '0.3.3',
      '@oumv/conformance': '0.3.0',
    },
  },
  {
    release: 'v1.8.0',
    date: '2026-11-28',
    specRevision: 'v1.12-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 15,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.8.0',
      '@oumv/protocol': '0.3.2',
      '@oumv/schema': '0.3.3',
      '@oumv/conformance': '0.3.0',
    },
  },
  {
    release: 'v1.7.0',
    date: '2026-11-28',
    specRevision: 'v1.11-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 14,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.7.0',
      '@oumv/protocol': '0.3.2',
      '@oumv/schema': '0.3.3',
      '@oumv/conformance': '0.3.0',
    },
  },
  {
    release: 'v1.6.0',
    date: '2026-11-28',
    specRevision: 'v1.11-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 14,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.6.0',
      '@oumv/protocol': '0.3.2',
      '@oumv/schema': '0.3.3',
      '@oumv/conformance': '0.3.0',
    },
  },
  {
    release: 'v1.5.7',
    date: '2026-11-28',
    specRevision: 'v1.10-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 13,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.5.7',
      '@oumv/protocol': '0.3.1',
      '@oumv/schema': '0.3.2',
      '@oumv/conformance': '0.2.3',
    },
  },
  {
    release: 'v1.5.6',
    date: '2026-11-28',
    specRevision: 'v1.10-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 13,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.5.6',
      '@oumv/protocol': '0.3.1',
      '@oumv/schema': '0.3.2',
      '@oumv/conformance': '0.2.3',
    },
  },
  {
    release: 'v1.5.5',
    date: '2026-11-28',
    specRevision: 'v1.10-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 13,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.5.5',
      '@oumv/protocol': '0.3.1',
      '@oumv/schema': '0.3.2',
      '@oumv/conformance': '0.2.3',
    },
  },
  {
    release: 'v1.5.4',
    date: '2026-11-28',
    specRevision: 'v1.10-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 13,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.5.4',
      '@oumv/protocol': '0.3.1',
      '@oumv/schema': '0.3.2',
      '@oumv/conformance': '0.2.3',
    },
  },
  {
    release: 'v1.5.3',
    date: '2026-11-27',
    specRevision: 'v1.9-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 12,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.5.3',
      '@oumv/protocol': '0.3.1',
      '@oumv/schema': '0.3.1',
      '@oumv/conformance': '0.2.2',
    },
  },
  {
    release: 'v1.5.0',
    date: '2026-11-27',
    specRevision: 'v1.9-canonical',
    wireProtocolVersion: '1.6.0',
    fixtureVersion: 11,
    errorRegistryVersion: 1,
    packages: {
      'tokensafe-oumv': '1.5.0',
      '@oumv/protocol': '0.3.0',
      '@oumv/schema': '0.3.0',
      '@oumv/conformance': '0.2.0',
    },
  },
  { release: 'v1.4.0', date: '2026-11-27', specRevision: 'v1.8-canonical', wireProtocolVersion: '1.5.0', fixtureVersion: 10, packages: { 'tokensafe-oumv': '1.4.0' } },
  { release: 'v1.3.0', date: '2026-11-27', specRevision: 'v1.7-canonical', wireProtocolVersion: '1.4.0', fixtureVersion: 9, packages: { 'tokensafe-oumv': '1.3.0' } },
  { release: 'v1.2.0', date: '2026-11-27', specRevision: 'v1.6-canonical', wireProtocolVersion: '1.3.0', fixtureVersion: 7, packages: { 'tokensafe-oumv': '1.2.0' } },
  { release: 'v1.1.0', date: '2026-11-26', specRevision: 'v1.5-canonical', wireProtocolVersion: '1.2.0', fixtureVersion: 6, packages: { 'tokensafe-oumv': '1.1.0' } },
  { release: 'v1.0.0', date: '2026-11-26', specRevision: 'v1.4-canonical', wireProtocolVersion: '1.1.0', fixtureVersion: 4, packages: { 'tokensafe-oumv': '1.0.0' } },
];

const [current, ...previous] = REVISIONS;

// A past row must carry the versions it actually shipped. Copying the newest
// row's live references down rewrote released history (v1.12.0 said
// tokensafe-oumv 1.14.0), so freeze them as literals and fail loudly if the
// npm package version of a past row still tracks the package on disk.
for (const row of previous) {
  if (row.packages?.['tokensafe-oumv'] === oumvPkg.version && row.release !== current.release) {
    throw new Error(
      `${row.release}: packages still read the repo's live versions — freeze the versions this release shipped`,
    );
  }
}
const currentRow = {
  ...current,
  rootPackageVersion: rootPkg.version,
  fixtureVersionOnDisk: fixtures.fixtureVersion,
  protocolVersionOnDisk: fixtures.protocolVersion,
};

const generated = {
  $comment: 'Generated by scripts/gen-compat.mjs — do not edit by hand. `current` names the last tagged release; *OnDisk fields record the suite on main between releases. CI checks this file against the package versions on disk (spec §11).',
  current: currentRow,
  previous,
};

if (process.argv.includes('--check')) {
  if (current.release !== `v${rootPkg.version}`) {
    console.error(`compatibility.json current release ${current.release} does not match package.json v${rootPkg.version}`);
    process.exit(1);
  }
  const onDisk = JSON.parse(readFileSync(join(root, 'compatibility.json'), 'utf-8'));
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
