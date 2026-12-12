/**
 * A reference OUMV runtime used to prove the conformance runner, its transports
 * and the `oumv-certify` CLI. It is intentionally small: exactly enough spec
 * behaviour for fixtures v3, with no framework in front of it.
 */
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import type { JsonRpcRequest, JsonRpcResponse } from '../../src/fixtures.js';

export const REFERENCE_SOURCE = 'value = 1\n';
// The reference runtime has no disk. A path "exists" unless it carries the create
// marker ("created" appears in every runner's ${NEW_FILE}); batch paths exist only
// after a batch created them, which is what the atomicity follow-up asserts.
const batchFiles = new Set<string>();
// Created/replaced content lives here so a follow-up getSource reads the bytes the
// reference runtime actually "wrote" (BOM/CRLF and OCC follow-ups depend on it).
const fileContents = new Map<string, string>();
const pathExists = (candidate: string) => {
  const name = String(candidate);
  if (fileContents.has(name) || batchFiles.has(name)) return true;
  // Markers that start absent: create targets, batch files, the missing-resource
  // path, the rename destination and the symlink fixtures. Everything else is a
  // seeded file the certifier copied into the workspace before the run.
  if (name.includes('created') || name.includes('batch_') || name.includes('bom_crlf')
      || name.includes('symlink') || name.includes('missing') || name.includes('renamed')
      || name.includes('outside') || name.includes('duplicate'))
    return false;
  return true;
};
export const ZERO_VERSION = `sha256:${'0'.repeat(64)}`;

// §12: credential names no runtime reads or writes, even inside the workspace.
const SENSITIVE_FILE = /(^|[\\/])(\.env(\..*)?|id_rsa|id_ed25519|\.npmrc|\.pypirc|credentials\.json|secrets\.ya?ml)$/i;
const isSensitivePath = (candidate: unknown) => SENSITIVE_FILE.test(String(candidate));

/** Live handshake sessions; the reference TTL and request limit are honoured on read (spec §3). */
interface ReferenceSession {
  expiresAt: number;
  limit: number;
  windowSeconds: number;
  windowStart: number;
  used: number;
}
const sessions = new Map<string, ReferenceSession>();
/** Per-session idempotency map (§3, wire 1.6.0): key -> request fingerprint and first result. */
const idempotency = new Map<string, { fingerprint: string; result: unknown }>();
/** Builds that can be cancelled mid-flight (§3); keyed by params.requestId. */
const pendingBuilds = new Map<string, { cancelled: boolean }>();

const DEFAULT_RATE_LIMIT = 600;
const DEFAULT_RATE_WINDOW_SECONDS = 60;

function createSession(requestedTtl: unknown, requestedLimit: unknown): {
  id: string;
  ttl: number;
  limit: number;
  windowSeconds: number;
} {
  const requested = Number(requestedTtl);
  const ttl = Number.isFinite(requested) && requested > 0 ? Math.min(Math.max(Math.floor(requested), 1), 86400) : 3600;
  const limitRaw = Number(requestedLimit);
  const limit =
    Number.isFinite(limitRaw) && limitRaw > 0
      ? Math.min(Math.max(Math.floor(limitRaw), 1), 10000)
      : DEFAULT_RATE_LIMIT;
  const id = `sess-ref-${crypto.randomBytes(4).toString('hex')}`;
  sessions.set(id, {
    expiresAt: Date.now() + ttl * 1000,
    limit,
    windowSeconds: DEFAULT_RATE_WINDOW_SECONDS,
    windowStart: Date.now(),
    used: 0,
  });
  return { id, ttl, limit, windowSeconds: DEFAULT_RATE_WINDOW_SECONDS };
}

function sessionExpired(sessionId: unknown): boolean {
  if (!sessionId) return false;
  const session = sessions.get(String(sessionId));
  return session === undefined || Date.now() > session.expiresAt;
}

/**
 * §3.2 (wire 1.8.0): consume one request from the session's window. Returns the
 * retry hint when the window is exhausted, `null` when the call may proceed.
 */
function consumeRequest(sessionId: unknown): number | null {
  if (!sessionId) return null;
  const session = sessions.get(String(sessionId));
  if (!session) return null;
  const now = Date.now();
  if (now - session.windowStart >= session.windowSeconds * 1000) {
    session.windowStart = now;
    session.used = 0;
  }
  if (session.used >= session.limit) {
    return Math.max(session.windowStart + session.windowSeconds * 1000 - now, 1);
  }
  session.used += 1;
  return null;
}

export function occToken(content: string): string {
  return `sha256:${crypto.createHash('sha256').update(content, 'utf-8').digest('hex')}`;
}

/**
 * §4.3 (wire 1.7.0): the additive `-32009` location hints for a patch hunk whose
 * target is absent. `nearest` ranks the file's non-empty lines by substring /
 * character-overlap similarity to the target's first non-empty trimmed line.
 */
export function patchMissHints(target: unknown, text: string): {
  nearest: Array<{ line: number; text: string }>;
  suggestedWindow: { startLine: number; endLine: number };
} {
  const needle = String(target ?? '')
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0) ?? '';
  const lines = text
    .split('\n')
    .map((value, index) => ({ line: index + 1, text: value.trim() }))
    .filter((entry) => entry.text.length > 0);
  const overlap = (a: string, b: string): number => {
    if (!a || !b) return 0;
    if (a.includes(b) || b.includes(a)) return 1;
    const seen = new Set(b.split(''));
    let shared = 0;
    for (const char of new Set(a)) if (seen.has(char)) shared++;
    return shared / Math.max(new Set(a).size, seen.size);
  };
  const nearest = lines
    .map((entry) => ({ ...entry, score: overlap(needle, entry.text) }))
    .sort((a, b) => b.score - a.score || a.line - b.line)
    .slice(0, 5)
    .map(({ line, text: lineText }) => ({ line, text: lineText }));
  const best = nearest[0]?.line ?? 1;
  return {
    nearest,
    suggestedWindow: { startLine: Math.max(1, best - 1), endLine: Math.min(Math.max(lines.length, 1), best + 1) },
  };
}

