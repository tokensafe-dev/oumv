/**
 * §7.16: the SPEC and `schemas/errors.json` must say the same thing.
 *
 * The SPEC used to point at the registry instead of carrying it, so a reason
 * could exist in one and not the other. These checks fail when:
 *   - the generated §5.1.1 block is stale (`gen-errors-spec.mjs --check`),
 *   - a registry code/name is missing from the §5.1 code table,
 *   - a reason documented in SPEC §5.3 is not registered,
 *   - the SPEC table lists a code the registry does not define,
 *   - SPEC does not name the current registryVersion.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SPEC = readFileSync(join(ROOT, 'spec/SPEC.md'), 'utf-8');
const REGISTRY = JSON.parse(readFileSync(join(ROOT, 'schemas/errors.json'), 'utf-8'));

const entries = Object.values(REGISTRY.codes as Record<string, {
  code: number;
  name: string;
  reasons?: string[];
}>) as Array<{ code: number; name: string; reasons?: string[] }>;

const registryReasons = new Set(entries.flatMap((entry) => entry.reasons ?? []));

function section(startMarker: string, endMarker: string): string {
  const start = SPEC.indexOf(startMarker);
  const end = SPEC.indexOf(endMarker);
  expect(start, startMarker).toBeGreaterThan(-1);
  expect(end, endMarker).toBeGreaterThan(start);
  return SPEC.slice(start, end);
}

describe('SPEC ↔ errors.json parity (§7.16)', () => {
  it('the generated reason block is current', () => {
    expect(() =>
      execFileSync(process.execPath, ['scripts/gen-errors-spec.mjs', '--check'], {
        cwd: ROOT,
        stdio: 'pipe',
      })
    ).not.toThrow();
  });

  it('names the current registry version', () => {
    expect(SPEC).toContain(`Registry version **${REGISTRY.registryVersion}**`);
    expect(SPEC).toContain(`registryVersion ${REGISTRY.registryVersion}`);
  });

  it('lists every registry code and name in the §5.1 table', () => {
    for (const entry of entries) {
      expect(SPEC).toContain(`| **${entry.code}** | \`${entry.name}\` |`);
    }
  });

  it('documents every registered reason under its code', () => {
    const block = section('<!-- errors-registry:begin -->', '<!-- errors-registry:end -->');
    for (const entry of entries) {
      const row = new RegExp(`\\| \\*\\*${entry.code}\\*\\* \\| \`${entry.name}\` \\| (.*) \\|`);
      const match = block.match(row);
      expect(match, `Row for ${entry.name} (${entry.code})`).not.toBeNull();
      for (const reason of entry.reasons ?? []) {
        expect(match![1]).toContain(`\`${reason}\``);
      }
    }
  });

  it('does not document a reason the registry does not know (§5.3 examples)', () => {
    const examples = section('### 5.3', '## 6. Resource');
    const quoted = [...examples.matchAll(/"([a-z][a-z0-9_]+)"/g)].map((m) => m[1]).filter((word) => word !== 'reason');
    expect(quoted.length).toBeGreaterThan(4);
    for (const reason of quoted) {
      expect(registryReasons.has(reason), `${reason} is not in schemas/errors.json`).toBe(true);
    }
  });

  it('introduces no code in the SPEC table that the registry lacks', () => {
    // The §5.1 code table is the authoritative rendering; every -32xxx row must
    // exist in the registry (standard JSON-RPC codes included there too).
    const table = section('| Code | Name | Meaning |', '### 5.1.1');
    const codes = [...table.matchAll(/\| \*\*(-\d{5})\*\* \| `([A-Z_]+)` \|/g)].map((m) => `${m[1]}:${m[2]}`);
    expect(codes.length).toBe(entries.length);
    const registered = new Set(entries.map((entry) => `${entry.code}:${entry.name}`));
    for (const code of codes) {
      expect(registered.has(code), `${code} is not in schemas/errors.json`).toBe(true);
    }
  });
});
