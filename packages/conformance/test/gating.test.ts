import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import {
  defaultMarkers,
  loadFixtures,
  MANDATORY_CAPABILITIES,
  runFixtureSuite,
  type JsonRpcRequest,
  type JsonRpcResponse,
} from '../src/fixtures.js';
import { memoryTransport } from '../src/transports.js';
import { REFERENCE_SOURCE, occToken, referenceRuntime } from './helpers/reference-runtime.js';

const FIXTURES = resolve(__dirname, '../../../fixtures/conformance-cases.json');
const markers = defaultMarkers({ editVersion: occToken(REFERENCE_SOURCE) });

/** The reference runtime with its handshake capabilities rewritten. */
function withCapabilities(
  rewrite: (capabilities: Record<string, unknown>) => Record<string, unknown>
): (request: JsonRpcRequest) => JsonRpcResponse {
  return (request) => {
    const response = referenceRuntime(request);
    if (request.method !== 'oumv/handshake' || !response.result) return response;
    const result = response.result as Record<string, unknown>;
    return {
      ...response,
      result: { ...result, capabilities: rewrite({ ...(result.capabilities as Record<string, unknown>) }) },
    };
  };
}

/** The OCC-gated cases at Level 2+ — the ones Level 2 certifies (§10.1). */
const occCaseIds = (): string[] => {
  const spec = loadFixtures(FIXTURES);
  return [...spec.cases, ...(spec.capabilityCases ?? [])]
    .filter((c) => c.requiresCapability === 'mutate.occ' && c.level >= 2)
    .map((c) => c.id);
};

describe('mandatory OCC gating (spec §10.1, revision v1.21)', () => {
  it('lists mutate.occ as the mandatory read-write capability', () => {
    expect(MANDATORY_CAPABILITIES).toContain('mutate.occ');
    expect(occCaseIds().length).toBeGreaterThan(10);
  });

  it('fails, not drops, the OCC cases of a read-write runtime that does not advertise mutate', async () => {
    const spec = loadFixtures(FIXTURES);
    const transport = memoryTransport(
      withCapabilities(({ mutate: _mutate, ...rest }) => rest)
    );
    const report = await runFixtureSuite(transport, spec, markers, { adapterName: 'no-mutate' });

    const ids = new Set(report.cases.map((c) => c.id));
    for (const id of occCaseIds()) expect(ids, id).toContain(id);
    const occFailures = report.cases.filter((c) => occCaseIds().includes(c.id));
    expect(occFailures.every((c) => c.status === 'failed')).toBe(true);
    expect(occFailures[0].error).toMatch(/mutate\.occ is not advertised/);
    // Level 1 does not certify mutations: its OCC-gated case is still dropped.
    expect(ids.has('missing-resource-rejected')).toBe(false);
    expect(report.attainedLevel).toBe(1);
    expect(report.levels['2']).toBe('failed');
  });

  it('still drops the OCC cases of a declared read-only deployment (§8.5)', async () => {
    const spec = loadFixtures(FIXTURES);
    const transport = memoryTransport(
      withCapabilities(({ mutate: _mutate, verify: _verify, ...rest }) => ({ ...rest, readOnly: true }))
    );
    const report = await runFixtureSuite(transport, spec, markers, { adapterName: 'read-only' });
    const ids = new Set(report.cases.map((c) => c.id));
    for (const id of occCaseIds()) expect(ids.has(id), id).toBe(false);
    // The read-only family runs instead and asserts the absent methods.
    expect(ids).toContain('read-only-apply-edit-not-registered');
  });

  it('records the gated cases as failed when the capability probe handshake errors', async () => {
    const spec = loadFixtures(FIXTURES);
    const transport = memoryTransport((request) =>
      request.method === 'oumv/handshake'
        ? { jsonrpc: '2.0', id: request.id, error: { code: -32603, message: 'boom' } }
        : referenceRuntime(request)
    );
    const report = await runFixtureSuite(transport, spec, markers, { adapterName: 'broken-handshake' });
    const gated = spec.cases.filter((c) => c.requiresCapability).map((c) => c.id);
    for (const id of gated) {
      const result = report.cases.find((c) => c.id === id);
      expect(result, id).toBeTruthy();
      expect(result!.status).toBe('failed');
      expect(result!.error).toMatch(/capability probe handshake failed: -32603/);
    }
    expect(report.notRun?.map((n) => n.family)).toContain('capabilityCases');
  });
});

describe('report honesty', () => {
  it('records the negotiated wire version, not the fixture ceiling', async () => {
    const spec = loadFixtures(FIXTURES);
    const transport = memoryTransport((request) => referenceRuntime(request));
    const report = await runFixtureSuite(transport, spec, markers, {
      adapterName: 'older-wire',
      negotiatedVersion: '1.6.0',
    });
    expect(spec.protocolVersion).toBe('1.11.0');
    expect(report.specVersion).toBe('1.6.0');
  });

  it('measures the rate limit against the GRANTED budget, which may be stricter', async () => {
    const spec = loadFixtures(FIXTURES);
    const rateCase = spec.sessionCases!.find((c) => c.id === 'rate-limited-answers-retry-after')!;
    expect(rateCase.rateLimitRequests).toBe(3);
    // The runtime grants (and enforces) 2 when 3 are requested: tighter, never looser.
    const transport = memoryTransport((request) => {
      const params = (request.params ?? {}) as Record<string, unknown>;
      if (request.method === 'oumv/handshake' && typeof params.rateLimitRequests === 'number') {
        return referenceRuntime({ ...request, params: { ...params, rateLimitRequests: params.rateLimitRequests - 1 } });
      }
      return referenceRuntime(request);
    });
    const report = await runFixtureSuite(
      transport,
      { ...spec, cases: [], capabilityCases: [], sessionCases: [rateCase] },
      markers,
      { adapterName: 'strict-rate-limit', capabilities: { sessions: { rateLimit: true } } }
    );
    expect(report.cases).toEqual([{ id: rateCase.id, level: rateCase.level, status: 'passed' }]);
  });
});