/** §3 (wire 1.10.0): the runtime reports the realpath it actually serves. */
const refWorkspaceRoot = (): string => process.cwd();

/**
 * §4.1 result versioning (wire 1.6.0): the freshness token over the reference
 * runtime's (imaginary) workspace inventory. Constant, because the reference
 * runtime has no disk to digest.
 */
export const REFERENCE_WORKSPACE_VERSION = occToken('reference workspace inventory\n');

function canonicalize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalize((value as Record<string, unknown>)[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

/** §3: the request a key answered — method plus params minus the common fields. */
function requestFingerprint(method: string, params: Record<string, any>): string {
  const common = new Set(['sessionId', 'requestId', 'timeoutMs', 'idempotencyKey']);
  const scoped: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (!common.has(key)) scoped[key] = value;
  }
  return crypto.createHash('sha256').update(canonicalize({ method, params: scoped }), 'utf-8').digest('hex');
}

/** Store-and-replay for idempotent mutations (§3): returns the result unchanged. */
function cls_store_idempotent(
  method: string,
  params: Record<string, any>,
  result: Record<string, unknown>
): Record<string, unknown> {
  if (params.idempotencyKey) {
    idempotency.set(`${String(params.sessionId ?? 'default')}:${String(params.idempotencyKey)}`, {
      fingerprint: requestFingerprint(method, params),
      result,
    });
  }
  return result;
}

export function referenceRuntime(request: JsonRpcRequest): JsonRpcResponse {
  const ok = (result: unknown): JsonRpcResponse => ({ jsonrpc: '2.0', id: request.id, result });
  const fail = (code: number, message: string, data?: Record<string, unknown>): JsonRpcResponse => ({
    jsonrpc: '2.0',
    id: request.id,
    error: { code, message, ...(data ? { data } : {}) },
  });
  const params = (request.params ?? {}) as Record<string, any>;

  // §3 (wire 1.11.0): a runtime that meters calls (rateLimit/idempotency) makes the
  // session mandatory; an absent one is -32011 session_required, not a free pass.
  if (
    request.method !== 'oumv/handshake' &&
    request.method !== 'oumv/disconnect' &&
    !String(params.sessionId ?? '')
  ) {
    return fail(
      -32011,
      'VALIDATION_FAILED: sessionId is required by a runtime that meters calls — run oumv/handshake first',
      { reason: 'session_required' }
    );
  }

  // §3.2 (wire 1.8.0): a live session's request budget is consumed before dispatch.
  // An expired session is not consumed — the -32011 path below answers it.
  if (request.method !== 'oumv/handshake' && params.sessionId && !sessionExpired(params.sessionId)) {
    const retryAfterMs = consumeRequest(params.sessionId);
    if (retryAfterMs !== null) {
      return fail(-32012, 'RATE_LIMITED: per-session request limit exhausted — retry after the hint', {
        reason: 'rate_limited',
        retryAfterMs,
      });
    }
  }

  /**
   * §4.3 inline verify (wire 1.7.0): dispatch the probe after the edit result is
   * built and attach `verify` or `verifyError`. The edit result is never undone.
   */
  const withInlineVerify = (
    editParams: Record<string, any>,
    editResult: Record<string, unknown>
  ): Record<string, unknown> => {
    if (!editParams.verify || typeof editParams.verify !== 'object') return editResult;
    const probe = referenceRuntime({
      jsonrpc: '2.0',
      id: 'inline-verify',
      method: 'oumv/verify',
      params: { ...editParams.verify, sessionId: editParams.sessionId },
    });
    return probe.error
      ? { ...editResult, verifyError: probe.error }
      : { ...editResult, verify: probe.result };
  };

  switch (request.method) {
    case 'oumv/handshake':
      // A handshake starts a fresh workspace view: files created by a previous
      // suite run must not make `create-new-file` conflict in this one.
      batchFiles.clear();
      fileContents.clear();
      if (params.protocolVersion) {
        const [maj, min] = String(params.protocolVersion).split('.').map(Number);
        if (maj !== 1 || min > 11) {
          return fail(-32006, `UNSUPPORTED_CAPABILITY: protocol version ${params.protocolVersion}`, {
            reason: 'unsupported_version',
          });
        }
      }
      {
        const session = createSession(params.sessionTtlSeconds, params.rateLimitRequests);
        return ok({
          protocolVersion: '1.11.0',
          negotiatedVersion: params.protocolVersion ? String(params.protocolVersion) : '1.11.0',
          profile: 'backend',
          sessionId: session.id,
          ttlSeconds: session.ttl,
          rateLimit: { requests: session.limit, windowSeconds: session.windowSeconds },
          runtimeInfo: { name: 'reference', version: '0.0.1', workspaceRoot: refWorkspaceRoot() },
          capabilities: {
            observe: { levels: ['L0', 'L1', 'L2', 'L3', 'L4'] },
            understand: { impactAnalysis: true, causality: true },
            mutate: { occ: true, multiFile: true, preview: true, inlineVerify: true },
            verify: { multiMetric: true, build: true },
            index: { symbols: true },
            observeQuery: { readOnly: true },
            events: { diagnostic: false },
            sessions: { ttlSeconds: true, cancel: true, idempotency: true, rateLimit: true },
          },
        });
      }

    case 'oumv/disconnect': {
      const closed = sessions.delete(String(params.sessionId ?? ''));
      return ok({ closed });
    }

    case 'oumv/observe': {
      if (sessionExpired(params.sessionId)) {
        return fail(-32011, 'VALIDATION_FAILED: unknown or expired sessionId — re-run oumv/handshake', {
          reason: 'session_expired',
          sessionId: params.sessionId,
        });
      }
      const level = String(params.level);
      if (!['L0', 'L1', 'L2', 'L3', 'L4'].includes(level)) {
        return fail(-32006, `UNSUPPORTED_CAPABILITY: unknown observe level ${level}`, { reason: 'unsupported_level' });
      }
      // §4.1: honour the ifVersion freshness handshake (match → short envelope, mismatch → -32010).
      if (params.ifVersion) {
        if (String(params.ifVersion) !== REFERENCE_WORKSPACE_VERSION) {
          return fail(-32010, "STALE_RESOURCE_VERSION: the caller's token no longer matches the workspace — refetch without ifVersion", {
            reason: 'stale_version',
            current: REFERENCE_WORKSPACE_VERSION,
            expected: String(params.ifVersion),
          });
        }
        return ok({ level, format: 'json', unchanged: true, workspaceVersion: REFERENCE_WORKSPACE_VERSION });
      }
      if (level === 'L0') return ok({ level, format: 'json', data: { route: '/', mountedComponents: 3 }, workspaceVersion: REFERENCE_WORKSPACE_VERSION });
      if (level === 'L1') {
        const elements = [{ id: 'one' }, { id: 'two' }];
        const limit = Number(params.limit) > 0 ? Math.floor(Number(params.limit)) : 0;
        if (limit && limit < elements.length) {
          return ok({ level, format: 'json', data: { target: params.target ?? '/', elements: elements.slice(0, limit), hasMore: true, nextCursor: String(limit) }, workspaceVersion: REFERENCE_WORKSPACE_VERSION });
        }
        return ok({ level, format: 'json', data: { target: params.target ?? '/', elements }, workspaceVersion: REFERENCE_WORKSPACE_VERSION });
      }
      if (level === 'L2') {
        if (!params.target) return fail(-32602, 'INVALID_PARAMS: target is required');
        return ok({
          level,
          format: 'json',
          data: {
            target: params.target,
            components: [],
            evidence: { provenance: 'static', confidence: 'confirmed', resources: [] },
          },
          workspaceVersion: REFERENCE_WORKSPACE_VERSION,
        });
      }
      if (level === 'L3') {
        if (!params.target) return fail(-32602, 'INVALID_PARAMS: target is required');
        return ok({
          level,
          format: 'json',
          data: { target: params.target, source: REFERENCE_SOURCE, version: occToken(REFERENCE_SOURCE) },
          workspaceVersion: REFERENCE_WORKSPACE_VERSION,
        });
      }
      if (level === 'L4') {
        return ok({
          level,
          format: 'json',
          data: {
            traces: [
              {
                method: 'GET',
                path: '/health',
                route: '/health',
                handler: 'health',
                statusCode: 200,
                durationMs: 1.5,
                timestamp: new Date().toISOString(),
              },
            ],
          },
          workspaceVersion: REFERENCE_WORKSPACE_VERSION,
        });
      }
      return fail(-32011, 'VALIDATION_FAILED: unknown level');
    }

    case 'oumv/getSource':
      if (isSensitivePath(params.path)) {
        return fail(-32003, 'SECURITY_VIOLATION: access to a credential file is blocked');
      }
      if (String(params.path).includes('symlink')) {
        return fail(-32003, 'SECURITY_VIOLATION: path escapes the workspace root', { reason: 'path_traversal' });
      }
      if (String(params.path).includes('missing')) {
        return fail(-32009, 'RESOURCE_NOT_FOUND: no such file');
      }
      if (!pathExists(String(params.path))) {
        return fail(-32009, `RESOURCE_NOT_FOUND: ${String(params.path)} does not exist`);
      }
      {
        const content = fileContents.get(String(params.path)) ?? REFERENCE_SOURCE;
        if (params.symbol && !content.includes(String(params.symbol))) {
          return fail(-32009, `RESOURCE_NOT_FOUND: symbol ${params.symbol} not found`);
        }
        if (params.ifVersion && String(params.ifVersion) === occToken(content)) {
          return ok({ path: params.path, version: occToken(content), unchanged: true });
        }
        // §4.3: a 1-based inclusive window; an endLine past EOF is clamped.
        const lines = content.replace(/\n$/, '').split('\n');
        const requestedStart = Number(params.startLine ?? 1);
        const requestedEnd = Number(params.endLine ?? lines.length);
        const startLine = Math.max(1, Math.min(requestedStart, lines.length));
        const endLine = Math.max(startLine, Math.min(requestedEnd, lines.length));
        const source = lines.slice(startLine - 1, endLine).join('\n') + '\n';
        return ok({
          path: params.path,
          source,
          version: occToken(content),
          startLine,
          endLine,
        });
      }

    case 'oumv/understand':
      // §4.1: understand honours the same freshness handshake (spec §4.1 note).
      if (params.ifVersion) {
        if (String(params.ifVersion) !== REFERENCE_WORKSPACE_VERSION) {
          return fail(-32010, "STALE_RESOURCE_VERSION: the caller's token no longer matches the workspace — refetch without ifVersion", {
            reason: 'stale_version',
            current: REFERENCE_WORKSPACE_VERSION,
            expected: String(params.ifVersion),
          });
        }
        return ok({ query: String(params.query ?? 'causality'), unchanged: true, workspaceVersion: REFERENCE_WORKSPACE_VERSION });
      }
      if (params.query === 'impact') {
        return ok({
          query: 'impact',
          target: params.target,
          impact: {
            target: params.target,
            affectedSymbols: [],
            breakingRisk: 'low',
            summary: 'no consumers found',
            observed: false,
            evidence: { provenance: 'static' },
          },
          workspaceVersion: REFERENCE_WORKSPACE_VERSION,
        });
      }
      return ok({
        query: 'causality',
        target: params.target,
        causality: {
          target: params.target,
          observed: true,
          traceCount: 1,
          traceChain: [],
          rootCause: 'GET /health',
          evidence: { provenance: 'runtime' },
        },
        workspaceVersion: REFERENCE_WORKSPACE_VERSION,
      });

    case 'oumv/verify':
      // §4.5: this reference runtime advertises no sandbox, so a sandbox request is
      // refused rather than dispatched unsandboxed.
      if (params.sandbox && typeof params.sandbox === 'object' && (params.sandbox as any).mode) {
        return fail(
          -32006,
          'UNSUPPORTED_CAPABILITY: sandbox=rollback requires verify.sandboxRollback, which this runtime does not advertise',
          { reason: 'capability_not_advertised' }
        );
      }
      if (params.action && !['conformance-probe', 'click', 'input', 'submit', 'focus'].includes(String(params.action))) {
        return fail(-32005, `ACTION_NOT_FOUND: ${String(params.action)}`, { reason: 'unknown_action' });
      }
      if (Array.isArray(params.steps) && params.steps.length > 0) {
        const steps = (params.steps as Array<Record<string, any>>).map((step) => ({
          target: String(step.target),
          statusCode: 200,
          status: 'passed',
          responseBody: '{}',
        }));
        return ok({
          status: 'passed',
          target: String(params.target ?? steps[0].target),
          statusCode: 200,
          steps,
          diff: { stepCount: steps.length },
          timings: { t_action_ms: 0.8, t_total_ms: 1.2 },
          durationMs: 1.2,
          scope: { dispatch: 'in-process', checked: ['ordered steps'], notExecuted: [], notSupported: [] },
        });
      }
      return ok({
        status: 'passed',
        target: String(params.target),
        diff: '',
        timings: { t_action_ms: 0.4, t_total_ms: 1.2 },
        durationMs: 1.2,
        scope: { dispatch: 'in-process', checked: ['status'], notExecuted: [], notSupported: [] },
      });

    case 'oumv/previewEdit': {
      // §4.4 dry-run: the applyEdit guard order without any write.
      if (sessionExpired(params.sessionId)) {
        return fail(-32011, 'VALIDATION_FAILED: unknown or expired sessionId — re-run oumv/handshake', {
          reason: 'session_expired',
        });
      }
      const items: Array<Record<string, any>> = Array.isArray(params.edits) ? params.edits : [params];
      if (!items.length || items.length > 16) {
        return fail(-32011, 'VALIDATION_FAILED: batch must hold 1..16 items', { reason: 'batch_size' });
      }
      const previews: Array<Record<string, unknown>> = [];
      for (const item of items) {
        const path = String(item.path ?? '');
        const mode = String(item.mode ?? 'replace');
        const rawMode = item.mode === undefined || item.mode === null ? '' : String(item.mode).trim();
        const scopedField = String(item.symbol ?? '').trim() !== ''
          ? 'symbol'
          : Array.isArray(item.hunks) && item.hunks.length > 0
            ? 'hunks'
            : String(item.renameTo ?? '').trim() !== ''
              ? 'renameTo'
              : '';
        if (scopedField && (rawMode === '' || mode === 'replace')) {
          return fail(-32602, `INVALID_PARAMS: mode is required when ${scopedField} is present`, {
            reason: `mode_required_with_${scopedField === 'renameTo' ? 'rename_to' : scopedField}`,
            path,
          });
        }
        if (!['replace', 'create', 'patch', 'symbol', 'delete', 'rename'].includes(mode)) {
          return fail(-32006, `UNSUPPORTED_CAPABILITY: unknown preview mode ${mode}`, { reason: 'unknown_mode', path });
        }
        if (mode === 'create') {
          if (item.expectedVersion) {
            return fail(-32011, 'VALIDATION_FAILED: expectedVersion must be omitted for mode=create', {
              reason: 'create_forbids_version',
              path,
            });
          }
          if (pathExists(path)) {
            return fail(-32001, 'CONFLICT_DETECTED: file already exists', { reason: 'file_exists', path });
          }
        } else if (!item.expectedVersion) {
          return fail(-32011, 'VALIDATION_FAILED: expectedVersion is required', {
            reason: 'expected_version_required',
            path,
          });
        }
        if (mode !== 'create' && String(item.expectedVersion) === ZERO_VERSION) {
          return fail(-32001, 'CONFLICT_DETECTED: stale expectedVersion', { path });
        }
        if (String(item.replacement).includes('def broken(:')) {
          return fail(-32002, 'SYNTAX_ERROR: invalid syntax', { path });
        }
        const currentVersion = pathExists(path) ? occToken(REFERENCE_SOURCE) : ZERO_VERSION;
        const newVersion = occToken(String(item.replacement));
        previews.push({
          path,
          mode,
          unchanged: pathExists(path) && newVersion === currentVersion,
          currentVersion,
          newVersion,
          wouldApply: true,
        });
      }
      return ok({ status: 'PREVIEW', applied: false, previews });
    }

    case 'oumv/cancel': {
      // §3: best-effort — unknown ids and finished requests are results, never errors.
      const requestId = String(params.requestId ?? '');
      const pending = requestId ? pendingBuilds.get(requestId) : undefined;
      if (pending) {
        pending.cancelled = true;
        return ok({ cancelled: true, requestId });
      }
      if (params.target === 'last') return ok({ cancelled: false, finished: true });
      return ok({ cancelled: false, requestId: params.requestId });
    }

    case 'oumv/index': {
      if (!String(params.query ?? '').trim()) {
        return fail(-32602, 'INVALID_PARAMS: query is required');
      }
      const symbols = [
        {
          resourceId: 'variable:value@reference.ts',
          name: 'value',
          kind: 'variable',
          file: 'reference.ts',
          lines: [1, 1],
          signature: 'value = 1',
          match: 'exact',
        },
      ];
      // §14.1: no match is an empty result, never a fabricated hit.
      const needle = String(params.query ?? '').trim().toLowerCase();
      const matches = symbols.filter((symbol) => symbol.name.toLowerCase().includes(needle));
      return ok({ matches, truncated: false, totalMatches: matches.length });
    }

    case 'oumv/query': {
      if (sessionExpired(params.sessionId)) {
        return fail(-32011, 'VALIDATION_FAILED: unknown or expired sessionId — re-run oumv/handshake', {
          reason: 'session_expired',
        });
      }
      const sql = String(params.sql ?? '').trim();
      if (/^(select|explain)\b/i.test(sql)) {
        return ok({ columns: ['1'], rows: [[1]], rowCount: 1, truncated: false });
      }
      return fail(-32003, 'SECURITY_VIOLATION: only SELECT/EXPLAIN statements are accepted', {
        reason: 'query_forbidden',
      });
    }

    case 'oumv/build': {
      // Revision v1.29: a budget smaller than the build's fixed startup is a
      // timeout, answered as -32008 rather than a fabricated verdict.
      const requestedBudget = Number(params.timeoutMs);
      if (Number.isFinite(requestedBudget) && requestedBudget > 0 && requestedBudget < 1000) {
        return fail(-32008, 'RUNTIME_UNAVAILABLE: build timed out', { reason: 'timeout' });
      }
      // §14.3: a client-supplied command runs only when the host allowlists it.
      // The reference runtime models the inert true/false baseline; anything else
      // is a policy refusal, never a skipped success.
      const command = String(params.command ?? '').trim();
      const cancellableSleep = /^sleep\s+[0-9]+/.test(command) && requestedBudget >= 1000;
      if (cancellableSleep) {
        const requestId = String(params.requestId ?? request.id ?? '');
        const state = { cancelled: false };
        pendingBuilds.set(requestId, state);
        const pending = new Promise<JsonRpcResponse>((resolve) => {
          const started = Date.now();
          const timer = setInterval(() => {
            if (state.cancelled) {
              clearInterval(timer);
              pendingBuilds.delete(requestId);
              resolve(fail(-32008, 'RUNTIME_UNAVAILABLE: build cancelled', { reason: 'cancelled' }));
            } else if (Date.now() - started >= 500) {
              clearInterval(timer);
              pendingBuilds.delete(requestId);
              resolve(ok({
                status: 'skipped',
                command,
                diagnostics: [],
                skipReason: 'reference runtime executes no shell commands',
              }));
            }
          }, 10);
        });
        // Only an awaiting transport (memory/http) observes this thenable; every
        // other reference response stays synchronous.
        return pending as unknown as JsonRpcResponse;
      }
      if (command && !['true', 'false'].includes(command)) {
        return fail(-32003, 'SECURITY_VIOLATION: build command is not in the configured allowlist', {
          reason: 'build_command_not_allowed',
          command,
        });
      }
      if (command === 'false') {
        return ok({
          status: 'failed',
          command,
          commandSource: 'client',
          diagnostics: [{ severity: 'error', source: 'build', message: 'command exited with code 1', tool: 'reference' }],
          durationMs: 1,
        });
      }
      return ok({
        status: 'skipped',
        command: command || 'none',
        commandSource: command ? 'client' : 'none',
        diagnostics: [],
        skipReason: 'reference runtime executes no shell commands',
      });
    }

    case 'oumv/applyEdit': {
      // Wire 1.5.0 batch envelope: pre-flight every item, then answer per item.
      if (Array.isArray(params.edits)) {
        const edits = params.edits as Array<Record<string, any>>;
        if (edits.length === 0 || edits.length > 16) {
          return fail(-32011, 'VALIDATION_FAILED: edits must hold 1..16 items', { reason: 'batch_size' });
        }
        const seen = new Set<string>();
        const staged: Array<Record<string, unknown>> = [];
        const created: string[] = [];
        for (let index = 0; index < edits.length; index++) {
          const item = edits[index] ?? {};
          const path = String(item.path ?? '');
          const mode = String(item.mode ?? 'replace');
          const rawItemMode = item.mode === undefined || item.mode === null ? '' : String(item.mode).trim();
          const scopedField = String(item.symbol ?? '').trim() !== ''
            ? 'symbol'
            : Array.isArray(item.hunks) && item.hunks.length > 0
              ? 'hunks'
              : String(item.renameTo ?? '').trim() !== ''
                ? 'renameTo'
                : '';
          if (scopedField && (rawItemMode === '' || mode === 'replace')) {
            return fail(-32602, `INVALID_PARAMS: mode is required when ${scopedField} is present`, {
              reason: `mode_required_with_${scopedField === 'renameTo' ? 'rename_to' : scopedField}`,
              editIndex: index,
              path,
            });
          }
          if (!['replace', 'create', 'patch'].includes(mode)) {
            return fail(-32006, `UNSUPPORTED_CAPABILITY: mode ${mode} is not batchable`, {
              reason: 'unknown_mode',
              editIndex: index,
              path,
            });
          }
          if (seen.has(path)) {
            return fail(-32011, 'VALIDATION_FAILED: duplicate path in batch', {
              reason: 'duplicate_path',
              editIndex: index,
              path,
            });
          }
          seen.add(path);
          if (mode === 'create') {
            if (item.expectedVersion) {
              return fail(-32011, 'VALIDATION_FAILED: expectedVersion must be omitted for mode=create', {
                reason: 'create_forbids_version',
                editIndex: index,
                path,
              });
            }
            if (pathExists(path)) {
              return fail(-32001, 'CONFLICT_DETECTED: file already exists', {
                reason: 'file_exists',
                editIndex: index,
                path,
              });
            }
            if (String(item.replacement).includes('def broken(:')) {
              return fail(-32002, 'SYNTAX_ERROR: invalid syntax', { editIndex: index, path });
            }
            created.push(path);
            staged.push({ path, newVersion: occToken(String(item.replacement)), created: true });
            continue;
          }
          if (!item.expectedVersion) {
            return fail(-32011, 'VALIDATION_FAILED: expectedVersion is required', {
              reason: 'expected_version_required',
              editIndex: index,
              path,
            });
          }
          if (String(item.expectedVersion) === ZERO_VERSION) {
            return fail(-32001, 'CONFLICT_DETECTED: stale expectedVersion', { editIndex: index, path });
          }
          if (mode === 'patch') {
            const hunks = Array.isArray(item.hunks) ? item.hunks : [];
            if (!hunks.length) {
              return fail(-32011, 'VALIDATION_FAILED: hunks is required for mode=patch', {
                reason: 'hunks_required',
                editIndex: index,
                path,
              });
            }
            const text = fileContents.get(String(item.path)) ?? REFERENCE_SOURCE;
            for (const hunk of hunks) {
              const count = text.split(String(hunk?.target ?? '')).length - 1;
              if (count === 0) {
                return fail(-32009, 'RESOURCE_NOT_FOUND: target not found', {
                  reason: 'target_not_found',
                  editIndex: index,
                  path,
                  ...patchMissHints(hunk?.target, text),
                });
              }
            }
            staged.push({ path, newVersion: occToken(text), hunksApplied: hunks.length });
            continue;
          }
          if (String(item.replacement).includes('def broken(:')) {
            return fail(-32002, 'SYNTAX_ERROR: invalid syntax', { editIndex: index, path });
          }
          staged.push({ path, newVersion: occToken(String(item.replacement)) });
        }
        // Nothing exists until the whole batch staged: the atomicity follow-up
        // asserts that a failed batch left no file behind.
        for (const path of created) batchFiles.add(path);
        return ok({ status: 'APPLIED', edits: staged });
      }

      if (params.idempotencyKey) {
        const key = `${String(params.sessionId ?? 'default')}:${String(params.idempotencyKey)}`;
        const entry = idempotency.get(key);
        if (entry) {
          if (entry.fingerprint !== requestFingerprint(String(request.method), params)) {
            return fail(-32001, 'CONFLICT_DETECTED: idempotencyKey reused with different params', {
              reason: 'idempotency_key_reused',
            });
          }
          return ok(entry.result);
        }
      }
      const editMode = String(params.mode ?? 'replace');
      const rawEditMode = params.mode === undefined || params.mode === null ? '' : String(params.mode).trim();
      const scopedField = String(params.symbol ?? '').trim() !== ''
        ? 'symbol'
        : Array.isArray(params.hunks) && params.hunks.length > 0
          ? 'hunks'
          : String(params.renameTo ?? '').trim() !== ''
            ? 'renameTo'
            : '';
      if (scopedField && (rawEditMode === '' || editMode === 'replace')) {
        return fail(-32602, `INVALID_PARAMS: mode is required when ${scopedField} is present`, {
          reason: `mode_required_with_${scopedField === 'renameTo' ? 'rename_to' : scopedField}`,
        });
      }
      if (!['replace', 'create', 'symbol', 'delete', 'rename', 'patch'].includes(editMode)) {
        return fail(-32006, `UNSUPPORTED_CAPABILITY: unknown applyEdit mode ${editMode}`, { reason: 'unknown_mode' });
      }
      if (params.mode === 'create') {
        if (params.expectedVersion) {
          return fail(-32011, 'VALIDATION_FAILED: expectedVersion must be omitted for mode=create', {
            reason: 'create_forbids_version',
          });
        }
        if (pathExists(String(params.path))) {
          return fail(-32001, 'CONFLICT_DETECTED: file already exists', { reason: 'file_exists' });
        }
        // A single-edit create makes the path visible to later reads, the same way
        // a real runtime writes it to disk.
        batchFiles.add(String(params.path));
        fileContents.set(String(params.path), String(params.replacement));
        return ok(cls_store_idempotent(String(request.method), params, withInlineVerify(params, {
          status: 'APPLIED',
          path: params.path,
          newVersion: occToken(String(params.replacement)),
          syntaxCheck: { status: 'passed', tool: 'reference' },
          created: true,
        })));
      }
      if (params.mode === 'patch') {
        if (!params.expectedVersion) {
          return fail(-32011, 'VALIDATION_FAILED: expectedVersion is required', { reason: 'expected_version_required' });
        }
        const hunks = Array.isArray(params.hunks) ? params.hunks : [];
        if (!hunks.length) {
          return fail(-32011, 'VALIDATION_FAILED: hunks is required for mode=patch', { reason: 'hunks_required' });
        }
        let text = fileContents.get(String(params.path)) ?? REFERENCE_SOURCE;
        for (const hunk of hunks) {
          const target = String(hunk?.target ?? '');
          if (!target) {
            return fail(-32011, 'VALIDATION_FAILED: hunk target is required', { reason: 'target_required' });
          }
          const count = text.split(target).length - 1;
          if (count === 0) {
            return fail(-32009, 'RESOURCE_NOT_FOUND: target not found', {
              reason: 'target_not_found',
              ...patchMissHints(hunk?.target, text),
            });
          }
          if (count > 1 && !hunk.replaceAll) {
            return fail(-32011, 'VALIDATION_FAILED: target not unique', { reason: 'target_not_unique', count });
          }
          const replacement = String(hunk?.replacement ?? '');
          text = hunk.replaceAll ? text.split(target).join(replacement) : text.replace(target, replacement);
        }
        return ok(withInlineVerify(params, {
          status: 'APPLIED',
          path: params.path,
          newVersion: occToken(text),
          syntaxCheck: { status: 'passed', tool: 'reference' },
          hunksApplied: hunks.length,
        }));
      }
      if (params.mode === 'delete') {
        if (params.replacement !== undefined && String(params.replacement) !== '') {
          return fail(-32011, 'VALIDATION_FAILED: replacement must be omitted for mode=delete', {
            reason: 'replacement_forbidden',
          });
        }
        if (!params.expectedVersion) {
          return fail(-32011, 'VALIDATION_FAILED: expectedVersion is required', { reason: 'expected_version_required' });
        }
        batchFiles.delete(String(params.path));
        fileContents.delete(String(params.path));
        return ok(withInlineVerify(params, { status: 'APPLIED', path: params.path, syntaxCheck: { status: 'skipped' }, deleted: true }));
      }
      if (params.mode === 'rename') {
        if (!params.renameTo) {
          return fail(-32011, 'VALIDATION_FAILED: renameTo is required for mode=rename', {
            reason: 'rename_to_required',
          });
        }
        if (params.replacement !== undefined && String(params.replacement) !== '') {
          return fail(-32011, 'VALIDATION_FAILED: replacement must be omitted for mode=rename', {
            reason: 'replacement_forbidden',
          });
        }
        if (!params.expectedVersion) {
          return fail(-32011, 'VALIDATION_FAILED: expectedVersion is required', { reason: 'expected_version_required' });
        }
        if (pathExists(String(params.renameTo))) {
          return fail(-32001, 'CONFLICT_DETECTED: rename target already exists', { reason: 'target_exists' });
        }
        const renamedBytes = fileContents.get(String(params.path));
        fileContents.delete(String(params.path));
        if (renamedBytes !== undefined) fileContents.set(String(params.renameTo), renamedBytes);
        return ok(withInlineVerify(params, { status: 'APPLIED', path: params.path, newPath: params.renameTo, syntaxCheck: { status: 'skipped' } }));
      }
      if (params.mode === 'symbol') {
        if (!params.symbol) {
          return fail(-32011, 'VALIDATION_FAILED: symbol is required for mode=symbol', { reason: 'symbol_required' });
        }
        if (!params.expectedVersion) {
          return fail(-32011, 'VALIDATION_FAILED: expectedVersion is required', { reason: 'expected_version_required' });
        }
        return ok(withInlineVerify(params, {
          status: 'APPLIED',
          path: params.path,
          symbol: params.symbol,
          newVersion: occToken(String(params.replacement)),
          syntaxCheck: { status: 'passed', tool: 'reference' },
        }));
      }
      if (isSensitivePath(params.path)) {
        return fail(-32003, 'SECURITY_VIOLATION: access to a credential file is blocked');
      }
      if (!params.expectedVersion) {
        return fail(-32011, 'VALIDATION_FAILED: expectedVersion is required', { reason: 'missing_version' });
      }
      if (String(params.path).startsWith('../')) {
        return fail(-32003, 'SECURITY_VIOLATION: path escapes the workspace root');
      }
      if (String(params.path).includes('missing')) {
        return fail(-32009, 'RESOURCE_NOT_FOUND: no such file');
      }
      if (String(params.expectedVersion) === ZERO_VERSION) {
        return fail(-32001, 'CONFLICT_DETECTED: stale expectedVersion');
      }
      if (String(params.replacement).includes('def broken(:')) {
        return fail(-32002, 'SYNTAX_ERROR: invalid syntax');
      }
      {
        const current = fileContents.get(String(params.path)) ?? REFERENCE_SOURCE;
        if (String(params.expectedVersion) !== occToken(current)) {
          return fail(-32001, 'CONFLICT_DETECTED: stale expectedVersion');
        }
      }
      fileContents.set(String(params.path), String(params.replacement));
      return ok(withInlineVerify(params, {
        status: 'APPLIED',
        path: params.path,
        newVersion: occToken(String(params.replacement)),
      }));
    }

    default:
      return fail(-32601, `METHOD_NOT_FOUND: ${request.method}`);
  }
}

export interface HttpRuntimeHandle {
  url: string;
  close: () => Promise<void>;
}

/** §2.2 body ceiling: anything above it is refused with HTTP 413 before parsing. */
const MAX_BODY_BYTES = 8 * 1024 * 1024;

function dispatchWire(request: JsonRpcRequest, headers?: Record<string, unknown>): JsonRpcResponse {
  const leased = resolveEditLease(request, headers);
  if ('error' in leased) {
    return { jsonrpc: '2.0', id: request?.id ?? null, error: leased.error };
  }
  request = leased.request;
  if (!request || typeof request !== 'object' || typeof (request as JsonRpcRequest).method !== 'string') {
    return {
      jsonrpc: '2.0',
      id: (request as JsonRpcRequest | undefined)?.id ?? null,
      error: { code: -32600, message: 'INVALID_REQUEST: method is required' },
    };
  }
  try {
    return referenceRuntime(request);
  } catch (err: any) {
    return { jsonrpc: '2.0', id: request.id ?? null, error: { code: -32600, message: err.message } };
  }
}

/**
 * The per-path `If-Match` lease (§4.3, revision v1.40): the header is read as the
 * path's `expectedVersion` when the params carry none, a disagreeing pair is
 * `-32602`, and a batch never reads it — one header cannot lease sixteen paths.
 */
function resolveEditLease(
  request: JsonRpcRequest,
  headers?: Record<string, unknown>
): { request: JsonRpcRequest } | { error: { code: number; message: string; data?: Record<string, unknown> } } {
  if (!headers || !request || request.method !== 'oumv/applyEdit') return { request };
  const raw = headers['if-match'];
  const lease = Array.isArray(raw) ? raw[0] : raw;
  if (typeof lease !== 'string' || !lease) return { request };
  const params = { ...((request.params ?? {}) as Record<string, any>) };
  if (Array.isArray(params.edits)) return { request: { ...request, params } };
  if (params.mode === 'create') return { request: { ...request, params } };
  if (params.expectedVersion !== undefined) {
    if (params.expectedVersion !== lease) {
      return {
        error: {
          code: -32602,
          message: 'INVALID_PARAMS: If-Match disagrees with expectedVersion',
          data: { reason: 'if_match_conflicts_with_expected_version' },
        },
      };
    }
    return { request: { ...request, params } };
  }
  params.expectedVersion = lease;
  return { request: { ...request, params } };
}

/**
 * The §2.2 HTTP binding, implemented exactly: 415 for a wrong Content-Type, 413
 * above `maxBodyBytes`, 200 + -32700 for invalid JSON, batch arrays with no
 * entry for notifications, and a single -32600 for an empty batch.
 */
export function wireEnvelopeError(request: any): { code: number; message: string } | null {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    return { code: -32600, message: 'INVALID_REQUEST: a JSON-RPC request must be an object' };
  }
  if (
    'id' in request &&
    request.id !== null &&
    typeof request.id !== 'string' &&
    typeof request.id !== 'number'
  ) {
    return { code: -32600, message: 'INVALID_REQUEST: id must be a string, number or null' };
  }
  if (
    'params' in request &&
    (request.params === null || typeof request.params !== 'object' || Array.isArray(request.params))
  ) {
    return { code: -32602, message: 'INVALID_PARAMS: params must be an object' };
  }
  if (typeof request.method !== 'string' || !request.method) {
    return { code: -32600, message: 'INVALID_REQUEST: method is required' };
  }
  return null;
}

