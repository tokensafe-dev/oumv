import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Ajv2020Module from 'ajv/dist/2020.js';
import {
  ApplyEditBatchParamsSchema,
  ApplyEditParamsSchema,
  ApplyEditResultSchema,
  BuildParamsSchema,
  BuildResultSchema,
  CancelParamsSchema,
  CancelResultSchema,
  GetSourceParamsSchema,
  GetSourceResultSchema,
  IndexParamsSchema,
  IndexResultSchema,
  ObserveParamsSchema,
  ObserveResultSchema,
  OumvHandshakeParamsSchema,
  OumvHandshakeResultSchema,
  PreviewEditParamsSchema,
  PreviewEditResultSchema,
  QueryParamsSchema,
  QueryResultSchema,
  UnderstandParamsSchema,
  UnderstandResultSchema,
  VerifyParamsSchema,
  VerifyResultSchema,
} from '@oumv/schema';
import { defaultMarkers, loadFixtures, substituteMarkers } from '../src/fixtures.js';

/**
 * The JSON Schemas (`schemas/*.json`) and the Zod schemas (`@oumv/schema`) describe
 * the same wire. Every frozen wire capture and every fixture request that is meant
 * to succeed must therefore pass BOTH — a payload one accepts and the other refuses
 * is drift, whichever side is wrong.
 */

const Ajv2020 = (Ajv2020Module as any).default ?? Ajv2020Module;

/** The slice of a Zod schema this suite uses (zod is a dependency of @oumv/schema only). */
interface ZodTypeAny {
  safeParse(value: unknown): { success: true } | { success: false; error: { issues: unknown[] } };
}
const ROOT = resolve(__dirname, '../../..');
const load = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf-8'));

function compileDef(file: string, def: string) {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  return ajv.compile({ $defs: load(`schemas/${file}`).$defs, $ref: `#/$defs/${def}` });
}

interface MethodContract {
  file: string;
  request: string;
  response: string;
  params: (params: Record<string, unknown>) => ZodTypeAny;
  result?: ZodTypeAny;
}

const CONTRACTS: Record<string, MethodContract> = {
  'oumv/handshake': {
    file: 'oumv-handshake.json',
    request: 'Request',
    response: 'Response',
    params: () => OumvHandshakeParamsSchema,
    result: OumvHandshakeResultSchema,
  },
  'oumv/observe': {
    file: 'oumv-observe.json',
    request: 'Request',
    response: 'Response',
    params: () => ObserveParamsSchema,
    result: ObserveResultSchema,
  },
  'oumv/understand': { file: 'oumv-understand.json', request: 'Request', response: 'Response', params: () => UnderstandParamsSchema, result: UnderstandResultSchema },
  'oumv/getSource': {
    file: 'oumv-mutate.json',
    request: 'GetSourceRequest',
    response: 'GetSourceResponse',
    params: () => GetSourceParamsSchema,
    result: GetSourceResultSchema,
  },
  'oumv/applyEdit': {
    file: 'oumv-mutate.json',
    request: 'ApplyEditRequest',
    response: 'ApplyEditResponse',
    params: (params) => ('edits' in params ? ApplyEditBatchParamsSchema : ApplyEditParamsSchema),
    result: ApplyEditResultSchema,
  },
  'oumv/verify': {
    file: 'oumv-verify.json',
    request: 'Request',
    response: 'Response',
    params: () => VerifyParamsSchema,
    result: VerifyResultSchema,
  },
  'oumv/previewEdit': {
    file: 'oumv-preview.json',
    request: 'Request',
    response: 'Response',
    params: () => PreviewEditParamsSchema,
    result: PreviewEditResultSchema,
  },
  'oumv/index': { file: 'oumv-index.json', request: 'Request', response: 'Response', params: () => IndexParamsSchema, result: IndexResultSchema },
  'oumv/query': { file: 'oumv-query.json', request: 'Request', response: 'Response', params: () => QueryParamsSchema, result: QueryResultSchema },
  'oumv/build': { file: 'oumv-build.json', request: 'Request', response: 'Response', params: () => BuildParamsSchema, result: BuildResultSchema },
  'oumv/cancel': { file: 'oumv-cancel.json', request: 'Request', response: 'Response', params: () => CancelParamsSchema, result: CancelResultSchema },
};

function zodIssues(schema: ZodTypeAny, value: unknown): string {
  const parsed = schema.safeParse(value);
  return parsed.success ? '' : JSON.stringify(parsed.error.issues);
}

