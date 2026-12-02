#!/usr/bin/env node
/**
 * Renders the canonical reason registry from `schemas/errors.json` into
 * `spec/SPEC.md` (§5.1.1). The SPEC used to say "the values are enumerated in
 * the registry" while the registry lived in another file, so the two could
 * drift unnoticed (§7.16).
 *
 * Usage: node scripts/gen-errors-spec.mjs [--check]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = join(root, 'spec/SPEC.md');
const REGISTRY = join(root, 'schemas/errors.json');

export const BEGIN = '<!-- errors-registry:begin -->';
export const END = '<!-- errors-registry:end -->';

export function renderBlock(registry) {
  const entries = Object.values(registry.codes ?? {}).sort((a, b) => b.code - a.code);
  const lines = [
    BEGIN,
    '### 5.1.1 Reason registry (generated from `schemas/errors.json`)',
    '',
    `Registry version **${registry.registryVersion}**. Every \`error.data.reason\` a runtime`,
    'emits MUST appear below under its code; the CI check (`gen-errors-spec.mjs --check`)',
    'fails when this block and the registry disagree.',
    '',
    '| Code | Name | Reasons |',
    '| :--- | :--- | :--- |',
  ];
  for (const entry of entries) {
    const reasons = (entry.reasons ?? []).map((reason) => `\`${reason}\``).join(', ');
    lines.push(`| **${entry.code}** | \`${entry.name}\` | ${reasons} |`);
  }
  lines.push(END);
  return lines.join('\n');
}

function splice(spec, block) {
  const start = spec.indexOf(BEGIN);
  const end = spec.indexOf(END);
  if (start === -1 || end === -1) {
    throw new Error('SPEC.md is missing the errors-registry markers');
  }
  return spec.slice(0, start) + block + spec.slice(end + END.length);
}

function main() {
  const check = process.argv.includes('--check');
  const registry = JSON.parse(readFileSync(REGISTRY, 'utf-8'));
  const spec = readFileSync(SPEC, 'utf-8');
  const expected = splice(spec, renderBlock(registry));
  if (check) {
    if (expected !== spec) {
      console.error('spec/SPEC.md §5.1.1 is out of sync with schemas/errors.json; run node scripts/gen-errors-spec.mjs');
      process.exit(1);
    }
    console.log('SPEC reason registry is in sync');
    return;
  }
  writeFileSync(SPEC, expected);
  console.log('Wrote spec/SPEC.md §5.1.1 from schemas/errors.json');
}

if (process.argv[1] && process.argv[1].endsWith('gen-errors-spec.mjs')) {
  main();
}