function wireReply(
  body: string,
  contentType: string | undefined,
  decorate?: (request: JsonRpcRequest, response: JsonRpcResponse) => JsonRpcResponse,
  headers?: Record<string, unknown>
): { status: number; payload?: unknown } {
  const mediaType = (contentType ?? '').split(';')[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    return {
      status: 415,
      payload: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'INVALID_REQUEST: Content-Type must be application/json' } },
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch (err: any) {
    return { status: 200, payload: { jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } } };
  }
  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      return { status: 200, payload: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'INVALID_REQUEST: empty batch' } } };
    }
    const responses: JsonRpcResponse[] = [];
    for (const item of parsed) {
      const request = item as JsonRpcRequest;
      if (!request || typeof request !== 'object') continue;
      const envelopeError = wireEnvelopeError(request);
      if (envelopeError) {
        if (!('id' in (request as any))) continue;
        responses.push({ jsonrpc: '2.0', id: null, error: envelopeError } as JsonRpcResponse);
        continue;
      }
      if (!('id' in (request as any))) continue; // notifications get no entry
      const response = dispatchWire(request, headers);
      responses.push(decorate ? decorate(request, response) : response);
    }
    return { status: 200, payload: responses };
  }
  const request = parsed as JsonRpcRequest;
  const envelopeError = wireEnvelopeError(request);
  if (envelopeError) {
    return {
      status: 200,
      payload: { jsonrpc: '2.0', id: null, error: envelopeError },
    };
  }
  if (!('id' in (request as any))) return { status: 200 };
  const response = dispatchWire(request, headers);
  return { status: 200, payload: decorate ? decorate(request, response) : response };
}

