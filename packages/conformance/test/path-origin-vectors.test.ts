/**
 * §7.2: the golden vectors are the shared contract for the path jail and the
 * Host/Origin policy. A runtime that passes the conformance suite passed the
 * behavior; this test pins the reference algorithm and the case mapping.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  evaluateOriginVector,
  evaluatePathVector,
  originHost,
  type OriginVector,
  type PathVector,
} from '../src/path-origin.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const VECTORS = JSON.parse(readFileSync(join(ROOT, 'fixtures/path-origin-vectors.json'), 'utf-8'));
const FIXTURES = JSON.parse(readFileSync(join(ROOT, 'fixtures/conformance-cases.json'), 'utf-8'));

const pathCases: PathVector[] = VECTORS.pathCases;
const originCases: OriginVector[] = VECTORS.originCases;
const caseIds = new Set<string>(
  Object.values(FIXTURES)
    .flatMap((family) => (Array.isArray(family) ? family : []))
    .filter((entry): entry is { id: string } => Boolean(entry && typeof entry === 'object' && 'id' in entry))
    .map((entry) => entry.id)
);

describe('path/origin golden vectors (§7.2)', () => {
  it('has vectors for both algorithms', () => {
    expect(VECTORS.vectorVersion).toBe(1);
    expect(pathCases.length).toBeGreaterThanOrEqual(10);
    expect(originCases.length).toBeGreaterThanOrEqual(6);
  });

  it('the reference path algorithm matches every path vector', () => {
    for (const vector of pathCases) {
      const verdict = evaluatePathVector(vector);
      expect(verdict.allow, `${vector.id}: expected ${vector.expect}`).toBe(vector.expect === 'allow');
      if (vector.reason) expect(verdict.reason, vector.id).toBe(vector.reason);
      if (vector.resolved) expect(verdict.resolved, vector.id).toBe(vector.resolved);
    }
  });

  it('the reference origin algorithm matches every origin vector', () => {
    for (const vector of originCases) {
      const verdict = evaluateOriginVector(vector);
      expect(verdict.allow, `${vector.id}: expected ${vector.expect}`).toBe(vector.expect === 'allow');
      if (vector.reason) expect(verdict.reason, vector.id).toBe(vector.reason);
    }
  });

  it('every vector caseId names a real conformance case', () => {
    for (const vector of [...pathCases, ...originCases]) {
      if (!vector.caseId) continue;
      expect(caseIds.has(vector.caseId), `${vector.id} -> ${vector.caseId}`).toBe(true);
    }
  });

  it('covers every path/origin conformance case with a vector', () => {
    const proven = new Set(
      [...pathCases, ...originCases].map((vector) => vector.caseId).filter(Boolean) as string[]
    );
    for (const id of [
      'path-traversal-blocked',
      'path-symlink-escape-blocked',
      'get-source-refuses-credential-file',
      'apply-edit-refuses-credential-file',
      'cross-site-foreign-origin-is-refused',
      'cross-site-null-origin-is-refused',
      'cross-site-rebound-host-is-refused',
      'cross-site-loopback-control-is-served',
    ]) {
      expect(proven.has(id), `${id} has no golden vector`).toBe(true);
    }
  });

  it('matches canonical sensitive-paths.json, unbracketed IPv6, and chained symlinks', () => {
    const sensitivePolicy = JSON.parse(readFileSync(join(ROOT, 'fixtures/sensitive-paths.json'), 'utf-8'));
    for (const vec of sensitivePolicy.vectors) {
      const verdict = evaluatePathVector({ workspace: '/ws', candidate: vec.path, id: vec.path, expect: vec.expect });
      expect(verdict.allow, `sensitive vector ${vec.path}`).toBe(vec.expect === 'allow');
    }
    expect(originHost('::1')).toBe('::1');
    expect(originHost('0:0:0:0:0:0:0:1')).toBe('0:0:0:0:0:0:0:1');
    expect(originHost('[::1]:3000')).toBe('::1');
    const chained = evaluatePathVector({
      id: 'chained-out-of-order',
      workspace: '/ws',
      candidate: 'a',
      symlinks: { '/ws/b': '/etc/passwd', '/ws/a': '/ws/b' },
      expect: 'deny',
    });
    expect(chained.allow).toBe(false);
    expect(chained.reason).toBe('path_traversal');
  });

  it('fails closed on symlink cycles, resolves relative targets, and matches *.localhost / 127.0.0.0/8', () => {
    const cycle = evaluatePathVector({
      id: 'symlink-cycle',
      workspace: '/ws',
      candidate: 'a',
      symlinks: { '/ws/a': '/ws/b', '/ws/b': '/ws/a' },
      expect: 'deny',
    });
    expect(cycle.allow).toBe(false);
    expect(cycle.reason).toBe('path_traversal');

    const relInside = evaluatePathVector({
      id: 'relative-inside-link',
      workspace: '/ws',
      candidate: 'src/link',
      symlinks: { '/ws/src/link': '../lib/util.ts' },
      expect: 'allow',
    });
    expect(relInside).toEqual({ allow: true, resolved: '/ws/lib/util.ts' });

    const relEscape = evaluatePathVector({
      id: 'relative-escape-link',
      workspace: '/ws',
      candidate: 'src/link',
      symlinks: { '/ws/src/link': '../../etc/passwd' },
      expect: 'deny',
    });
    expect(relEscape.allow).toBe(false);
    expect(relEscape.reason).toBe('path_traversal');

    expect(evaluateOriginVector({ id: 'sub-localhost', host: 'app.localhost:5173', origin: 'http://sub.localhost:3000', expect: 'allow' }).allow).toBe(true);
    expect(evaluateOriginVector({ id: 'loopback-127-2', host: '127.0.0.2:8080', origin: 'http://127.0.0.9:3000', expect: 'allow' }).allow).toBe(true);
    expect(evaluateOriginVector({ id: 'dot-localhost', host: '.localhost:5173', origin: null, expect: 'deny' }).allow).toBe(false);
    expect(evaluateOriginVector({ id: 'host-query', host: '127.0.0.1:5173?evil=1', origin: null, expect: 'deny' }).allow).toBe(false);
    expect(evaluateOriginVector({ id: 'host-ipv6-tail', host: '[::1]evil.com', origin: null, expect: 'deny' }).allow).toBe(false);
    expect(evaluateOriginVector({ id: 'blob-origin', host: '127.0.0.1:5173', origin: 'blob:http://127.0.0.1:5173/abc', expect: 'deny' }).allow).toBe(false);
    expect(evaluateOriginVector({ id: 'userinfo-origin', host: '127.0.0.1:5173', origin: 'http://evil@127.0.0.1:5173', expect: 'deny' }).allow).toBe(false);
    expect(evaluatePathVector({ id: 'trailing-slash-ws', workspace: '/ws/', candidate: 'src/a.ts', expect: 'allow' }).allow).toBe(true);
  });
});