interface WireCapture {
  method: string;
  cases: Array<{
    name: string;
    request: { params?: Record<string, unknown> };
    response: { result?: unknown; error?: unknown };
  }>;
}

const captures = (['backend', 'frontend'] as const).flatMap((profile) =>
  readdirSync(join(ROOT, 'examples/wire', profile))
    .filter((file) => file.endsWith('.json'))
    .map((file) => [`${profile}/${file}`, load(`examples/wire/${profile}/${file}`) as WireCapture] as const)
);

describe('JSON Schema ↔ Zod parity on golden wire captures', () => {
  it.each(captures)('%s passes both schemas', (_name, capture) => {
    const contract = CONTRACTS[capture.method];
    expect(contract, capture.method).toBeTruthy();
    const validateRequest = compileDef(contract.file, contract.request);
    const validateResponse = compileDef(contract.file, contract.response);
    for (const entry of capture.cases) {
      const params = entry.request.params ?? {};
      expect(validateRequest(params), `${entry.name} JSON request`).toBe(true);
      expect(zodIssues(contract.params(params), params), `${entry.name} Zod request`).toBe('');
      if (entry.response.error || !contract.result) continue;
      expect(validateResponse(entry.response.result), `${entry.name} JSON response`).toBe(true);
      expect(zodIssues(contract.result, entry.response.result), `${entry.name} Zod response`).toBe('');
    }
  });
});

describe('JSON Schema ↔ Zod parity on fixture requests', () => {
  const spec = loadFixtures(join(ROOT, 'fixtures/conformance-cases.json'));
  const markers = defaultMarkers({
    editVersion: `sha256:${'1'.repeat(64)}`,
    workspaceVersion: `sha256:${'2'.repeat(64)}`,
  });
  // Requests meant to succeed: an expected error may be a deliberately malformed request.
  const requests = [...spec.cases, ...(spec.capabilityCases ?? [])].filter(
    (c) => !c.expectError && CONTRACTS[c.method]
  );

  it('covers the mutating and observing methods', () => {
    const methods = new Set(requests.map((c) => c.method));
    for (const method of ['oumv/handshake', 'oumv/observe', 'oumv/getSource', 'oumv/applyEdit', 'oumv/verify']) {
      expect(methods, method).toContain(method);
    }
  });

  it.each(requests.map((c) => [c.id, c] as const))('%s request passes both schemas', (_id, testCase) => {
    const contract = CONTRACTS[testCase.method];
    const params = substituteMarkers(testCase.params, markers);
    const validateRequest = compileDef(contract.file, contract.request);
    expect(validateRequest(params), JSON.stringify(validateRequest.errors)).toBe(true);
    expect(zodIssues(contract.params(params), params)).toBe('');
  });
});