/** HTTP binding (§2.2): POST /__oumv/rpc, 200 even for RPC errors. */
export function startHttpRuntime(
  decorate?: (request: JsonRpcRequest, response: JsonRpcResponse) => JsonRpcResponse
): Promise<HttpRuntimeHandle> {
  const server = http.createServer((req, res) => {
    let body = '';
    let tooLarge = false;
    req.on('data', (chunk) => {
      if (tooLarge) return;
      body += chunk;
      if (body.length > MAX_BODY_BYTES) {
        tooLarge = true;
        body = '';
      }
    });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (tooLarge) {
        res.statusCode = 413;
        res.end();
        return;
      }
      const reply = wireReply(body, req.headers['content-type'], decorate, req.headers);
      res.statusCode = reply.status;
      res.end(reply.payload === undefined ? '' : JSON.stringify(reply.payload));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as net.AddressInfo;
      resolve({
        url: `http://127.0.0.1:${address.port}/__oumv/rpc`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

export interface WsRuntimeHandle {
  url: string;
  close: () => Promise<void>;
}

function acceptKey(key: string): string {
  return crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');
}

function frame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf-8');
  if (payload.length < 126) return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
  const header = Buffer.alloc(4);
  header[0] = 0x81;
  header[1] = 126;
  header.writeUInt16BE(payload.length, 2);
  return Buffer.concat([header, payload]);
}

/** Minimal WS server for the client transport test (§2.4). */
export function startWsRuntime(): Promise<WsRuntimeHandle> {
  const sockets = new Set<net.Socket>();
  // A raw TCP server rather than `http.Server` + `'upgrade'`: under Bun the
  // upgrade socket accepts `write` and drops the bytes, so the 101 never reaches
  // the client and every WS case hangs. The handshake below is a few lines and
  // keeps the server honest for anything that speaks RFC 6455.
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));
    let buffer = Buffer.alloc(0);
    let upgraded = false;

    const answer = (payload: string) => socket.write(frame(payload));

    const serveFrames = () => {
      for (;;) {
        if (buffer.length < 2) return;
        let length = buffer[1] & 0x7f;
        let offset = 2;
        if (length === 126) {
          if (buffer.length < 4) return;
          length = buffer.readUInt16BE(2);
          offset = 4;
        } else if (length === 127) {
          if (buffer.length < 10) return;
          length = Number(buffer.readBigUInt64BE(2));
          offset = 10;
        }
        const masked = (buffer[1] & 0x80) !== 0;
        const maskOffset = offset;
        if (masked) offset += 4;
        if (buffer.length < offset + length) return;
        let payload = buffer.subarray(offset, offset + length);
        if (masked) {
          const mask = buffer.subarray(maskOffset, maskOffset + 4);
          payload = Buffer.from(payload.map((byte, i) => byte ^ mask[i % 4]));
        }
        const opcode = buffer[0] & 0x0f;
        buffer = buffer.subarray(offset + length);
        if (opcode === 0x8) {
          socket.end();
          return;
        }
        if (opcode !== 0x1) continue;
        // §2.4 shares the envelope rules with §2.2: batches answer arrays,
        // notifications get no frame, invalid JSON is -32700.
        const reply = wireReply(payload.toString('utf-8'), 'application/json');
        if (reply.payload !== undefined) answer(JSON.stringify(reply.payload));
      }
    };

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!upgraded) {
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd < 0) return;
        const head = buffer.subarray(0, headerEnd).toString('latin1');
        buffer = buffer.subarray(headerEnd + 4);
        const key = /^sec-websocket-key:\s*(.+)$/im.exec(head)?.[1]?.trim();
        if (!/^GET\s+\S+\s+HTTP\/1\.1/im.test(head) || !key) {
          socket.end('HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n');
          return;
        }
        upgraded = true;
        socket.write(
          [
            'HTTP/1.1 101 Switching Protocols',
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Accept: ${acceptKey(key)}`,
            '',
            '',
          ].join('\r\n')
        );
        if (!buffer.length) return;
      }
      serveFrames();
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as net.AddressInfo;
      resolve({
        url: `ws://127.0.0.1:${address.port}/__oumv/rpc`,
        close: () =>
          new Promise<void>((done) => {
            for (const socket of sockets) socket.destroy();
            server.close(() => done());
          }),
      });
    });
  });
}
