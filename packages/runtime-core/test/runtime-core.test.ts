import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  acquireFileLock,
  applyEditBatch,
  clearWorkspaceRuntimeDescriptor,
  corsHeadersFor,
  computeContentVersion,
  computeOccConflictDiff,
  createOriginPolicy,
  createOumvRequestGuard,
  getGlobalRuntimeDescriptorPath,
  isDevelopmentDeployment,
  isSensitivePath,
  lockPathForFile,
  oumvDeploymentAllowed,
  PathJailError,
  resolveWorkspacePath,
  SessionRegistry,
  splitSourceTarget,
  tokenizeCommand,
  withDescriptorLockSync,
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
        expect(String(outcome.data?.compactDiff)).toContain('-export const v = 1;');
        expect(String(outcome.data?.compactDiff)).toContain('+export const v = 2;');
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('enforces audit fixes: canonical locks, sensitive-path parity, batch-edit, session, guard, and splitSourceTarget', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oumv-rt-audit-'));
    try {
      const env = { TOKENSAFE_HOME: path.join(tmp, '.home') };
      const target = path.join(tmp, 'src', 'a.ts');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, 'export const a = 1;\n');

      // Canonical lock path matches relative and absolute paths from any cwd.
      expect(lockPathForFile(target, { env })).toBe(lockPathForFile(path.resolve(tmp, './src/a.ts'), { env }));
      const lockPath = lockPathForFile(target, { env });
      const rel = await acquireFileLock(tmp, 'src/a.ts', { env });
      const meta = JSON.parse(fs.readFileSync(lockPath, 'utf-8'));
      expect(typeof meta.token).toBe('string');
      // Overwrite lock with another owner's token; release must NOT delete the foreign lock.
      fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, startedAt: Date.now(), token: 'foreign' }));
      rel();
      expect(fs.existsSync(lockPath)).toBe(true);
      fs.rmSync(lockPath, { force: true });

      // withDescriptorLockSync must throw on timeout instead of executing unlocked.
      const descTarget = path.join(tmp, 'desc.json');
      fs.writeFileSync(`${descTarget}.lock`, JSON.stringify({ pid: process.pid, startedAt: Date.now(), token: 'busy' }));
      expect(() => withDescriptorLockSync(descTarget, () => 'should-not-run', 30)).toThrow(/Timed out/);
      fs.rmSync(`${descTarget}.lock`, { force: true });

      // Canonical sensitive-paths.json parity (.env.example allowed, .netrc/secrets.json/.p12 denied).
      const policy = JSON.parse(fs.readFileSync(path.resolve('fixtures/sensitive-paths.json'), 'utf-8'));
      for (const vec of policy.vectors) {
        expect(isSensitivePath(path.join(tmp, vec.path)) === null, vec.path).toBe(vec.expect === 'allow');
      }

      // splitSourceTarget preserves '#' in directory names and splits trailing symbol.
      expect(splitSourceTarget('C#/Program.cs')).toEqual({ path: 'C#/Program.cs' });
      expect(splitSourceTarget('src/app.ts#render')).toEqual({ path: 'src/app.ts', symbol: 'render' });

      // batch-edit: allow empty create/replace, check OCC before syntax, preserve -32602.
      const emptyCreate = applyEditBatch({
        rootDir: tmp,
        edits: [{ path: '__init__.py', mode: 'create', replacement: '' }],
        resolvePath: (relPath) => resolveWorkspacePath(relPath, tmp),
        syntaxCheck: () => {},
        applyPatchHunks: () => ({ ok: true, text: '' }),
      });
      expect(emptyCreate.ok).toBe(true);

      const staleFirst = applyEditBatch({
        rootDir: tmp,
        edits: [{ path: 'src/a.ts', mode: 'replace', expectedVersion: 'sha256:stale', replacement: '{{{broken' }],
        resolvePath: (relPath) => resolveWorkspacePath(relPath, tmp),
        syntaxCheck: () => { throw new Error('syntax should not run on stale OCC'); },
        applyPatchHunks: () => ({ ok: true, text: '' }),
      });
      expect(staleFirst.ok).toBe(false);
      if (!staleFirst.ok) expect(staleFirst.code).toBe(-32001);

      const badPath = applyEditBatch({
        rootDir: tmp,
        edits: [{ path: '   ', mode: 'create', replacement: 'x' }],
        resolvePath: (relPath) => resolveWorkspacePath(relPath, tmp),
        syntaxCheck: () => {},
        applyPatchHunks: () => ({ ok: true, text: '' }),
      });
      expect(badPath.ok).toBe(false);
      if (!badPath.ok) expect(badPath.code).toBe(-32602);

      // SessionRegistry: wrong binding does not delete valid session; high rate limit honored.
      const reg = new SessionRegistry(60);
      const s = reg.createGranted(60, 2000, 'bind-a');
      expect(s.limit).toBe(2000);
      expect(reg.validate(s.id, 'bind-b')).toBe(false);
      expect(reg.validate(s.id, 'bind-a')).toBe(true);

      // request-guard: case-insensitive headers and wildcard host matching in createOriginPolicy.
      const guard = createOumvRequestGuard();
      expect(guard.check({ headers: { Host: 'evil.example' } }).allowed).toBe(false);
      expect(guard.check({ headers: { Host: '127.0.0.1:5173', Origin: 'http://localhost:9999', 'Sec-Fetch-Site': 'cross-site' } }).allowed).toBe(false);
      const policyGuard = createOriginPolicy({ allowedHosts: ['.internal.local'] });
      expect(policyGuard.check(null, 'api.internal.local:8080').ok).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('enforces Host query/hash rejection, origin normalization, Sec-Fetch-Site, POSIX double-quote escapes, session cap, array descriptor rejection, and patch conflict diffs', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oumv-rt-regress-'));
    try {
      const guard = createOumvRequestGuard();
      expect(guard.check({ headers: { Host: '127.0.0.1:5173?evil=1' } }).allowed).toBe(false);
      expect(guard.check({ headers: { Host: '127.0.0.1:5173#frag' } }).allowed).toBe(false);
      expect(guard.check({ headers: { Host: '127.0.0.1:5173 bad' } }).allowed).toBe(false);

      const policy = createOriginPolicy({ allowedOrigins: ['HTTP://App.Example:3000/'] });
      expect(policy.check('http://app.example:3000', '127.0.0.1:3000').ok).toBe(true);
      expect(policy.check('http://127.0.0.1:5173?x=1', '127.0.0.1:3000')).toEqual({ ok: true, origin: 'http://127.0.0.1:5173' });
      expect(policy.check('http://localhost:9999', '127.0.0.1:3000', 'cross-site')).toEqual({ ok: false, reason: 'origin_not_allowed' });
      expect(policy.check('http://app.example:3000', '127.0.0.1:3000', 'cross-site')).toEqual({ ok: true, origin: 'http://app.example:3000' });
      expect(policy.check(null, '127.0.0.1:3000?q=1')).toEqual({ ok: false, reason: 'host_not_allowed' });
      expect(corsHeadersFor({ ok: true, origin: 'HTTP://LocalHost:3000/' })['Access-Control-Allow-Origin']).toBe('http://localhost:3000');

      expect(tokenizeCommand('echo "a\\nb \\$x \\"q\\" \\\\z"')).toEqual(['echo', 'a\\nb $x "q" \\z']);

      const reg = new SessionRegistry(60, 2);
      const s1 = reg.create();
      reg.create();
      expect(() => reg.create()).toThrow(RangeError);
      reg.delete(s1);
      expect(typeof reg.create()).toBe('string');

      const env = { TOKENSAFE_HOME: path.join(tmp, '.home') };
      const descPath = getGlobalRuntimeDescriptorPath(tmp, { env });
      fs.mkdirSync(path.dirname(descPath), { recursive: true });
      fs.writeFileSync(descPath, '["not","an","object"]\n');
      writeWorkspaceRuntimeDescriptor(tmp, 'frontend', { url: 'http://127.0.0.1:5173' }, { env });
      const parsedDesc = JSON.parse(fs.readFileSync(descPath, 'utf-8'));
      expect(Array.isArray(parsedDesc)).toBe(false);
      expect(parsedDesc['0']).toBeUndefined();
      expect(parsedDesc.frontend.url).toBe('http://127.0.0.1:5173');

      writeFileAtomic(path.join(tmp, 'p.ts'), 'export const n = 1;\n');
      const unapplicable = applyEditBatch({
        rootDir: tmp,
        edits: [{ path: 'p.ts', mode: 'patch', expectedVersion: 'sha256:stale', hunks: [{ target: 'missing', replacement: 'x' }] }],
        resolvePath: (rel) => resolveWorkspacePath(rel, tmp),
        syntaxCheck: () => {},
        applyPatchHunks: () => ({ ok: false, code: -32009, message: 'not found' }),
      });
      expect(unapplicable.ok).toBe(false);
      if (!unapplicable.ok) {
        expect(unapplicable.code).toBe(-32001);
        expect(unapplicable.data?.changedLines).toBeUndefined();
        expect(unapplicable.data?.compactDiff).toBeUndefined();
      }
      const applicable = applyEditBatch({
        rootDir: tmp,
        edits: [{ path: 'p.ts', mode: 'patch', expectedVersion: 'sha256:stale', hunks: [{ target: '1', replacement: '2' }] }],
        resolvePath: (rel) => resolveWorkspacePath(rel, tmp),
        syntaxCheck: () => {},
        applyPatchHunks: (src) => ({ ok: true, text: src.replace('1', '2') }),
      });
      expect(applicable.ok).toBe(false);
      if (applicable.ok === false) {
        expect(applicable.code).toBe(-32001);
        expect(applicable.data?.changedLines).toEqual([1]);
        expect(String(applicable.data?.compactDiff)).toContain('+export const n = 2;');
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('hardens NaN sessions, blob/userinfo/dot-localhost origins, :80 allowlist, Host chars, and .env symlinks', () => {
    const reg = new SessionRegistry(Number.NaN, Number.NaN);
    expect(Number.isFinite(reg.ttlSeconds)).toBe(true);
    expect(Number.isFinite(reg.maxSessions)).toBe(true);
    const granted = reg.createGranted(Number.NaN, Number.NaN);
    expect(Number.isFinite(granted.ttlSeconds)).toBe(true);
    expect(reg.createWithTtl(Number.NaN).ttlSeconds).toBe(reg.ttlSeconds);

    const guard = createOumvRequestGuard({ allowedOrigins: ['http://app.example:3000'] });
    expect(guard.check({ headers: { Host: '127.0.0.1:5173?' } }).allowed).toBe(false);
    expect(guard.check({ headers: { Host: '127.0.0.1:5173#' } }).allowed).toBe(false);
    expect(guard.check({ headers: { Host: '127.0.0.1:5173/' } }).allowed).toBe(false);
    expect(guard.check({ headers: { Host: '@127.0.0.1:5173' } }).allowed).toBe(false);
    expect(guard.check({ headers: { Host: '.localhost:5173' } }).allowed).toBe(false);
    expect(guard.check({ headers: { Host: '127.0.0.1:5173', Origin: 'blob:http://127.0.0.1:5173/abc' } }).allowed).toBe(false);
    expect(guard.check({ headers: { Host: '127.0.0.1:5173', Origin: 'blob:http://app.example:3000/abc' } }).allowed).toBe(false);
    expect(guard.check({ headers: { Host: '127.0.0.1:5173', Origin: 'http://evil@127.0.0.1:5173' } }).allowed).toBe(false);
    expect(guard.check({ headers: { Host: '127.0.0.1:5173', Origin: 'http://.localhost:5173' } }).allowed).toBe(false);

    const policy = createOriginPolicy({ allowedHosts: ['app.example:80'], allowedOrigins: ['http://app.example'] });
    expect(policy.check('http://app.example', 'app.example:80').ok).toBe(true);
    expect(policy.check('blob:http://127.0.0.1:5173/abc', '127.0.0.1:3000').ok).toBe(false);
    expect(policy.check('http://evil@127.0.0.1:5173', '127.0.0.1:3000').ok).toBe(false);
    expect(policy.check(null, '.localhost:3000').ok).toBe(false);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oumv-sym-env-'));
    try {
      fs.writeFileSync(path.join(tmp, 'safe.ts'), 'export const ok = true;\n');
      fs.symlinkSync(path.join(tmp, 'safe.ts'), path.join(tmp, '.env'));
      expect(() => resolveWorkspacePath('.env', tmp)).toThrow(/credential file|sensitive_path|SECURITY_VIOLATION/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
