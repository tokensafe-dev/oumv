import { describe, expect, it } from 'vitest';
import { readFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import Ajv2020Module from 'ajv/dist/2020.js';
import {
  defaultMarkers,
  loadFixtures,
  runFixtureSuite,
  runProductionCases,
  runProductionSuite,
  type JsonRpcRequest,
  type JsonRpcResponse,
  type StatusTransport,
} from '../src/fixtures.js';
import { httpTransport, memoryTransport, stdioTransport, wsTransport } from '../src/transports.js';
import {
  REFERENCE_SOURCE,
  occToken,
  referenceRuntime,
  startHttpRuntime,
  startWsRuntime,
  wireEnvelopeError,
} from './helpers/reference-runtime.js';

const Ajv2020 = (Ajv2020Module as any).default ?? Ajv2020Module;

const FIXTURES = resolve(__dirname, '../../../fixtures/conformance-cases.json');
const REPORT_SCHEMA = JSON.parse(
  readFileSync(resolve(__dirname, '../../../schemas/conformance-report.json'), 'utf-8')
);

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validateReport = ajv.compile(REPORT_SCHEMA);

// The OCC version of the edit target, as `oumv-certify` derives it via getSource.
const markers = defaultMarkers({ editVersion: occToken(REFERENCE_SOURCE) });

function reportErrors(): string[] {
  return (validateReport.errors ?? []).map((error: any) => `${error.instancePath}: ${error.message}`);
}

describe('fixture-driven conformance runner', () => {
  it('certifies a compliant runtime at level 3 and emits a schema-valid report', async () => {
    const spec = loadFixtures(FIXTURES);
    const transport = memoryTransport((request) => referenceRuntime(request));

    const report = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'reference',
      negotiatedVersion: '1.6.0',
    });

    // The suite handshakes when the caller passes no capabilities, so the report also
    // carries the capability family the reference runtime advertises.
    expect(report.total).toBe(report.cases.length);
    expect(report.total).toBeGreaterThanOrEqual(spec.cases.length);
    expect(report.failed).toBe(0);
    expect(report.attainedLevel).toBe(3);
    expect(report.levels).toEqual({ 1: 'passed', 2: 'passed', 3: 'passed' });
expect(report.fixtureVersion).toBe(33);
    // The report names the wire version the run negotiated, not the fixture ceiling.
    expect(report.specVersion).toBe('1.6.0');
    expect(report.familyCoverage?.cases).toBe('ran');
    expect(report.familyCoverage?.pushCases).toBe('n/a');
    expect(report.familyCoverage?.discoveryCases).toBe('notRun');
    expect(report.notRun?.map((entry) => entry.family)).toEqual(['discoveryCases']);
    expect(validateReport(report), reportErrors().join('; ')).toBe(true);
  });

  it('runs the opt-in timeout family only when the certifier asks', async () => {
    const spec = loadFixtures(FIXTURES);
    const transport = memoryTransport((request) => referenceRuntime(request));

    const without = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'reference', negotiatedVersion: '1.11.0',
    });
    const withFlag = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'reference', negotiatedVersion: '1.11.0', timeoutCases: true,
    });
    const timeoutCase = withFlag.cases.find((c) => c.id === 'timeout-answers-runtime-unavailable');
    expect(timeoutCase?.status).toBe('passed');
  });

  it('runs the auth family only on a status-capable transport and proves the refusal', async () => {
    const spec = loadFixtures(FIXTURES);
    const seen: string[] = [];
    const transport: StatusTransport = {
      name: 'fake-http',
      request: async (request) => referenceRuntime(request),
      requestWithStatus: async (_request, options) => {
        const auth = options?.omitAuth
          ? 'missing'
          : options?.headers?.['X-OUMV-Session-Token']
            ? 'invalid'
            : 'wrong-scheme';
        seen.push(auth);
        return {
          status: 401,
          response: { jsonrpc: '2.0', id: null, error: { code: -32007, message: 'PERMISSION_DENIED' } },
        };
      },
    };

    const report = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'fake-http',
      negotiatedVersion: '1.6.0',
      auth: true,
    });

    const authResults = report.cases.filter((c) => c.id.startsWith('auth-'));
    expect(authResults.map((c) => c.id).sort()).toEqual([
      'auth-invalid-token-is-refused',
      'auth-missing-token-is-refused',
      'auth-wrong-scheme-is-refused',
    ]);
    expect(authResults.every((r) => r.status === 'passed')).toBe(true);
    expect(seen.sort()).toEqual(['invalid', 'missing', 'wrong-scheme']);
    // Everything else still goes through the ordinary request path.
    expect(report.cases.filter((c) => !c.id.startsWith('auth-') && c.status === 'failed')).toEqual([]);
  });

  it('runs the Host/Origin family only when requested and proves each refusal', async () => {
    const spec = loadFixtures(FIXTURES);
    const seen: Array<{ origin?: string; host?: string }> = [];
    const transport: StatusTransport = {
      name: 'fake-http',
      request: async (request) => referenceRuntime(request),
      requestWithStatus: async (request, options) => {
        const headers = options?.headers ?? {};
        seen.push({ origin: headers.Origin, host: headers.Host });
        if (headers.Origin === 'http://localhost:5173') {
          return {
            status: 200,
            response: {
              jsonrpc: '2.0',
              id: request.id,
              result: { level: 'L0', format: 'yaml', data: {} },
            },
          };
        }
        if (headers.Origin || headers.Host) {
          const reason = headers.Host ? 'host_not_allowed' : 'origin_not_allowed';
          return {
            status: 403,
            response: {
              jsonrpc: '2.0',
              id: null,
              error: { code: -32007, message: 'PERMISSION_DENIED', data: { reason } },
            },
          };
        }
        return { status: 200, response: referenceRuntime(request) };
      },
    };

    const skipped = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'fake-http',
      negotiatedVersion: '1.6.0',
    });
    expect(skipped.cases.filter((c) => c.id.startsWith('cross-site-'))).toEqual([]);

    const report = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'fake-http',
      negotiatedVersion: '1.6.0',
      crossSite: true,
    });
    const results = report.cases.filter((c) => c.id.startsWith('cross-site-'));
    expect(results.map((c) => c.id).sort()).toEqual([
      'cross-site-foreign-origin-is-refused',
      'cross-site-loopback-control-is-served',
      'cross-site-null-origin-is-refused',
      'cross-site-rebound-host-is-refused',
    ]);
    expect(results.every((c) => c.status === 'passed')).toBe(true);
    expect(report.familyCoverage?.crossSiteCases).toBe('ran');
    expect(seen.some((probe) => probe.host === 'evil.example')).toBe(true);
  });

  it('runs the browser family only when a page is attached, and drops it otherwise', async () => {
    const spec = loadFixtures(FIXTURES);
    const capabilities = {
      mutate: { ephemeralDispatch: true },
      verify: { surfaceDiff: true },
    };
    const transport = memoryTransport((request) => {
      if (request.method === 'oumv/observe' && request.params?.level === 'L1') {
        return {
          jsonrpc: '2.0' as const,
          id: request.id,
          result: { level: 'L1', format: 'json', data: { elements: [{ id: 'btn-inc', tag: 'button' }] } },
        };
      }
      if (request.method === 'oumv/observe' && request.params?.level === 'L4') {
        return {
          jsonrpc: '2.0' as const,
          id: request.id,
          result: { level: 'L4', format: 'json', data: { browserConnected: true, traces: [{ type: 'click' }] } },
        };
      }
      if (request.method === 'oumv/verify') {
        return {
          jsonrpc: '2.0' as const,
          id: request.id,
          result: { status: 'passed', surfaceDiff: [], timings: { t_total_ms: 1 }, scope: { checked: ['dom'] } },
        };
      }
      return referenceRuntime(request);
    });

    const withoutPage = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'no-page',
      negotiatedVersion: '1.6.0',
      capabilities,
    });
    expect(withoutPage.cases.filter((c) => c.id.startsWith('browser-'))).toEqual([]);

    const withPage = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'with-page',
      negotiatedVersion: '1.6.0',
      capabilities,
      browser: true,
    });
    const browserResults = withPage.cases.filter((c) => c.id.startsWith('browser-'));
    expect(browserResults.map((c) => c.id).sort()).toEqual([
      'browser-l4-records-dom-traces',
      'browser-observe-l1-lists-elements',
      'browser-verify-dispatches-a-dom-action',
    ]);
    expect(browserResults.every((r) => r.status === 'passed')).toBe(true);
  });

  it('runs the policy family only against a target built with the policy off', async () => {
    const spec = loadFixtures(FIXTURES);
    const capabilities = { observeQuery: { readOnly: true } };
    const transport = memoryTransport((request) => {
      if (request.method === 'oumv/query') {
        return {
          jsonrpc: '2.0' as const,
          id: request.id,
          error: {
            code: -32007,
            message: 'PERMISSION_DENIED: query is disabled by workspace policy',
            data: { reason: 'query_disabled' },
          },
        };
      }
      return referenceRuntime(request);
    });

    const policyOn = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'policy-on',
      negotiatedVersion: '1.6.0',
      capabilities,
    });
    expect(policyOn.cases.filter((c) => c.id.startsWith('policy-'))).toEqual([]);

    const policyOff = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'policy-off',
      negotiatedVersion: '1.6.0',
      capabilities,
      policy: true,
    });
    const policyResults = policyOff.cases.filter((c) => c.id.startsWith('policy-'));
    expect(policyResults.map((c) => c.id).sort()).toEqual([
      'policy-observe-is-unaffected',
      'policy-query-disabled-is-refused',
    ]);
    expect(policyResults.every((r) => r.status === 'passed')).toBe(true);
    // The query capability cases require the permission this run switches off, so a
    // policy-off certificate cannot carry them — the policy cases prove the refusal.
    expect(policyOff.cases.filter((c) => c.id.startsWith('query-'))).toEqual([]);
  });

  it('fails an auth case honestly when the binding answers a non-refusal status', async () => {
    const spec = loadFixtures(FIXTURES);
    const transport: StatusTransport = {
      name: 'leaky-http',
      request: async (request) => referenceRuntime(request),
      requestWithStatus: async (request) => ({
        status: 200,
        response: referenceRuntime(request),
      }),
    };

    const report = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'leaky-http',
      negotiatedVersion: '1.6.0',
      auth: true,
    });

    const failed = report.cases.filter((c) => c.id.startsWith('auth-') && c.status === 'failed');
    expect(failed).toHaveLength(3);
    expect(failed[0].error).toContain('expected HTTP 401');
  });

  it('omits the auth family when the certifier did not enable it', async () => {
    const spec = loadFixtures(FIXTURES);
    const transport = memoryTransport((request) => referenceRuntime(request));
    const report = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'reference',
      negotiatedVersion: '1.6.0',
    });
    expect(report.cases.some((c) => c.id.startsWith('auth-'))).toBe(false);
  });

  it('caps the attained level when a level-2 case fails and still reports honestly', async () => {
    const spec = loadFixtures(FIXTURES);
    const transport = memoryTransport((request) => {
      if (request.method === 'oumv/observe' && (request.params as any)?.level === 'L2') {
        return {
          jsonrpc: '2.0',
          id: request.id,
          error: { code: -32006, message: 'UNSUPPORTED: no contract discovery' },
        } as JsonRpcResponse;
      }
      return referenceRuntime(request);
    });

    const report = await runFixtureSuite(transport, spec, markers, { adapterName: 'broken' });

    expect(report.attainedLevel).toBe(1);
    expect(report.levels['2']).toBe('failed');
    const failedCase = report.cases.find((c) => c.id === 'observe-l2-returns-targeted-contract');
    expect(failedCase?.status).toBe('failed');
    expect(failedCase?.error).toContain('expected success, got error -32006');
    expect(validateReport(report), reportErrors().join('; ')).toBe(true);
  });

  it('executes the fixtures over HTTP', async () => {
    const runtime = await startHttpRuntime();
    try {
      const spec = loadFixtures(FIXTURES);
      const report = await runFixtureSuite(httpTransport({ url: runtime.url }), spec, markers, {
        adapterName: 'reference-http',
        environment: { transport: 'http' },
      });
      expect(report.passed).toBe(report.total);
      expect(report.attainedLevel).toBe(3);
      expect(validateReport(report), reportErrors().join('; ')).toBe(true);
    } finally {
      await runtime.close();
    }
  });

  it('runs the opt-in If-Match lease family only when the certifier asks (§4.3)', async () => {
    const runtime = await startHttpRuntime();
    try {
      const spec = loadFixtures(FIXTURES);
      const without = await runFixtureSuite(httpTransport({ url: runtime.url }), spec, markers, {
        adapterName: 'reference-http',
      });
      // Reading the header is a MAY: unasked, the family does not apply.
      expect(without.cases.some((c) => c.id.startsWith('apply-edit-if-match-lease'))).toBe(false);
      expect(without.familyCoverage?.leaseCases).toBe('n/a');
      // `n/a`, not `notRun`: the family never applied, so the report stays complete.
      expect((without.notRun ?? []).map((entry) => entry.family)).not.toContain('leaseCases');

      const withLease = await runFixtureSuite(httpTransport({ url: runtime.url }), spec, markers, {
        adapterName: 'reference-http',
        lease: true,
      });
      const leaseCases = withLease.cases.filter((c) => c.id.startsWith('apply-edit-if-match-lease'));
      expect(leaseCases.map((c) => c.id).sort()).toEqual([
        'apply-edit-if-match-lease-applies',
        'apply-edit-if-match-lease-stale-rejected',
      ]);
      expect(leaseCases.every((c) => c.status === 'passed')).toBe(true);
      expect(withLease.familyCoverage?.leaseCases).toBe('ran');
      expect(withLease.passed).toBe(withLease.total);
    } finally {
      await runtime.close();
    }
  });

  it('executes the fixtures over WebSocket', async () => {
    const runtime = await startWsRuntime();
    const transport = wsTransport({ url: runtime.url });
    try {
      const spec = loadFixtures(FIXTURES);
      const report = await runFixtureSuite(transport, spec, markers, {
        adapterName: 'reference-ws',
        environment: { transport: 'ws' },
      });
      expect(report.passed).toBe(report.total);
      expect(report.attainedLevel).toBe(3);
    } finally {
      await transport.close?.();
      await runtime.close();
    }
  });

  it('speaks newline-delimited JSON-RPC over stdio', async () => {
    const script = `
      const readline = require('node:readline');
      const rl = readline.createInterface({ input: process.stdin });
      rl.on('line', (line) => {
        const req = JSON.parse(line);
        let response;
        if (req.method === 'oumv/handshake') {
          response = { jsonrpc: '2.0', id: req.id, result: {
            protocolVersion: '1.1.0', profile: 'backend', sessionId: 'sess-stdio',
            runtimeInfo: { name: 'stdio', version: '0.0.1' }, capabilities: {} } };
        } else {
          response = { jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'METHOD_NOT_FOUND' } };
        }
        process.stdout.write(JSON.stringify(response) + '\\n');
      });
    `;
    const transport = stdioTransport({ command: process.execPath, args: ['-e', script] });
    try {
      const handshake = await transport.request({ jsonrpc: '2.0', id: 1, method: 'oumv/handshake', params: {} });
      expect((handshake.result as Record<string, unknown> | undefined)?.sessionId).toBe('sess-stdio');

      const unknown = await transport.request({ jsonrpc: '2.0', id: 2, method: 'oumv/nope', params: {} });
      expect(unknown.error?.code).toBe(-32601);
    } finally {
      transport.close?.();
    }
  });

  it('runs a subset spec with preconditions over HTTP', async () => {
    const runtime = await startHttpRuntime();
    const dir = mkdtempSync(join(tmpdir(), 'oumv-fixtures-'));
    try {
      const path = join(dir, 'subset.json');
      const { writeFileSync } = await import('node:fs');
      writeFileSync(
        path,
        JSON.stringify({
          protocolVersion: '1.11.0',
          fixtureVersion: 30,
          cases: [
            { id: 'handshake', level: 1, method: 'oumv/handshake', params: {}, expectResultFields: ['sessionId'] },
            {
              id: 'l4-needs-execution',
              level: 3,
              method: 'oumv/observe',
              params: { level: 'L4' },
              preconditions: ['verify'],
              expectArrayField: 'data.traces',
            },
          ],
        })
      );
      const spec = loadFixtures(path);
      const report = await runFixtureSuite(httpTransport({ url: runtime.url }), spec, markers, {
        adapterName: 'subset',
      });
      expect(report.total).toBe(2);
      expect(report.passed).toBe(2);
      // A level-3-only case does not certify level 3 without level 2 coverage.
      expect(report.attainedLevel).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      await runtime.close();
    }
  });

  it('reports a transport failure instead of throwing', async () => {
    const spec = loadFixtures(FIXTURES);
    const transport = memoryTransport((request) => ({
      jsonrpc: '2.0',
      id: request.id,
      error: { code: -32008, message: 'RUNTIME_UNAVAILABLE: offline' },
    }));
    const report = await runFixtureSuite(transport, spec, markers, { adapterName: 'offline' });
    expect(report.attainedLevel).toBe(0);
    expect(report.failed).toBe(report.total);
  });
});

