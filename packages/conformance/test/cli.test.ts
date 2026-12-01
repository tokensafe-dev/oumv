import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Ajv2020Module from 'ajv/dist/2020.js';
import { certify, HelpRequested, parseCertifyArgs } from '../src/cli/certify.js';
import { lintAdapterManifest } from '../src/cli/lint-adapter.js';
import { startHttpRuntime } from './helpers/reference-runtime.js';

const Ajv2020 = (Ajv2020Module as any).default ?? Ajv2020Module;
const FIXTURES = resolve(__dirname, '../../../fixtures/conformance-cases.json');
const SCHEMAS = resolve(__dirname, '../../../schemas');

/** Writes the §9.2 registry entry a backend runtime at `url` would write at boot. */
function writeRegistry(url: string): { workspace: string; home: string; cleanup: () => void } {
  const workspace = mkdtempSync(join(tmpdir(), 'oumv-cli-ws-'));
  const home = mkdtempSync(join(tmpdir(), 'oumv-cli-home-'));
  const root = realpathSync(workspace);
  const digest = createHash('sha256').update(root, 'utf8').digest('hex').slice(0, 16);
  mkdirSync(join(home, 'runtimes'), { recursive: true });
  writeFileSync(
    join(home, 'runtimes', `${digest}.json`),
    JSON.stringify({
      workspaceRoot: root,
      frontend: {
        type: 'frontend',
        name: 'conformance-frontend',
        version: '1.0.0',
        url: 'http://127.0.0.1:4712/__oumv/rpc',
        capabilities: { observeLevels: ['L0'], transports: ['http'] },
      },
      backend: {
        type: 'backend',
        name: 'conformance-backend',
        version: '1.0.0',
        url,
        capabilities: { observeLevels: ['L0', 'L1'], transports: ['http'] },
      },
    }),
    { mode: 0o600 }
  );
  return {
    workspace,
    home,
    cleanup: () => {
      rmSync(workspace, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    },
  };
}

describe('oumv-certify CLI', () => {
  it('requires exactly one transport and an adapter id', () => {
    expect(() => parseCertifyArgs(['--url', 'http://x/__oumv/rpc'])).toThrow(/--adapter/);
    expect(() => parseCertifyArgs(['--adapter', 'x'])).toThrow(/exactly one of/);
    expect(() =>
      parseCertifyArgs(['--adapter', 'x', '--url', 'http://x', '--ws', 'ws://x'])
    ).toThrow(/exactly one of/);
    expect(() => parseCertifyArgs(['--help'])).toThrow(HelpRequested);
  });

  it('rejects a non-numeric or out-of-range --min-level and --timeout', () => {
    const base = ['--adapter', 'a', '--url', 'http://x'];
    expect(() => parseCertifyArgs([...base, '--min-level', 'abc'])).toThrow(/--min-level/);
    expect(() => parseCertifyArgs([...base, '--min-level', '4'])).toThrow(/--min-level/);
    expect(() => parseCertifyArgs([...base, '--timeout', 'soon'])).toThrow(/--timeout/);
    expect(parseCertifyArgs([...base, '--min-level', '2']).minLevel).toBe(2);
  });

  it('accepts inline and @file marker payloads', () => {
    const dir = mkdtempSync(join(tmpdir(), 'oumv-markers-'));
    try {
      const path = join(dir, 'markers.json');
      writeFileSync(path, JSON.stringify({ editTarget: 'src/target.py' }));
      const inline = parseCertifyArgs([
        '--adapter',
        'a',
        '--url',
        'http://x',
        '--markers',
        '{"l2Target":"app:main"}',
      ]);
      expect(inline.markers?.l2Target).toBe('app:main');

      const fromFile = parseCertifyArgs(['--adapter', 'a', '--url', 'http://x', '--markers', `@${path}`]);
      expect(fromFile.markers?.editTarget).toBe('src/target.py');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('derives the OCC version via getSource, runs the fixtures and writes a valid report', async () => {
    const handshakes: unknown[] = [];
    const runtime = await startHttpRuntime((request, response) => {
      // The null-id wire case is a raw frame from the fixture file, not a certifier handshake.
      if (request.method === 'oumv/handshake' && request.id !== null) handshakes.push(request.params);
      return response;
    });
    const registry = writeRegistry(runtime.url);
    const dir = mkdtempSync(join(tmpdir(), 'oumv-certify-'));
    try {
      const reportPath = join(dir, 'reports', 'reference.json');
      const code = await certify({
        adapter: 'reference',
        framework: 'node',
        profile: 'backend',
        url: runtime.url,
        fixtures: FIXTURES,
        report: reportPath,
        minLevel: 3,
        quiet: true,
        discoveryWorkspace: registry.workspace,
        discoveryHome: registry.home,
      });

      expect(code).toBe(0);
      // §5.2: every handshake the certifier sends names the wire version.
      expect(handshakes.length).toBeGreaterThan(0);
      for (const params of handshakes) {
        expect((params as Record<string, unknown>)?.protocolVersion, JSON.stringify(params)).toBeTruthy();
      }
      const report = JSON.parse(readFileSync(reportPath, 'utf-8'));
      expect(report.adapterName).toBe('reference');
      expect(report.attainedLevel).toBe(3);
      expect(report.failed).toBe(0);
      expect(report.environment.transport).toBe('http');
      expect(report.environment.profile).toBe('backend');

      const ajv = new Ajv2020({ allErrors: true, strict: false });
      const validate = ajv.compile(
        JSON.parse(readFileSync(join(SCHEMAS, 'conformance-report.json'), 'utf-8'))
      );
      expect(validate(report), JSON.stringify(validate.errors)).toBe(true);
      expect(report.notRun).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      registry.cleanup();
      await runtime.close();
    }
  });

  it('exits 1 when an applicable family did not run, even if every case passed', async () => {
    const runtime = await startHttpRuntime();
    const dir = mkdtempSync(join(tmpdir(), 'oumv-certify-notrun-'));
    try {
      const code = await certify({
        adapter: 'reference',
        url: runtime.url,
        fixtures: FIXTURES,
        report: join(dir, 'reference.json'),
        minLevel: 1,
        quiet: true,
      });
      const report = JSON.parse(readFileSync(join(dir, 'reference.json'), 'utf-8'));
      expect(report.failed).toBe(0);
      expect(report.notRun.map((entry: { family: string }) => entry.family)).toEqual(['discoveryCases']);
      expect(code).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      await runtime.close();
    }
  });

  it('handshakes with protocolVersion, which a strict §5.2 runtime requires', async () => {
    const runtime = await startHttpRuntime((request, response) => {
      const params = (request.params ?? {}) as Record<string, unknown>;
      // The raw null-id wire frame (`http-id-null-is-echoed`, fixtures v22) still sends
      // `params: {}`; it is a fixture-file frame, not a certifier handshake.
      if (request.method === 'oumv/handshake' && request.id !== null && !params.protocolVersion) {
        return { jsonrpc: '2.0', id: request.id, error: { code: -32602, message: 'protocolVersion is required' } };
      }
      return response;
    });
    const registry = writeRegistry(runtime.url);
    const dir = mkdtempSync(join(tmpdir(), 'oumv-certify-strict-'));
    try {
      const code = await certify({
        adapter: 'reference',
        url: runtime.url,
        fixtures: FIXTURES,
        report: join(dir, 'reference.json'),
        minLevel: 1,
        quiet: true,
        profile: 'backend',
        discoveryWorkspace: registry.workspace,
        discoveryHome: registry.home,
      });
      const report = JSON.parse(readFileSync(join(dir, 'reference.json'), 'utf-8'));
      expect(report.cases.filter((c: { status: string }) => c.status !== 'passed')).toEqual([]);
      expect(code).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      registry.cleanup();
      await runtime.close();
    }
  });

  it('fails with exit code 1 when the runtime cannot reach the required level', async () => {
    // A runtime that never records traces attains level 2, so a level-3 claim is refused.
    const runtime = await startHttpRuntime((request, response) => {
      const params = (request.params ?? {}) as Record<string, unknown>;
      if (request.method === 'oumv/observe' && params.level === 'L4') {
        return {
          jsonrpc: '2.0',
          id: request.id,
          result: { level: 'L4', data: { traces: [], traceCount: 0 } },
        };
      }
      return response;
    });
    const dir = mkdtempSync(join(tmpdir(), 'oumv-certify-min-'));
    try {
      const code = await certify({
        adapter: 'reference',
        url: runtime.url,
        fixtures: FIXTURES,
        report: join(dir, 'reference.json'),
        minLevel: 3,
        quiet: true,
      });
      expect(code).toBe(1);
      const report = JSON.parse(readFileSync(join(dir, 'reference.json'), 'utf-8'));
      expect(report.attainedLevel).toBe(2);
      expect(report.levels['3']).toBe('failed');
    } finally {
      rmSync(dir, { recursive: true, force: true });
      await runtime.close();
    }
  });
});

describe('oumv-lint-adapter', () => {
  const schema = JSON.parse(readFileSync(join(SCHEMAS, 'adapter.json'), 'utf-8'));

  it('accepts a manifest that satisfies the adapter contract', async () => {
    const result = await lintAdapterManifest(
      {
        identity: { id: 'backend/fastapi', name: 'FastAPI adapter', version: '0.3.0' },
        profiles: ['backend'],
        capabilities: [
          {
            name: 'observe.runtime_state',
            constraints: { developmentOnly: true, resourceTypes: ['route'] },
            conformanceLevel: 3,
          },
        ],
      },
      schema
    );
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('rejects a manifest with a bad id and missing capabilities', async () => {
    const result = await lintAdapterManifest(
      { identity: { id: 'FastAPI', name: 'x', version: '1' }, profiles: [] },
      schema
    );
    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toContain('identity/id');
    expect(result.errors.join('\n')).toContain('capabilities');
  });
});
