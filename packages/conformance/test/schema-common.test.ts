import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Ajv2020Module from 'ajv/dist/2020.js';

const Ajv2020 = (Ajv2020Module as any).default ?? Ajv2020Module;
const SCHEMAS = resolve(__dirname, '../../../schemas');
const load = (file: string) => JSON.parse(readFileSync(join(SCHEMAS, file), 'utf-8'));

function compileDef(schema: any, defName: string) {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  return ajv.compile({ $defs: schema.$defs, $ref: `#/$defs/${defName}` });
}

const envelope = load('oumv-envelope.json');
const validateEnvelope = new Ajv2020({ allErrors: true, strict: false }).compile(envelope);

describe('JSON-RPC envelope schema (§2.1/§2.2, revision v1.20)', () => {
  it('accepts a null id on requests, results and errors', () => {
    expect(validateEnvelope({ jsonrpc: '2.0', id: null, method: 'oumv/handshake', params: { protocolVersion: '1.10.0' } })).toBe(true);
    expect(validateEnvelope({ jsonrpc: '2.0', id: null, result: { protocolVersion: '1.10.0' } })).toBe(true);
    expect(validateEnvelope({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'PARSE_ERROR' } })).toBe(true);
  });

  it('accepts a notification without an id', () => {
    expect(validateEnvelope({ jsonrpc: '2.0', method: 'notifications/oumv.trace', params: { sessionId: 's' } })).toBe(true);
    expect(validateEnvelope({ jsonrpc: '2.0', method: 'oumv/cancel' })).toBe(true);
  });

  it('still rejects an object id and a response without an id', () => {
    expect(validateEnvelope({ jsonrpc: '2.0', id: {}, method: 'oumv/handshake' })).toBe(false);
    expect(validateEnvelope({ jsonrpc: '2.0', id: [1], error: { code: -32600, message: 'x' } })).toBe(false);
    expect(validateEnvelope({ jsonrpc: '2.0', result: {} })).toBe(false);
  });
});

/** Every request definition and a minimal valid params object for it. */
const REQUESTS: Array<{ file: string; def: string; params: Record<string, unknown> }> = [
  { file: 'oumv-handshake.json', def: 'Request', params: { protocolVersion: '1.10.0' } },
  { file: 'oumv-observe.json', def: 'Request', params: { level: 'L0' } },
  { file: 'oumv-understand.json', def: 'Request', params: { query: 'impact', target: 'src/a.ts' } },
  { file: 'oumv-verify.json', def: 'Request', params: { target: 'GET /health' } },
  { file: 'oumv-mutate.json', def: 'GetSourceRequest', params: { path: 'src/a.ts' } },
  {
    file: 'oumv-mutate.json',
    def: 'ApplyEditRequest',
    params: { path: 'src/a.ts', replacement: 'x', expectedVersion: `sha256:${'a'.repeat(64)}` },
  },
  {
    file: 'oumv-mutate.json',
    def: 'ApplyEditRequest',
    params: { edits: [{ path: 'src/new.ts', replacement: 'x', mode: 'create' }] },
  },
  { file: 'oumv-preview.json', def: 'Request', params: { path: 'src/a.ts', replacement: 'x' } },
  { file: 'oumv-index.json', def: 'Request', params: { query: 'App' } },
  { file: 'oumv-query.json', def: 'Request', params: { sql: 'select 1' } },
  { file: 'oumv-build.json', def: 'Request', params: { command: 'echo ok' } },
  { file: 'oumv-cancel.json', def: 'Request', params: { requestId: 'op-1' } },
];

const COMMON = { sessionId: 'sess-1', requestId: 'op-42', timeoutMs: 5000, idempotencyKey: 'k-1' };

describe('common request fields (§2.1/§3)', () => {
  it('are defined once: every method schema carries the canonical CommonParams verbatim', () => {
    const canonical = envelope.$defs.CommonParams;
    expect(Object.keys(canonical.properties).sort()).toEqual(['idempotencyKey', 'requestId', 'sessionId', 'timeoutMs']);
    for (const file of new Set(REQUESTS.map((r) => r.file))) {
      expect(load(file).$defs.CommonParams, file).toEqual(canonical);
    }
  });

  it.each(REQUESTS.map((r) => [`${r.file}#${r.def} ${Object.keys(r.params).join(',')}`, r] as const))(
    '%s accepts sessionId, requestId, timeoutMs and idempotencyKey',
    (_name, request) => {
      const validate = compileDef(load(request.file), request.def);
      expect(validate(request.params), JSON.stringify(validate.errors)).toBe(true);
      const withCommon = { ...request.params, ...COMMON };
      expect(validate(withCommon), JSON.stringify(validate.errors)).toBe(true);
      // The common fields are typed, not merely tolerated.
      expect(validate({ ...request.params, timeoutMs: 0 })).toBe(false);
      expect(validate({ ...request.params, sessionId: 7 })).toBe(false);
    }
  );

  it('strict request schemas still reject an unknown field', () => {
    for (const request of REQUESTS.filter((r) =>
      ['oumv-handshake.json', 'oumv-observe.json', 'oumv-understand.json', 'oumv-verify.json', 'oumv-mutate.json'].includes(r.file)
    )) {
      const validate = compileDef(load(request.file), request.def);
      expect(validate({ ...request.params, bogusField: true }), `${request.file}#${request.def}`).toBe(false);
    }
  });
});