describe('Zod contract regressions from the v1.21 audit', () => {
  it('observe accepts target/limit/cursor and defaults format to json (§4.1)', () => {
    const parsed = ObserveParamsSchema.parse({ level: 'L1', target: '/', limit: 2, cursor: '2' });
    expect(parsed).toMatchObject({ level: 'L1', format: 'json', target: '/', limit: 2, cursor: '2' });
  });

  it('getSource takes path, not filePath (§4.3)', () => {
    expect(GetSourceParamsSchema.safeParse({ path: 'src/a.ts', startLine: 1 }).success).toBe(true);
    expect(GetSourceParamsSchema.safeParse({ filePath: 'src/a.ts' }).success).toBe(false);
  });

  it('a batch applyEdit refuses an inline verify instead of stripping it (§3.1 rule 6)', () => {
    const batch = { edits: [{ path: 'a.ts', mode: 'create', replacement: 'x' }] };
    expect(ApplyEditBatchParamsSchema.safeParse(batch).success).toBe(true);
    expect(ApplyEditBatchParamsSchema.safeParse({ ...batch, verify: { target: 'GET /' } }).success).toBe(false);
    // The single-edit form keeps it.
    const single = ApplyEditParamsSchema.parse({
      path: 'a.ts',
      replacement: 'x',
      expectedVersion: `sha256:${'a'.repeat(64)}`,
      verify: { target: 'GET /health' },
    });
    expect(single.verify).toEqual({ target: 'GET /health' });
  });

  it('a read-only handshake (no mutate, no verify) is valid; profile and rateLimit are kept (§8.5)', () => {
    const result = OumvHandshakeResultSchema.parse({
      protocolVersion: '1.10.0',
      profile: 'backend',
      sessionId: 'sess-1',
      rateLimit: { requests: 3, windowSeconds: 60 },
      runtimeInfo: { name: 'r', version: '1', workspaceRoot: '/workspace/app' },
      capabilities: { readOnly: true, observe: { levels: ['L0', 'L1'], formats: ['json'] } },
    });
    expect(result.profile).toBe('backend');
    expect(result.rateLimit).toEqual({ requests: 3, windowSeconds: 60 });
    expect(result.capabilities.readOnly).toBe(true);
    expect(OumvHandshakeParamsSchema.parse({ protocolVersion: '1.10.0', rateLimitRequests: 3 }).rateLimitRequests).toBe(3);
  });

  it('verify: steps carry no id, timings/scope are required, dbDiff.queries is a count', () => {
    expect(VerifyParamsSchema.safeParse({ steps: [{ target: 'POST /a' }, { target: 'GET /a' }] }).success).toBe(true);
    expect(VerifyParamsSchema.safeParse({}).success).toBe(false);
    const timings = { t_action_ms: 1, t_schema_ms: 0, t_propagation_ms: 0, t_dom_ms: 0, t_total_ms: 1 };
    const scope = { dispatch: 'in-process' as const, checked: ['status'], notExecuted: [], notSupported: [] };
    const base = { status: 'passed', diff: {}, durationMs: 1, timings, scope };
    expect(VerifyResultSchema.safeParse({ ...base, dbDiff: { rollback: true, queries: 2 } }).success).toBe(true);
    expect(VerifyResultSchema.safeParse({ ...base, dbDiff: { rollback: true, queries: ['select 1'] } }).success).toBe(false);
    const { timings: _t, ...withoutTimings } = base;
    expect(VerifyResultSchema.safeParse(withoutTimings).success).toBe(false);
  });

  it('applyEdit results for delete/rename carry deleted/newPath and may omit newVersion', () => {
    expect(ApplyEditResultSchema.safeParse({ status: 'APPLIED', path: 'a.ts', deleted: true }).success).toBe(true);
    expect(
      ApplyEditResultSchema.safeParse({
        status: 'APPLIED',
        path: 'a.ts',
        newPath: 'b.ts',
        newVersion: `sha256:${'b'.repeat(64)}`,
      }).success
    ).toBe(true);
  });

  it('validates semver on handshake versions and sha256 on applyEdit expectedVersion', () => {
    expect(OumvHandshakeParamsSchema.safeParse({ protocolVersion: '1.11.0', minVersion: '1.0.0' }).success).toBe(true);
    expect(OumvHandshakeParamsSchema.safeParse({ protocolVersion: 'not-semver' }).success).toBe(false);
    expect(OumvHandshakeParamsSchema.safeParse({ protocolVersion: '1.11.0', minVersion: 'v1.0.0' }).success).toBe(false);
    expect(ApplyEditParamsSchema.safeParse({ path: 'a.ts', expectedVersion: 'bad-token' }).success).toBe(false);
    expect(ApplyEditParamsSchema.safeParse({ path: 'a.ts', expectedVersion: `sha256:${'a'.repeat(64)}` }).success).toBe(true);
    expect(PreviewEditParamsSchema.safeParse({ path: 'a.ts', expectedVersion: 'bad-token' }).success).toBe(false);
    const hsBase = {
      profile: 'backend' as const,
      sessionId: 's1',
      runtimeInfo: { name: 'r', version: '1', workspaceRoot: '/ws' },
      capabilities: { observe: { levels: ['L0'], formats: ['json'] } },
    };
    expect(OumvHandshakeResultSchema.safeParse({ ...hsBase, protocolVersion: 'not-semver' }).success).toBe(false);
    expect(OumvHandshakeResultSchema.safeParse({ ...hsBase, protocolVersion: '1.11.0', negotiatedVersion: 'v1.11.0' }).success).toBe(false);
    const timings = { t_action_ms: 1, t_schema_ms: 0, t_propagation_ms: 0, t_dom_ms: 0, t_total_ms: 1 };
    const scope = { dispatch: 'in-process' as const, checked: ['status'], notExecuted: [], notSupported: [] };
    expect(VerifyResultSchema.safeParse({
      status: 'passed', diff: {}, durationMs: 1, timings, scope,
      browserTelemetry: { errors: [{ timestamp: 1 }], networkErrors: [{ status: 500 }] },
    }).success).toBe(true);
    expect(ApplyEditParamsSchema.safeParse({
      path: 'a.ts',
      replacement: 'x',
      verify: { target: 'POST /x', sandbox: { mode: 'ephemeral' }, sandboxSession: 'sb-1', traceparent: '00-00-00-00', sideEffects: { mode: 'fail_closed' } },
    }).success).toBe(true);
  });
});
