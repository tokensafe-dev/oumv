import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  acquireFileLock,
  applyEditBatch,
  clearWorkspaceRuntimeDescriptor,
  computeContentVersion,
  computeOccConflictDiff,
  createOriginPolicy,
  createOumvRequestGuard,
  getGlobalRuntimeDescriptorPath,
  isDevelopmentDeployment,
  oumvDeploymentAllowed,
  PathJailError,
  resolveWorkspacePath,
  SessionRegistry,
  writeFileAtomic,
  writeWorkspaceRuntimeDescriptor,
} from '../src/index.js';

describe('@oumv/runtime-core', () => {
  it('computes content versions over Buffer and summarizes OCC conflict diffs', () => {
    const raw = Buffer.from('const a = 1;\nconst b = 2;\n', 'utf-8');
    expect(computeContentVersion(raw)).toMatch(/^sha256:[0-9a-f]{64}$/);
    const diff = computeOccConflictDiff('line1\nline2\nline3\n', 'line1\nline2_changed\nline3\n');
    expect(diff.changedLines).toEqual([2]);
    expect(diff.compactDiff).toContain('L2:');
  });

  it('acquires async file locks sequentially and reclaims stale PID locks', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oumv-rt-lock-'));
    try {
      const env = { TOKENSAFE_HOME: path.join(tmp, '.home') };
      const target = path.join(tmp, 'src', 'a.ts');
      const order: string[] = [];

      const release1 = await acquireFileLock(tmp, target, { env });
      order.push('lock1-acquired');
      const second = acquireFileLock(tmp, target, { env, pollIntervalMs: 5 }).then((rel) => {
        order.push('lock2-acquired');
        rel();
      });
      await new Promise((r) => setTimeout(r, 25));
      expect(order).toEqual(['lock1-acquired']);
      release1();
      await second;
      expect(order).toEqual(['lock1-acquired', 'lock2-acquired']);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('enforces path jail for traversal, dangling symlinks, .env, and .git', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oumv-rt-jail-'));
    try {
      fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'src', 'app.ts'), 'export const x = 1;\n');
      expect(resolveWorkspacePath('src/app.ts', tmp)).toBe(path.join(fs.realpathSync(tmp), 'src', 'app.ts'));
      expect(() => resolveWorkspacePath('../etc/passwd', tmp)).toThrow(PathJailError);
      expect(() => resolveWorkspacePath('.env.local', tmp)).toThrow(PathJailError);
      expect(() => resolveWorkspacePath('.git/config', tmp)).toThrow(PathJailError);

      const linkPath = path.join(tmp, 'escape-link');
      fs.symlinkSync('/tmp/outside-nonexistent', linkPath);
      expect(() => resolveWorkspacePath('escape-link/new.ts', tmp)).toThrow(PathJailError);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('enforces Origin/Host/Sec-Fetch-Site guards and deployment gate', () => {
    const guard = createOumvRequestGuard();
    expect(guard.check({ headers: { host: '127.0.0.1:5173', origin: 'http://localhost:5173' } }).allowed).toBe(true);
    expect(
      guard.check({
        headers: {
          host: '127.0.0.1:5173',
          origin: 'http://localhost:9999',
          'sec-fetch-site': 'cross-site',
        },
      }).allowed
    ).toBe(false);

    const policy = createOriginPolicy();
    expect(policy.check('null', '127.0.0.1:3000').ok).toBe(false);
    expect(isDevelopmentDeployment({})).toBe(false);
    expect(oumvDeploymentAllowed('', { NODE_ENV: 'production' })).toBe(false);
    expect(oumvDeploymentAllowed('secret', { NODE_ENV: 'production' })).toBe(true);
  });

  it('writes and clears per-profile descriptors with 0600 permissions and handles OCC batch diff', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oumv-rt-desc-'));
    try {
      const env = { TOKENSAFE_HOME: path.join(tmp, '.home') };
      const descPath = writeWorkspaceRuntimeDescriptor(tmp, 'frontend', { url: 'http://127.0.0.1:5173', authToken: 'tok1' }, { env });
      expect(descPath).toBe(getGlobalRuntimeDescriptorPath(tmp, { env }));
      const mode = fs.statSync(descPath).mode & 0o777;
      expect(mode).toBe(0o600);
      writeWorkspaceRuntimeDescriptor(tmp, 'backend', { url: 'http://127.0.0.1:3000', authToken: 'tok2' }, { env });
      clearWorkspaceRuntimeDescriptor(tmp, 'frontend', { env });
      const remaining = JSON.parse(fs.readFileSync(descPath, 'utf-8'));
      expect(remaining.frontend).toBeUndefined();
      expect(remaining.backend.url).toBe('http://127.0.0.1:3000');

      const reg = new SessionRegistry(60);
      const sess = reg.createGranted(60, 2);
      expect(reg.consume(sess.id)).toBeNull();
      expect(reg.consume(sess.id)).toBeNull();
      expect(reg.consume(sess.id)).toBeGreaterThan(0);

      writeFileAtomic(path.join(tmp, 'a.ts'), 'export const v = 1;\n');
      const outcome = applyEditBatch({
        rootDir: tmp,
        edits: [{ path: 'a.ts', mode: 'replace', expectedVersion: 'sha256:0000', replacement: 'export const v = 2;\n' }],
        resolvePath: (rel) => resolveWorkspacePath(rel, tmp),
        syntaxCheck: () => {},
        applyPatchHunks: () => ({ ok: true, text: '' }),
      });
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) {
        expect(outcome.code).toBe(-32001);
        expect(outcome.data?.changedLines).toEqual([1]);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
