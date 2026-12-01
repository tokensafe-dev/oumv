import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../..');
const SPEC = readFileSync(resolve(ROOT, 'spec/SPEC.md'), 'utf-8');
const ROOT_PKG = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf-8')) as {
  version: string;
  packageManager: string;
};

describe('SPEC.md stays internally consistent', () => {
  const title = /^# The OUMV Protocol Specification \((v\d+\.\d+)-canonical\)/m.exec(SPEC);
  const dateLine = SPEC.split('\n').find((line) => line.startsWith('- **Date**')) ?? '';
  const changelog = SPEC.slice(SPEC.indexOf('## Changelog'));

  it('names the current revision in the title, the date line and the status', () => {
    expect(title).toBeTruthy();
    const revision = title![1];
    expect(dateLine).toContain(`revision ${revision}-canonical`);
    const status = /- \*\*Status\*\*: Stable — v(\d+\.\d+\.\d+) \(document revision (v\d+\.\d+)-canonical/.exec(SPEC);
    expect(status, 'status line').toBeTruthy();
    expect(status![1]).toBe(ROOT_PKG.version);
    expect(status![2]).toBe(revision);
  });

  it('has a changelog entry for every revision since v1.10', () => {
    const dated = [...dateLine.matchAll(/revision (v1\.(\d+))-canonical/g)]
      .filter((m) => Number(m[2]) >= 10)
      .map((m) => m[1]);
    expect(dated.length).toBeGreaterThan(5);
    for (const revision of new Set(dated)) {
      expect(changelog, `changelog entry for ${revision}`).toContain(`**Revision ${revision} (`);
    }
  });

  it('runs the policy guard first in applyEdit and previewEdit (§4.3/§4.4)', () => {
    expect(SPEC).toMatch(/\| 0 \| policy allows mutation/);
    expect(SPEC).not.toMatch(/\| 6 \| policy allows mutation/);
    expect(SPEC).toContain('identical guard order — policy →');
  });

  it('makes Host/Origin checks normative for loopback runtimes, WebSocket upgrade included', () => {
    expect(SPEC).toMatch(/\*\*Host and Origin \(revision v1\.21, normative\)\.\*\*/);
    expect(SPEC).toMatch(/WebSocket upgrade request \(§2\.4\)/);
    expect(SPEC).toMatch(/\*\*DNS rebinding \(revision v1\.21\)\.\*\*/);
  });

  it('binds an idempotencyKey to its request', () => {
    expect(SPEC).toContain('idempotency_key_reused');
  });

  it('no longer lets §3.1 rule 6 silently ignore an unadvertised verify', () => {
    expect(SPEC).not.toContain('MUST ignore an unknown `verify` field');
    expect(SPEC).toMatch(/does not advertise `mutate\.inlineVerify` MUST refuse the request with `-32006`/);
  });
});

describe('package manager pin', () => {
  it('names a pnpm release with a sha512 integrity pin', () => {
    expect(ROOT_PKG.packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+\+sha512\.[0-9a-f]{128}$/);
    // 12.x has no published native binaries (@pnpm/macos-arm64 etc.), so a
    // standalone pnpm cannot switch to it and `pnpm test` never starts.
    expect(ROOT_PKG.packageManager.startsWith('pnpm@12.')).toBe(false);
  });
});