describe('stdio transport diagnostics', () => {
  it('surfaces a process that exits without answering', async () => {
    const transport = stdioTransport({
      command: process.execPath,
      args: ['-e', "process.exit(3)"],
      timeoutMs: 2000,
    });
    try {
      const response = await transport.request({ jsonrpc: '2.0', id: 1, method: 'oumv/handshake', params: {} });
      expect(response.error?.code).toBe(-32603);
    } finally {
      transport.close?.();
    }
  }, 10_000);

  it('runs an absence case only when the capability is not advertised', async () => {
    const spec = {
      protocolVersion: '1.10.0',
      fixtureVersion: 21,
      levelDefinitions: { 1: 'x', 2: 'x', 3: 'x' },
      cases: [],
      absenceCases: [
        {
          id: 'absence-probe',
          level: 2,
          absentCapability: 'verify.sandboxRollback',
          profiles: ['backend'],
          method: 'oumv/verify',
          params: { target: 'GET /probe', sandbox: { mode: 'rollback' } },
          expectError: { code: -32006, data: { reason: 'capability_not_advertised' } },
        },
      ],
    } as any;
    const transport = memoryTransport((request) =>
      request.method === 'oumv/verify'
        ? {
            jsonrpc: '2.0',
            id: request.id,
            error: { code: -32006, message: 'UNSUPPORTED_CAPABILITY', data: { reason: 'capability_not_advertised' } },
          }
        : referenceRuntime(request)
    );

    const absent = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'absence',
      profile: 'backend',
      capabilities: { verify: { sandboxRollback: false } },
    });
    expect(absent.cases.map((c) => c.id)).toEqual(['absence-probe']);
    expect(absent.cases[0].status).toBe('passed');

    for (const options of [
      { profile: 'backend', capabilities: { verify: { sandboxRollback: true } } },
      { profile: 'frontend', capabilities: { verify: { sandboxRollback: false } } },
      { profile: 'backend', capabilities: { verify: { sandboxRollback: false }, readOnly: true } },
      { profile: undefined, capabilities: { verify: { sandboxRollback: false } } },
    ]) {
      const skipped = await runFixtureSuite(transport, spec, markers, { adapterName: 'absence', ...options });
      expect(skipped.cases).toEqual([]);
    }
  });

  it('proves the §9.2 registry entry only when the certifier supplies the workspace', async () => {
    const spec = loadFixtures(FIXTURES);
    const workspace = mkdtempSync(join(tmpdir(), 'oumv-discovery-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'oumv-discovery-home-'));
    const emptyHome = mkdtempSync(join(tmpdir(), 'oumv-discovery-empty-'));
    try {
      const root = realpathSync(workspace);
      const digest = createHash('sha256').update(root, 'utf8').digest('hex').slice(0, 16);
      mkdirSync(join(home, 'runtimes'), { recursive: true });
      const backendUrl = 'http://127.0.0.1:4711/__oumv/rpc';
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
            url: backendUrl,
            capabilities: { observeLevels: ['L0', 'L1'], transports: ['http'] },
          },
        }),
        { mode: 0o600 }
      );
      const transport = memoryTransport((request) => referenceRuntime(request));
      const report = await runFixtureSuite(transport, spec, markers, {
        adapterName: 'discovery',
        negotiatedVersion: '1.6.0',
        profile: 'backend',
        discovery: { workspace, home, baseUrl: backendUrl },
      });
      const discovery = report.cases.filter((c) => c.id.startsWith('discovery-'));
      expect(discovery.map((c) => c.id)).toEqual(['discovery-descriptor-registers-backend']);
      expect(discovery[0].status).toBe('passed');

      const missing = await runFixtureSuite(transport, spec, markers, {
        adapterName: 'discovery',
        negotiatedVersion: '1.6.0',
        profile: 'backend',
        discovery: { workspace, home: emptyHome, baseUrl: backendUrl },
      });
      const missingCase = missing.cases.find((c) => c.id === 'discovery-descriptor-registers-backend')!;
      expect(missingCase.status).toBe('failed');
      expect(missingCase.error).toContain('was not written');

      const dropped = await runFixtureSuite(transport, spec, markers, {
        adapterName: 'discovery',
        negotiatedVersion: '1.6.0',
        profile: 'backend',
      });
      expect(dropped.cases.some((c) => c.id.startsWith('discovery-'))).toBe(false);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
      rmSync(emptyHome, { recursive: true, force: true });
    }
  });

  it('runs the wire family only on a transport that carries raw frames', async () => {
    const spec = loadFixtures(FIXTURES);
    const rawTransport = {
      name: 'http',
      request: async (request: JsonRpcRequest) => referenceRuntime(request),
      requestRaw: async (payload: string, options?: { headers?: Record<string, string> }) => {
        if (payload.length > 8 * 1024 * 1024) return { status: 413 };
        if (options?.headers?.['Content-Type'] === 'text/plain') {
          return {
            status: 415,
            response: { jsonrpc: '2.0' as const, id: null, error: { code: -32600, message: 'INVALID_REQUEST' } },
          };
        }
        let parsed: any;
        try {
          parsed = JSON.parse(payload);
        } catch {
          return {
            status: 200,
            response: { jsonrpc: '2.0' as const, id: null, error: { code: -32700, message: 'PARSE_ERROR' } },
          };
        }
        if (Array.isArray(parsed)) {
          if (parsed.length === 0) {
            return {
              status: 200,
              response: { jsonrpc: '2.0' as const, id: null, error: { code: -32600, message: 'INVALID_REQUEST' } },
            };
          }
          return {
            status: 200,
            response: parsed.filter((item) => item.id !== undefined).map((item) => referenceRuntime(item)),
          };
        }
        const envelopeError = wireEnvelopeError(parsed);
        if (envelopeError) {
          return { status: 200, response: { jsonrpc: '2.0' as const, id: null, error: envelopeError } };
        }
        if (!parsed.method) {
          return {
            status: 200,
            response: {
              jsonrpc: '2.0' as const,
              id: parsed.id ?? null,
              error: { code: -32600, message: 'INVALID_REQUEST' },
            },
          };
        }
        return { status: 200, response: referenceRuntime(parsed) };
      },
    };
    const report = await runFixtureSuite(rawTransport, spec, markers, {
      adapterName: 'wire',
      negotiatedVersion: '1.6.0',
    });
    const wire = report.cases.filter((c) => c.id.startsWith('http-'));
    expect(wire.map((c) => c.id).sort()).toEqual([
      'http-batch-answers-only-requests',
      'http-batch-with-expired-session-rejected',
      'http-empty-batch-refused',
      'http-id-null-is-echoed',
      'http-id-object-is-invalid-request',
      'http-invalid-json-is-parse-error',
      'http-missing-method-is-invalid-request',
      'http-oversized-body-refused',
      'http-params-null-is-invalid-params',
      'http-wrong-content-type-refused',
    ]);
    expect(wire.filter((c) => c.status === 'failed')).toEqual([]);

    const noRaw = memoryTransport((request) => referenceRuntime(request));
    const dropped = await runFixtureSuite(noRaw, spec, markers, { adapterName: 'wire', negotiatedVersion: '1.6.0' });
    expect(dropped.cases.some((c) => c.id.startsWith('http-'))).toBe(false);
  });

  it('ignores stray stdout noise but never stderr', async () => {
    const script = `
      process.stdout.write('starting up...\\n');
      process.stdin.on('data', (chunk) => {
        for (const line of chunk.toString().split('\\n')) {
          if (!line.trim()) continue;
          const req = JSON.parse(line);
          process.stdout.write('debug: got ' + req.method + '\\n');
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { ok: true } }) + '\\n');
        }
      });
    `;
    const transport = stdioTransport({ command: process.execPath, args: ['-e', script] });
    try {
      const response = await transport.request({ jsonrpc: '2.0', id: 'noise', method: 'oumv/observe', params: {} } as JsonRpcRequest);
      expect((response.result as any).ok).toBe(true);
    } finally {
      transport.close?.();
    }
  }, 10_000);
});

describe('production gate (revision v1.32)', () => {
  it('requires the locked endpoint to refuse and the acknowledged one to serve', async () => {
    const runtime = await startHttpRuntime(referenceRuntime);
    const lockedServer = http.createServer((_req, res) => {
      res.statusCode = 404;
      res.end('not found');
    });
    await new Promise<void>((done) => lockedServer.listen(0, '127.0.0.1', () => done()));
    const address = lockedServer.address();
    const lockedUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/__oumv/rpc`;
    try {
      const spec = loadFixtures(FIXTURES);
      const cases = await runProductionCases(httpTransport({ url: runtime.url }), spec, lockedUrl);
      expect(cases.map((entry) => entry.status)).toEqual(['passed', 'passed']);

      const report = await runProductionSuite(httpTransport({ url: runtime.url }), spec, {
        adapterName: 'reference-production',
        framework: 'reference',
        lockedUrl,
      });
expect(report.fixtureVersion).toBe(33);
      expect(report.failed).toBe(0);
      expect(validateReport(report), reportErrors().join('; ')).toBe(true);
    } finally {
      await new Promise<void>((done) => lockedServer.close(() => done()));
      await runtime.close();
    }
  });
});
