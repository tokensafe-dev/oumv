/**
 * Fixture-driven OUMV conformance runner (spec §10).
 *
 * The language-neutral cases live in `fixtures/conformance-cases.json` and are
 * executed by every runtime in the same order with the same assertions; this
 * module is the TypeScript/Node counterpart of tokensafe-backend's Go and Python
 * runners. A level claim without a report from this runner is not a certificate.
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { determineConformanceLevel, summarizeLevels } from './levels.js';
import type { ConformanceLevel, LevelStatus } from './levels.js';
import { evaluateDescriptorCase, readDescriptorFile } from './discovery.js';
import { runCrashCase, type CrashCase, type CrashLaunch } from './crash.js';
import type { DescriptorProbe } from './discovery.js';

export const SPEC_VERSION = '1.11.0';

export interface ConformanceCaseError {
  code: number;
  data?: Record<string, unknown>;
}

export interface ConformanceCase {
  id: string;
  level: 1 | 2 | 3;
  method: string;
  params: Record<string, unknown>;
  /** Setup calls needed before the assertion (currently only `verify`). */
  preconditions?: string[];
  /** Wire floor: the case is skipped (dropped from the report) when the runtime negotiates an older wire version. */
  minWireVersion?: string;
  /**
   * Dotted handshake capability path (e.g. `mutate`, `verify`). The case is dropped
   * from the report when the runtime does not advertise it as literal true — since
   * revision v1.11 this applies to any case, not only to capabilityCases, which is
   * how a read-only deployment (§8.5) certifies the surface it serves.
   */
  requiresCapability?: string;
  expectResultFields?: string[];
  expectValues?: Record<string, unknown>;
  expectError?: ConformanceCaseError;
  expectLevelEquals?: string;
  expectSha256Field?: string;
  expectArrayField?: string;
  expectEvidence?: boolean;
  /** `${EDIT_CONTENT}` or literal content whose sha256 must equal `newVersion`. */
  expectVersionMatchesContent?: string;
  /** Extra headers for this case's request only (merged after the transport's auth headers). */
  headers?: Record<string, string>;
  /**
   * Concurrency proof (revision v1.27): fire this many identical requests at the
   * same time. Exactly `successes` must be answered without an error and the rest
   * must answer `errorCode` — the OCC count-check-insert race.
   */
  parallel?: { count: number; successes: number; errorCode: number };
  /**
   * Idempotency proof (revision v1.27): send the same request (same
   * `idempotencyKey`) twice; both must succeed with byte-identical results, so a
   * replay is answered from the cache instead of re-applying the mutation.
   */
  idempotencyReplay?: boolean;
  /**
   * Active-cancel proof (revision v1.38): send this build and, while it is in
   * flight, `oumv/cancel` with its requestId; the cancel must report
   * `cancelled: true` and the build must answer `-32008 reason="cancelled"`.
   * Runs only in the opt-in timeout family.
   */
  cancelActive?: boolean;
}

export interface FixtureSpec {
  protocolVersion: string;
  fixtureVersion: number;
  levelDefinitions?: Record<string, string>;
  cases: ConformanceCase[];
  /** Server-push cases (spec §2.3/§2.4); run by `--sse`/`--ws` certificates only. */
  pushCases?: PushCase[];
  /** Cases gated on an advertised handshake capability (e.g. verify.sandboxRollback). */
  capabilityCases?: CapabilityCase[];
  /** Session-lifecycle cases: handshake with a TTL, wait for it, expect -32011. */
  sessionCases?: SessionCase[];
  /**
   * Opt-in production gate (revision v1.32): a runtime started with
   * `APP_ENV=production` and no explicit acknowledgement must not serve
   * /__oumv/rpc; the acknowledged one must. Run only with `--production`.
   */
  productionCases?: ProductionCase[];
  /** Transport-level auth cases (spec §12); run only with `auth: true` on an HTTP transport. */
  authCases?: AuthCase[];
  /** Opt-in timeout cases (revision v1.29): only with `--timeout-cases`. */
  timeoutCases?: ConformanceCase[];
  /** Host/Origin guard cases (spec §2.2, revision v1.21); status transports only. */
  crossSiteCases?: CrossSiteCase[];
  /**
   * Browser-attached cases (spec §10.2, revision v1.12): an observe/verify call the
   * runtime can only answer while a live page is attached through its browser
   * bridge. Run only with `browser: true`.
   */
  browserCases?: CapabilityCase[];
  /**
   * Workspace-policy cases (spec §3.1 rule 5, §14.2, revision v1.13): the target was
   * started with a policy that denies a method the runtime *does* register
   * (`permissions.query: false`). The refusal is `-32007` with a registry reason, not
   * method absence — so this family runs only with `policy: true` against a target
   * that was deliberately built that way.
   */
  policyCases?: CapabilityCase[];
  /**
   * Negative-contract cases (spec §4.5, revision v1.18): the request carries a
   * parameter whose capability the handshake does NOT advertise, so the runtime
   * must refuse it with -32006/data.reason=capability_not_advertised instead of
   * silently running an unsandboxed verify. A runtime that advertises the
   * capability does not get the case in its report.
   */
  absenceCases?: AbsenceCase[];
  /**
   * Discovery-registry cases (spec §9.2, revision v1.19): the runtime wrote the
   * per-workspace registry file for its profile. Host-side by nature, so they run
   * only when the certifier supplies the workspace (never for stdio sidecars).
   */
  discoveryCases?: DiscoveryCase[];
  /**
   * Transport edge cases (spec §2.2, revision v1.19): malformed frames, batches,
   * notifications, Content-Type and the `maxBodyBytes` refusal. Run only on a
   * transport that can carry a raw frame, and only for the transports the case names.
   */
  wireCases?: WireCase[];
  /**
   * Per-path `If-Match` lease cases (spec §4.3, revision v1.40). Reading the header is
   * a MAY, so the family is opt-in: `oumv-certify --if-match-lease` asks the runtime
   * to prove it, and a runtime that ignores the header still certifies without it.
   */
  leaseCases?: ConformanceCase[];
  /**
   * Kill-during-write cases (spec §4.3, revision v1.40): the certifier launches the
   * runtime, sends a mutation, `SIGKILL`s it mid-write and reads the target back.
   * Host-side by nature, so they run only when the certifier supplies a launch
   * command (`--crash-command`) and the workspace to inspect.
   */
  crashCases?: CrashCase[];
}

/** A case that only makes sense when the runtime does NOT advertise a capability. */
export interface AbsenceCase extends ConformanceCase {
  /** Dotted path in the handshake capabilities, e.g. `verify.sandboxRollback`. */
  absentCapability: string;
  /** Profiles the case applies to; unset means every profile. */
  profiles?: Array<'frontend' | 'backend'>;
}

/**
 * A case that asserts the workspace registry the runtime wrote at boot (spec
 * §9.2). The artifact is a host file, not a JSON-RPC answer, so the runner reads
 * `~/.tokensafe/runtimes/<sha256(realpath(workspace))[:16]>.json` itself.
 */
export interface DiscoveryCase {
  id: string;
  level: 1 | 2 | 3;
  /** Profile whose entry must exist; unset means the certificate's profile. */
  profile?: 'frontend' | 'backend';
  expectDescriptor: {
    /** Dotted paths that must exist on the profile entry (e.g. `capabilities.transports`). */
    fields: string[];
    /** The entry's `url` must equal the certified endpoint. */
    urlMatchesTransport?: boolean;
    /** `workspaceRoot` must equal the realpath of the probed workspace. */
    workspaceRootMatches?: boolean;
    /** POSIX mode the registry file must have (`0600`); skipped on Windows. */
    mode?: string;
    /** A sibling entry the writer must preserve (read-modify-write, atomic rename). */
    preservesProfile?: 'frontend' | 'backend';
  };
}

/** Transports a raw frame can be sent over. */
export type WireTransportName = 'http' | 'ws' | 'stdio';

/**
 * A transport-level edge case (spec §2.2): a frame the ordinary request model
 * cannot express — malformed JSON, a batch array, a notification, an oversized
 * body, a wrong Content-Type. Declarative expectations stay minimal on purpose.
 */
export interface WireCase {
  id: string;
  level: 1 | 2 | 3;
  /** Transports the case applies to; dropped from any other certificate. */
  transports: WireTransportName[];
  /** Raw body sent verbatim. */
  rawBody?: string;
  /** Send a body of this many bytes instead (the §2.2 maxBodyBytes probe). */
  rawBodyBytes?: number;
  /** Headers for this probe only (e.g. a wrong Content-Type). */
  headers?: Record<string, string>;
  /** HTTP status the binding must answer before dispatch (413/415). */
  expectHttpStatus?: number;
  /** JSON-RPC error the answer must carry. */
  expectError?: ConformanceCaseError;
  /** A normal handshake must still succeed after the probe. */
  expectAlive?: boolean;
  /** A notification (no id) must produce no response frame at all. */
  expectNoResponse?: boolean;
  /** The response must echo a null id (JSON-RPC 2.0 allows it). */
  expectNullId?: boolean;
  /** Dotted paths that must exist (and be non-empty) on `result` (e.g. `runtimeInfo.workspaceRoot`). */
  expectResultPaths?: string[];
  /** Batch: ids that must carry a result (notifications excluded). */
  expectBatchResultIds?: Array<string | number>;
  /** Batch: id → error code that entry must carry. */
  expectBatchErrors?: Record<string, number>;
}

/** Options for a raw-frame probe. */
export interface RawRequestOptions {
  headers?: Record<string, string>;
  /** How long to wait for a frame (used by the "notification gets no answer" case). */
  waitMs?: number;
}

/** A probe that sends an unparsed body and reports the transport status. */
export interface RawTransport extends RpcTransport {
  requestRaw(
    payload: string,
    options?: RawRequestOptions
  ): Promise<{ status?: number; response?: JsonRpcResponse | JsonRpcResponse[] }>;
}

export function isRawTransport(transport: RpcTransport): transport is RawTransport {
  return typeof (transport as Partial<RawTransport>).requestRaw === 'function';
}

/** A case that only makes sense when the runtime advertises a capability. */
export interface CapabilityCase extends ConformanceCase {
  /** Dotted path in the handshake capabilities, e.g. `verify.sandboxRollback`. */
  requiresCapability: string;
  /** Paths removed before the case so a leftover from a previous run cannot fail it. */
  cleanup?: string[];
  /** One follow-up call whose expectations the case also asserts (atomicity probes). */
  followUp?: ConformanceCase;
}

/** A production-gate probe: the locked endpoint vs the acknowledged one. */
export interface ProductionCase {
  id: string;
  level: 1 | 2 | 3;
  /** True: the locked (no acknowledgement) endpoint must refuse; false: the ACKed one must serve. */
  expectUnavailable: boolean;
}

/** An expired-session case: issue a short-lived session, wait it out, expect -32011. */
export interface SessionCase extends ConformanceCase {
  /** Capability that must be advertised for this case to run (e.g. `sessions.ttlSeconds`). */
  requiresCapability?: string;
  /** Lifetime requested from the handshake; the runner waits ttl + 300 ms. */
  ttlSeconds?: number;
  /**
   * Close the session with `oumv/disconnect` and assert the next call answers
   * -32011 session_expired (revision v1.31).
   */
  disconnect?: boolean;
  /**
   * Per-session request limit requested from the handshake (wire 1.8.0). When set,
   * the runner issues `requests` calls in that session: the first
   * `rateLimitRequests` must satisfy the case's result assertions and the rest must
   * answer `expectError` (-32012 with data.reason=rate_limited).
   */
  rateLimitRequests?: number;
  /** How many calls to issue when `rateLimitRequests` is set (default: limit + 1). */
  requests?: number;
  /**
   * Wire 1.11.0: handshake for the capability probe, then call WITHOUT the issued
   * `sessionId` — the runtime must answer -32011 `session_required`.
   */
  omitSession?: boolean;
}

/** Which credential defect an auth case sends (spec §2.2/§12). */
export type AuthFailureMode = 'missing' | 'invalid' | 'wrong-scheme';

/**
 * A transport-level auth case (spec §12): the same ordinary request, carrying a
 * credential the runtime must refuse *before* dispatch. The refusal is an HTTP
 * status plus a JSON-RPC error envelope, so this family only runs on a transport
 * that can report a status, against a target started with auth enabled.
 */
export interface AuthCase extends ConformanceCase {
  /** Which credential defect the probe sends. */
  auth: AuthFailureMode;
  /** HTTP status the binding must answer before dispatch (401, or 403 for a tokenless non-loopback bind). */
  expectHttpStatus: number;
}

/**
 * A Host/Origin probe (spec §2.2, revision v1.21). The runner sends the request
 * with exactly this header and expects the binding to refuse it before dispatch
 * with 403 + data.reason, or to accept a loopback control.
 */
export interface CrossSiteCase extends ConformanceCase {
  /** Which guard header the probe overrides. */
  header: 'Origin' | 'Host';
  /** Header value sent verbatim. */
  value: string;
  /**
   * The Host rule is skipped when a token is configured (a rebinding page cannot
   * present it), so a Host probe only runs against a tokenless target.
   */
  requiresNoToken?: boolean;
  /**
   * A Host probe that proves the token exception (revision v1.40): with a
   * credential configured the mismatch is served, because the credential rule
   * already refused every request a rebinding page could make. Only runs when
   * the target authenticates.
   */
  requiresToken?: boolean;
  expectHttpStatus: number;
}

/** A pushed event: SSE `event:`/`id:`/`data:`, or a WS notification method/params. */
export interface PushEvent {
  event: string;
  id: string;
  data: Record<string, unknown>;
}

/** A live push channel the runner asserts against. */
export interface PushEventSource {
  kind: 'sse' | 'ws';
  /** Opens the channel before the suite runs (SSE connects eagerly). */
  start?(): Promise<void>;
  /** Cursor of the last delivered event ('' for transports without replay). */
  lastEventId(): string;
  waitFor(event: string, match: Record<string, unknown>, timeoutMs: number): Promise<PushEvent>;
  /** SSE only: reconnect from `lastEventId` so the server replays what was missed. */
  reconnect(lastEventId: string): Promise<void>;
  close(): Promise<void> | void;
}

export interface PushCase {
  id: string;
  level: 1 | 2 | 3;
  transport: 'sse' | 'ws';
  trigger: { method: string; params: Record<string, unknown> };
  expectEvents: Array<{ event: string; data?: Record<string, unknown> }>;
  replay?: { expectEvents?: Array<{ event: string; data?: Record<string, unknown> }> };
}

/** Concrete values substituted for `${MARKER}` placeholders in case params. */
export interface CaseMarkers {
  fixtureFile: string;
  missingFile: string;
  editTarget: string;
  newFile: string;
  editVersion: string;
  editContent: string;
  brokenContent: string;
  l2Target: string;
  l3Target: string;
  verifyTarget: string;
  symbolFile: string;
  symbolName: string;
  symbolReplacement: string;
  symbolVersion: string;
  symbolFileContent: string;
  deleteFile: string;
  deleteVersion: string;
  renameSource: string;
  renameTarget: string;
  renameVersion: string;
  // wire 1.3.0: the version of editContent once written, and the text a
  // mode=patch hunk splices over it (the whole content, replaced)
  editContentVersion: string;
  patchReplacement: string;
  // fixtures v8: the file a push case creates to prove `state`/notifications
  pushFile: string;
  pushContent: string;
  // fixtures v9: the target a sandbox capability case dispatches against
  sandboxTarget: string;
  // fixtures v10: the two files an applyEdit batch creates, and their content
  batchFileA: string;
  batchFileB: string;
  batchContent: string;
  // fixtures v12: the §4.1 freshness token captured from the runtime's observe
  workspaceVersion: string;
  // fixtures v15: the live element and action a browser-attached case drives
  browserTarget: string;
  browserAction: string;
  // fixtures v22: a BOM+CRLF text target, its exact content and raw-byte version
  bomCrlfFile: string;
  bomCrlfContent: string;
  bomCrlfVersion: string;
  // fixtures v22: a symlink inside the workspace that points outside it
  symlinkFile: string;
  symlinkOutside: string;
  // fixtures v27: an unparsed (.txt) file the uniqueness case creates itself
  duplicateFile: string;
}

export interface CaseResult {
  id: string;
  level: 1 | 2 | 3;
  status: 'passed' | 'failed' | 'skipped';
  error?: string;
}

export interface FixtureReport {
  adapterName: string;
  framework?: string;
  specVersion: string;
  fixtureVersion: number;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  attainedLevel: ConformanceLevel;
  levels: Record<'1' | '2' | '3', LevelStatus>;
  cases: CaseResult[];
  generatedAt: string;
  environment?: Record<string, unknown>;
  /** Per-family execution verdict: ran | notRun | n/a (spec §10.3, revision v1.20). */
  familyCoverage?: Record<FamilyName, FamilyCoverageStatus>;
  /** Families that were applicable but never executed; a report with entries is incomplete. */
  notRun?: FamilyNotRun[];
}

export const FAMILIES = [
  'cases',
  'pushCases',
  'capabilityCases',
  'authCases',
  'crossSiteCases',
  'absenceCases',
  'discoveryCases',
  'wireCases',
  'leaseCases',
  'policyCases',
  'browserCases',
  'sessionCases',
  'crashCases',
] as const;

export type FamilyName = (typeof FAMILIES)[number];
export type FamilyCoverageStatus = 'ran' | 'notRun' | 'n/a';

export interface FamilyNotRun {
  family: FamilyName;
  reason: string;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: JsonRpcError;
}

/** Per-request controls a case may set; absent means "use the transport defaults". */
export interface RpcRequestOptions {
  /** Extra headers for this request only, merged after the transport's own auth headers. */
  headers?: Record<string, string>;
  /** Send this request with no credential at all (auth-negative probes). */
  omitAuth?: boolean;
}

/** Minimal transport surface the fixture runner needs. */
export interface RpcTransport {
  name: string;
  /**
   * True when the binding carries per-request headers (§2.2 HTTP). A WebSocket
   * frame cannot: RFC 6455 has no header channel, so a case that needs `If-Match`
   * is not applicable there and is dropped from that certificate.
   */
  supportsHeaders?: boolean;
  request(request: JsonRpcRequest, options?: RpcRequestOptions): Promise<JsonRpcResponse>;
  /** True while the request with this id is awaiting its response (cancel cases poll it). */
  pending?(id: string | number | null): boolean;
  close?(): Promise<void> | void;
}

/** A transport that also reports the transport status (auth cases assert it). */
export interface StatusTransport extends RpcTransport {
  requestWithStatus(
    request: JsonRpcRequest,
    options?: RpcRequestOptions
  ): Promise<{ status?: number; response: JsonRpcResponse }>;
}

export function isStatusTransport(transport: RpcTransport): transport is StatusTransport {
  return typeof (transport as Partial<StatusTransport>).requestWithStatus === 'function';
}

const MARKER_KEYS: Record<string, keyof CaseMarkers> = {
  '${FIXTURE_FILE}': 'fixtureFile',
  '${MISSING_FILE}': 'missingFile',
  '${EDIT_TARGET_FILE}': 'editTarget',
  '${EDIT_TARGET_VERSION}': 'editVersion',
  '${NEW_FILE}': 'newFile',
  '${EDIT_CONTENT}': 'editContent',
  '${EDIT_CONTENT_VERSION}': 'editContentVersion',
  '${PATCH_REPLACEMENT}': 'patchReplacement',
  '${BROKEN_CONTENT}': 'brokenContent',
  '${L2_TARGET}': 'l2Target',
  '${L3_TARGET}': 'l3Target',
  '${VERIFY_TARGET}': 'verifyTarget',
  '${SYMBOL_FILE}': 'symbolFile',
  '${SYMBOL_NAME}': 'symbolName',
  '${SYMBOL_REPLACEMENT}': 'symbolReplacement',
  '${SYMBOL_VERSION}': 'symbolVersion',
  '${SYMBOL_FILE_CONTENT}': 'symbolFileContent',
  '${DELETE_FILE}': 'deleteFile',
  '${DELETE_VERSION}': 'deleteVersion',
  '${RENAME_SOURCE}': 'renameSource',
  '${RENAME_TARGET}': 'renameTarget',
  '${RENAME_VERSION}': 'renameVersion',
  '${PUSH_FILE}': 'pushFile',
  '${PUSH_CONTENT}': 'pushContent',
  '${SANDBOX_TARGET}': 'sandboxTarget',
  '${BATCH_FILE_A}': 'batchFileA',
  '${BATCH_FILE_B}': 'batchFileB',
  '${BATCH_CONTENT}': 'batchContent',
  '${WORKSPACE_VERSION}': 'workspaceVersion',
  '${BROWSER_TARGET}': 'browserTarget',
  '${BROWSER_ACTION}': 'browserAction',
  '${BOM_CRLF_FILE}': 'bomCrlfFile',
  '${BOM_CRLF_CONTENT}': 'bomCrlfContent',
  '${BOM_CRLF_VERSION}': 'bomCrlfVersion',
  '${SYMLINK_FILE}': 'symlinkFile',
  '${SYMLINK_OUTSIDE}': 'symlinkOutside',
  '${DUPLICATE_FILE}': 'duplicateFile',
};

/** Substitutes every `${MARKER}` in a string (params and expectations). */
export function substituteText(text: string, markers: CaseMarkers): string {
  let replaced = text;
  for (const [marker, field] of Object.entries(MARKER_KEYS)) {
    replaced = replaced.split(marker).join(String(markers[field]));
  }
  return replaced;
}

export function defaultMarkers(overrides: Partial<CaseMarkers> = {}): CaseMarkers {
  return {
    fixtureFile: '__oumv_conformance_target.py',
    missingFile: '__oumv_conformance_missing.py',
    editTarget: '__oumv_conformance_edit.py',
    newFile: '__oumv_conformance_created.py',
    editVersion: '',
    editContent: 'value = 1\n',
    editContentVersion: occVersion('value = 1\n'),
    patchReplacement: '# patched by conformance\nvalue = 1\n',
    brokenContent: 'def broken(:\n  pass\n',
    l2Target: 'app.main:app',
    l3Target: 'app/main.py',
    verifyTarget: 'GET /health',
    symbolFile: '__oumv_conformance_symbol.py',
    symbolName: 'value',
    symbolReplacement: 'def value():\n    return 42\n',
    symbolVersion: occVersion('def value():\n    return 41\n'),
    symbolFileContent: 'def value():\n    return 42\n',
    deleteFile: '__oumv_conformance_delete.py',
    deleteVersion: occVersion('value = 1\n'),
    renameSource: '__oumv_conformance_rename.py',
    renameTarget: '__oumv_conformance_renamed.py',
    renameVersion: occVersion('value = 2\n'),
    pushFile: '__oumv_conformance_push.py',
    pushContent: 'value = 3\n',
    sandboxTarget: 'POST /__oumv_sandbox_probe',
    batchFileA: '__oumv_conformance_batch_a.py',
    batchFileB: '__oumv_conformance_batch_b.py',
    batchContent: 'value = 7\n',
    workspaceVersion: '',
    browserTarget: 'btn-inc',
    browserAction: 'click',
    bomCrlfFile: '__oumv_conformance_bom_crlf.txt',
    bomCrlfContent: '\ufeff// conformance\r\n',
    bomCrlfVersion: occVersion('\ufeff// conformance\r\n'),
    symlinkFile: '__oumv_conformance_symlink.txt',
    symlinkOutside: '../oumv_conformance_outside.txt',
    duplicateFile: '__oumv_conformance_duplicate.txt',
    ...overrides,
  };
}

/** Reads a fixture file and rejects files without cases. */
export function loadFixtures(path: string): FixtureSpec {
  const raw = readFileSync(path, 'utf-8');
  let spec: FixtureSpec;
  try {
    spec = JSON.parse(raw);
  } catch (err: any) {
    throw new Error(`parse conformance fixtures: ${err.message}`);
  }
  if (!Array.isArray(spec.cases) || spec.cases.length === 0) {
    throw new Error(`fixture ${path} contains no cases`);
  }
  if (typeof spec.fixtureVersion !== 'number') {
    throw new Error(`fixture ${path} has no fixtureVersion`);
  }
  return spec;
}

/** Substitutes `${MARKER}` placeholders in params, recursing into arrays/objects. */
export function substituteMarkers(
  params: Record<string, unknown> | undefined,
  markers: CaseMarkers
): Record<string, unknown> {
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return substituteText(value, markers);
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, walk(v)]));
    }
    return value;
  };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params ?? {})) out[key] = walk(value);
  return out;
}

/** OCC version token for content (spec §4.3 `version`/`newVersion`). */
export function occVersion(content: string): string {
  return `sha256:${createHash('sha256').update(content, 'utf-8').digest('hex')}`;
}

function jsonPathValue(data: unknown, path: string): { found: boolean; value?: unknown } {
  let current: unknown = data;
  for (const segment of path.split('.')) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return { found: false };
      current = current[index];
      continue;
    }
    if (current === null || typeof current !== 'object') return { found: false };
    const record = current as Record<string, unknown>;
    if (!(segment in record)) return { found: false };
    current = record[segment];
  }
  return { found: true, value: current };
}

const EVIDENCE_PROVENANCE = new Set(['runtime', 'static', 'contract', 'inferred', 'external']);

/**
 * Evaluates every expectation a case declares. Returns '' on success, otherwise
 * the failure reason — the same wording shape the Go runner produces.
 */
export function evaluateCase(c: ConformanceCase, response: JsonRpcResponse, markers: CaseMarkers): string {
  if (c.expectError) {
    if (!response.error) {
      return `expected error code ${c.expectError.code}, got result`;
    }
    if (response.error.code !== c.expectError.code) {
      return `expected error code ${c.expectError.code}, got ${response.error.code} (${response.error.message})`;
    }
    for (const [key, want] of Object.entries(c.expectError.data ?? {})) {
      const got = response.error.data?.[key];
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        return `error data.${key} must be ${JSON.stringify(want)}, got ${JSON.stringify(got)}`;
      }
    }
    return '';
  }
  if (response.error) {
    return `expected success, got error ${response.error.code}: ${response.error.message}`;
  }

  const result = response.result;
  for (const field of c.expectResultFields ?? []) {
    if (!jsonPathValue(result, field).found) {
      return `result missing expected field ${JSON.stringify(field)}`;
    }
  }
  if (c.expectLevelEquals) {
    const level = jsonPathValue(result, 'level').value;
    if (level !== c.expectLevelEquals) {
      return `expected level ${JSON.stringify(c.expectLevelEquals)}, got ${JSON.stringify(level)}`;
    }
  }
  if (c.expectSha256Field) {
    const token = jsonPathValue(result, c.expectSha256Field).value;
    if (typeof token !== 'string' || !token.startsWith('sha256:') || token.length !== 'sha256:'.length + 64) {
      return `field ${JSON.stringify(c.expectSha256Field)} must be a sha256 OCC token, got ${JSON.stringify(token)}`;
    }
  }
  if (c.expectArrayField) {
    const value = jsonPathValue(result, c.expectArrayField).value;
    if (!Array.isArray(value) || value.length === 0) {
      return `field ${JSON.stringify(c.expectArrayField)} must be a non-empty array`;
    }
  }
  if (c.expectEvidence) {
    const evidence = jsonPathValue(result, 'data.evidence').value;
    if (!evidence || typeof evidence !== 'object') {
      return 'result must carry evidence metadata at data.evidence';
    }
    const provenance = (evidence as Record<string, unknown>).provenance;
    if (typeof provenance !== 'string' || !EVIDENCE_PROVENANCE.has(provenance)) {
      return `evidence provenance ${JSON.stringify(provenance)} is not a spec §6.2 value`;
    }
  }
  for (const [path, rawWant] of Object.entries(c.expectValues ?? {})) {
    const want = typeof rawWant === 'string' ? substituteText(rawWant, markers) : rawWant;
    const { found, value } = jsonPathValue(result, path);
    if (!found) return `result missing expected path ${JSON.stringify(path)}`;
    if (JSON.stringify(value) !== JSON.stringify(want)) {
      return `expected ${path}=${JSON.stringify(want)}, got ${JSON.stringify(value)}`;
    }
  }
  if (c.expectVersionMatchesContent) {
    const expected = substituteText(c.expectVersionMatchesContent, markers);
    const version = (result as Record<string, unknown> | undefined)?.newVersion;
    const want = occVersion(expected);
    if (version !== want) {
      return `version token must match written content: expected ${want}, got ${String(version)}`;
    }
  }
  return '';
}

/** Runs one raw-frame probe; returns '' on success or the failure reason. */
async function runWireCase(
  wireCase: WireCase,
  transport: RawTransport,
  protocolVersion: string
): Promise<string> {
  const preview = (value: unknown): string => {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return (text ?? String(value)).slice(0, 200);
  };
  const payload = wireCase.rawBodyBytes ? 'x'.repeat(wireCase.rawBodyBytes) : (wireCase.rawBody ?? '');
  const probe = await transport.requestRaw(payload, {
    ...(wireCase.headers ? { headers: wireCase.headers } : {}),
    ...(wireCase.expectNoResponse ? { waitMs: 400 } : {}),
  });
  if (wireCase.expectHttpStatus !== undefined && probe.status !== wireCase.expectHttpStatus) {
    return `expected HTTP ${wireCase.expectHttpStatus}, got ${probe.status ?? 'no status'}`;
  }
  if (wireCase.expectNoResponse && probe.response !== undefined) {
    return `expected no response frame, got ${preview(probe.response)}`;
  }
  if (wireCase.expectNullId) {
    const response = probe.response;
    if (!response || Array.isArray(response) || response.id !== null) {
      return `expected a response echoing id=null, got ${preview(response)}`;
    }
    if (response.error) {
      return `expected a result for id=null, got error ${response.error.code}: ${response.error.message}`;
    }
  }
  if (wireCase.expectBatchResultIds || wireCase.expectBatchErrors) {
    if (!Array.isArray(probe.response)) {
      return `expected a batch response array, got ${preview(probe.response)}`;
    }
    const byId = new Map<string | number, JsonRpcResponse>();
    for (const item of probe.response) {
      if (item && typeof item === 'object' && item.id !== undefined && item.id !== null) {
        byId.set(item.id, item);
      }
    }
    const expectedEntries =
      (wireCase.expectBatchResultIds?.length ?? 0) + Object.keys(wireCase.expectBatchErrors ?? {}).length;
    if (expectedEntries > 0 && probe.response.length !== expectedEntries) {
      return `batch must answer exactly ${expectedEntries} entries (notifications get none), got ${probe.response.length}`;
    }
    for (const id of wireCase.expectBatchResultIds ?? []) {
      const item = byId.get(id);
      if (!item) return `batch response is missing id ${JSON.stringify(id)}`;
      if (item.error) return `batch entry ${JSON.stringify(id)} answered error ${item.error.code}: ${item.error.message}`;
    }
    for (const [id, code] of Object.entries(wireCase.expectBatchErrors ?? {})) {
      const item = byId.get(id);
      if (!item) return `batch response is missing id ${JSON.stringify(id)}`;
      if (item.error?.code !== code) {
        return `batch entry ${JSON.stringify(id)} must answer error ${code}, got ${
          item.error ? item.error.code : 'a result'
        }`;
      }
    }
  }
  if (wireCase.expectResultPaths && wireCase.expectResultPaths.length > 0) {
    const response = probe.response;
    if (!response || Array.isArray(response) || !response.result || typeof response.result !== 'object') {
      return `expected a result object carrying ${wireCase.expectResultPaths.join(', ')}, got ${preview(response)}`;
    }
    for (const dotted of wireCase.expectResultPaths) {
      let cursor: any = response.result;
      for (const part of dotted.split('.')) {
        cursor = cursor && typeof cursor === 'object' ? cursor[part] : undefined;
      }
      if (typeof cursor !== 'string' || cursor.length === 0) {
        return `result is missing a non-empty ${dotted}`;
      }
    }
  }
  if (wireCase.expectError) {
    if (Array.isArray(probe.response)) return 'expected a single error response, got a batch array';
    const failure = evaluateCase(
      { id: wireCase.id, level: wireCase.level, method: 'wire', params: {}, expectError: wireCase.expectError },
      probe.response ?? { jsonrpc: '2.0', id: null },
      defaultMarkers()
    );
    if (failure) return failure;
  }
  if (wireCase.expectAlive) {
    const alive = await transport.request({
      jsonrpc: '2.0',
      id: `${wireCase.id}-alive`,
      method: 'oumv/handshake',
      params: { protocolVersion },
    });
    if (alive.error) {
      return `runtime did not stay alive after the probe: ${alive.error.code} ${alive.error.message}`;
    }
  }
  return '';
}

export interface RunFixturesOptions {
  adapterName: string;
  framework?: string;
  environment?: Record<string, unknown>;
  /** Called for every case; used by CLIs to stream progress. */
  onCase?: (result: CaseResult) => void;
  /** Live push channel: runs the spec's pushCases that match its kind. */
  push?: PushEventSource;
  /** How long a push case waits for its event (default 5000 ms). */
  pushTimeoutMs?: number;
  /** Handshake capabilities: capabilityCases run only when their claim is true. */
  capabilities?: undefined | Record<string, unknown>;
  /** The wire version the runtime answered in its handshake: drives minWireVersion skips and the §4.1 token capture. */
  negotiatedVersion?: string;
  /** Set when the target was started with auth enabled: runs the fixture file's `authCases`. */
  auth?: boolean;
  /**
   * Set when a live browser page is attached (Vite dev tab, Next instrumentation
   * client): runs the fixture file's `browserCases`.
   */
  browser?: boolean;
  /**
   * Target reads the `If-Match` lease (§4.3, revision v1.40): also run the fixture
   * file's `leaseCases`. Opt-in because honouring the header is a MAY.
   */
  lease?: boolean;
  /**
   * Set when the target runs with a workspace policy that denies a registered
   * method (`permissions.query: false`): runs the fixture file's `policyCases`.
   */
  policy?: boolean;
  /**
   * Set when the HTTP target applies the §2.2 Host/Origin guard: runs the
   * fixture file's `crossSiteCases`. A Host probe is skipped with a token.
   */
  crossSite?: boolean;
  /**
   * Set when the target has a slow allowlisted build command: runs the fixture
   * file's opt-in `timeoutCases` (revision v1.29).
   */
  timeoutCases?: boolean;
  /**
   * Set when the target runs in production: runs the opt-in `productionCases`
   * against `lockedUrl` (no acknowledgement) and the normal transport (ACKed).
   */
  production?: { lockedUrl: string };
  /** Adapter profile (`frontend` | `backend`); absenceCases may be profile-scoped. */
  profile?: string;
  /**
   * The workspace whose registry file the `discoveryCases` assert (spec §9.2).
   * Omitted for stdio sidecars and embedded runtimes — the family is then dropped
   * from that report, never passed by a skipped case.
   */
  discovery?: { workspace: string; home?: string; baseUrl?: string };
  /**
   * How to launch the runtime for the `crashCases` (spec §4.3): the certifier
   * spawns it, kills it mid-write and reads the workspace back. Omitted unless the
   * caller passes `--crash-command`.
   */
  crash?: CrashLaunch;
}

/** True only when the dotted capability path resolves to literal `true`. */
export function capabilityAdvertised(
  capabilities: Record<string, unknown> | undefined,
  path: string
): boolean {
  let current: unknown = capabilities;
  for (const segment of path.split('.')) {
    if (!current || typeof current !== 'object') return false;
    current = (current as Record<string, unknown>)[segment];
  }
  return current === true;
}

/**
 * Capabilities a read-write runtime MUST advertise (spec §10.1, revision v1.21):
 * Level 2 certifies "OCC mutations", so a case gated on one of them is recorded
 * as failed — not dropped — when the runtime neither advertises it nor declares
 * `readOnly: true`. Otherwise a runtime reaches Level 2 by simply not advertising
 * the guarantee Level 2 exists to prove. A read-only deployment (§8.5) is exempt:
 * its `readOnly` capability cases assert that the mutating methods are absent.
 */
export const MANDATORY_CAPABILITIES: readonly string[] = ['mutate.occ'];

/** The failure for a mandatory capability the runtime did not advertise, or null. */
export function unadvertisedMandatory(
  capabilities: Record<string, unknown> | undefined,
  required: string,
  level: 1 | 2 | 3
): string | null {
  // Level 1 does not certify mutations (§10.1): a Level-1 case gated on OCC is
  // dropped as before, so a runtime without mutate still certifies Level 1.
  if (level < 2) return null;
  if (!MANDATORY_CAPABILITIES.includes(required)) return null;
  if (capabilityAdvertised(capabilities, 'readOnly')) return null;
  return (
    `capability ${required} is not advertised: a read-write runtime must advertise it to certify ` +
    'Level 2 (§10.1), and a read-only deployment must declare capabilities.readOnly (§8.5)'
  );
}

/** Every expected key must equal the pushed payload (markers substituted). */
function matchesPushPayload(
  data: Record<string, unknown>,
  expected: Record<string, unknown> | undefined,
  markers: CaseMarkers
): boolean {
  for (const [key, rawWant] of Object.entries(expected ?? {})) {
    const want = typeof rawWant === 'string' ? substituteText(rawWant, markers) : rawWant;
    if (JSON.stringify(data?.[key]) !== JSON.stringify(want)) return false;
  }
  return true;
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Numeric dotted-version compare: true only when `version` is known and >= `min`. */
export function wireVersionAtLeast(version: string | undefined, min: string): boolean {
  if (!version) return false;
  const parse = (value: string): [number, number, number] => {
    const parts = String(value).split('.').map((n) => {
      const num = Number(n);
      return Number.isFinite(num) && num >= 0 ? num : 0;
    });
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
  };
  const a = parse(version);
  const b = parse(min);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return true;
}

/**
 * Removes leftover files before a case that creates them, so a previous run
 * (or a crashed certificate) cannot turn mode=create into CONFLICT_DETECTED.
 */
let cleanupSeq = 0;

async function cleanupPaths(
  transport: RpcTransport,
  paths: string[],
  markers: CaseMarkers,
  sessionId?: string
): Promise<void> {
  for (const rawPath of paths) {
    const path = substituteText(String(rawPath), markers);
    if (!path) continue;
    // Unique ids: a late answer to a timed-out probe must never resolve the next call.
    const id = `cleanup-${++cleanupSeq}`;
    const session = sessionId ? { sessionId } : {};
    const probe = await transport.request({
      jsonrpc: '2.0',
      id: `${id}-probe`,
      method: 'oumv/getSource',
      params: { path, ...session },
    });
    const version = (probe.result as Record<string, unknown> | undefined)?.version;
    if (!probe.error && typeof version === 'string') {
      await transport.request({
        jsonrpc: '2.0',
        id: `${id}-delete`,
        method: 'oumv/applyEdit',
        params: { path, mode: 'delete', expectedVersion: version, ...session },
      });
    }
  }
}

/**
 * Runs one push case: make the trigger idempotent, fire it, then assert the
 * delivered event (and, for SSE, that `Last-Event-ID` replays it).
 * Returns '' on success or the failure reason.
 */
async function runPushCase(
  pushCase: PushCase,
  transport: RpcTransport,
  source: PushEventSource,
  markers: CaseMarkers,
  timeoutMs: number,
  sessionId?: string
): Promise<string> {
  const substituted = substituteMarkers(pushCase.trigger.params, markers);
  const params = sessionId && !substituted.sessionId ? { ...substituted, sessionId } : substituted;
  const targetPath = String(params.path ?? '');
  await cleanupPaths(transport, targetPath ? [targetPath] : [], markers, sessionId);

  const cursorBefore = source.lastEventId();
  const trigger = await transport.request({
    jsonrpc: '2.0',
    id: `${pushCase.id}-trigger`,
    method: pushCase.trigger.method,
    params,
  });
  if (trigger.error) {
    return `trigger failed: ${trigger.error.code} ${trigger.error.message}`;
  }

  for (const expectation of pushCase.expectEvents) {
    const match = substituteMarkers(expectation.data, markers);
    try {
      await source.waitFor(expectation.event, match, timeoutMs);
    } catch (err: any) {
      return err.message;
    }
  }

  if (pushCase.replay) {
    if (source.kind !== 'sse') return 'replay is only defined for SSE (Last-Event-ID)';
    await source.reconnect(cursorBefore);
    for (const expectation of pushCase.replay.expectEvents ?? []) {
      try {
        await source.waitFor(expectation.event, substituteMarkers(expectation.data, markers), timeoutMs);
      } catch (err: any) {
        return `replay: ${err.message}`;
      }
    }
  }
  return '';
}


/**
 * Runs every fixture case over the transport and builds a report conforming to
 * `schemas/conformance-report.json`.
 */
/**
 * Honest family accounting (spec §10.3, revision v1.20). A family that is part of
 * the fixtures but produced no result is either not applicable to this run
 * (`n/a`: no raw transport, no browser page, auth not enabled, capability
 * advertised) or was applicable and never executed (`notRun`, with the reason).
 * Certification compares `notRun`; a family may not silently disappear.
 */
function familyCoverageFor(
  spec: FixtureSpec,
  results: CaseResult[],
  transport: RpcTransport,
  options: RunFixturesOptions
): { familyCoverage: Record<FamilyName, FamilyCoverageStatus>; notRun: FamilyNotRun[] } {
  const owners = new Map<string, FamilyName>();
  for (const family of FAMILIES) {
    const cases = (spec[family] as unknown as Array<{ id: string }> | undefined) ?? [];
    for (const testCase of cases) owners.set(testCase.id, family);
  }

  const ran = new Set<FamilyName>();
  for (const result of results) {
    const owner = owners.get(result.id);
    if (owner) ran.add(owner);
  }

  const familyCoverage = {} as Record<FamilyName, FamilyCoverageStatus>;
  const notRun: FamilyNotRun[] = [];
  for (const family of FAMILIES) {
    const cases = (spec[family] as unknown as unknown[] | undefined) ?? [];
    if (cases.length === 0) continue;
    if (ran.has(family)) {
      familyCoverage[family] = 'ran';
      continue;
    }
    const reason = notRunReason(family);
    if (reason) {
      familyCoverage[family] = 'notRun';
      notRun.push({ family, reason });
    } else {
      familyCoverage[family] = 'n/a';
    }
  }
  return { familyCoverage, notRun };

  function notRunReason(family: FamilyName): string | null {
    switch (family) {
      case 'cases':
        return 'the ordered case family produced no result';
      case 'capabilityCases':
      case 'sessionCases':
      case 'absenceCases':
        return options.capabilities ? null : 'the runner had no handshake capabilities';
      case 'discoveryCases': {
        if (options.discovery) {
          const hasProfile = Boolean(options.profile) || (spec.discoveryCases ?? []).some((c) => c.profile);
          return hasProfile ? null : 'no profile was supplied for discovery';
        }
        return transport.name === 'stdio' ? null : 'no discovery probe was supplied (--discovery-workspace)';
      }
      case 'wireCases':
        return null;
      case 'authCases':
        if (!options.auth) return null;
        return isStatusTransport(transport) ? null : 'auth is enabled but the transport cannot report a status';
      case 'crossSiteCases':
        if (!options.crossSite) return null;
        return isStatusTransport(transport) ? null : 'the transport cannot report an HTTP status';
      case 'browserCases':
        return options.browser && !options.capabilities ? 'browser cases need handshake capabilities' : null;
      case 'policyCases':
        return options.policy && !options.capabilities ? 'policy cases need handshake capabilities' : null;
      case 'leaseCases':
        // Opt-in: reading `If-Match` is a MAY, so an unasked family does not apply.
        return null;
      case 'crashCases':
        // Opt-in like the push family: launching the runtime is the certifier's own
        // privilege, so a run without `--crash-command` does not apply rather than
        // leaving the report incomplete.
        return null;
      case 'pushCases':
        return null;
      default:
        return null;
    }
  }
}

/**
 * Runs the opt-in production gate (revision v1.32): every locked probe against
 * `lockedUrl`, every acknowledged probe against the certified transport.
 */
export async function runProductionCases(
  transport: RpcTransport,
  spec: FixtureSpec,
  lockedUrl: string
): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const productionCase of spec.productionCases ?? []) {
    const result: CaseResult = { id: productionCase.id, level: productionCase.level, status: 'passed' };
    let failure = '';
    if (productionCase.expectUnavailable) {
      try {
        const response = await fetch(lockedUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: productionCase.id,
            method: 'oumv/handshake',
            params: { protocolVersion: spec.protocolVersion },
          }),
        });
        const text = await response.text();
        let body: Record<string, unknown> | null = null;
        try {
          body = JSON.parse(text) as Record<string, unknown>;
        } catch {}
        if (response.status === 200 && body && body.result) {
          failure = `locked endpoint served the handshake (HTTP ${response.status})`;
        }
      } catch {
        // connection refused / DNS failure: the endpoint is unavailable, which is the requirement
      }
    } else {
      const handshake = await transport.request({
        jsonrpc: '2.0',
        id: productionCase.id,
        method: 'oumv/handshake',
        params: { protocolVersion: spec.protocolVersion },
      });
      const handshakeResult = handshake.result as Record<string, unknown> | undefined;
      if (handshake.error || !handshakeResult?.protocolVersion) {
        failure = `acknowledged endpoint refused the handshake: ${
          handshake.error ? `${handshake.error.code} ${handshake.error.message}` : 'no protocolVersion'
        }`;
      }
    }
    if (failure) {
      result.status = 'failed';
      result.error = failure;
    }
    results.push(result);
  }
  return results;
}

/** A production-only report: the two gate cases, no other family. */
export async function runProductionSuite(
  transport: RpcTransport,
  spec: FixtureSpec,
  options: { adapterName: string; framework?: string; environment?: Record<string, unknown>; lockedUrl: string }
): Promise<FixtureReport> {
  const results = await runProductionCases(transport, spec, options.lockedUrl);
  const passed = results.filter((entry) => entry.status === 'passed').length;
  return {
    adapterName: options.adapterName,
    ...(options.framework ? { framework: options.framework } : {}),
    specVersion: spec.protocolVersion,
    fixtureVersion: spec.fixtureVersion,
    total: results.length,
    passed,
    failed: results.length - passed,
    skipped: 0,
    attainedLevel: determineConformanceLevel(results),
    levels: summarizeLevels(results) as unknown as Record<'1' | '2' | '3', LevelStatus>,
    familyCoverage: {} as Record<FamilyName, FamilyCoverageStatus>,
    notRun: [],
    cases: results,
    generatedAt: new Date().toISOString(),
    ...(options.environment ? { environment: options.environment } : {}),
  };
}

export async function runFixtureSuite(
  transport: RpcTransport,
  spec: FixtureSpec,
  markers: CaseMarkers,
  options: RunFixturesOptions
): Promise<FixtureReport> {
  const results: CaseResult[] = [];
  // Certifier scripts enable the opt-in timeout family through the environment,
  // so every transport test in that run exercises it without per-call options.
  const timeoutCasesEnabled =
    options.timeoutCases ?? (typeof process !== 'undefined' && process.env.TOKENSAFE_CONFORMANCE_TIMEOUT_CASES === '1');
  options = { ...options, timeoutCases: timeoutCasesEnabled };

  // Capabilities drive the case gating: capabilityCases, and since revision v1.11 any
  // case carrying `requiresCapability` (a read-only runtime has no mutating methods,
  // §8.5). A caller that already handshook passes them in; when it did not and the
  // spec actually has gated cases, ask the runtime once instead of silently dropping
  // every one of them.
  // When that probe fails, the gated cases are recorded as failed with the reason:
  // a runtime whose handshake is broken must not lose its mutating cases quietly.
  const gatedCases = [...spec.cases, ...(spec.capabilityCases ?? [])];
  let probeFailure: string | null = null;
  let suiteSessionId: string | undefined;
  if (!options.capabilities && gatedCases.some((c) => c.requiresCapability)) {
    const probe = await transport.request({
      jsonrpc: '2.0',
      id: 'fixtures-handshake',
      method: 'oumv/handshake',
      params: { protocolVersion: spec.protocolVersion },
    });
    const result = probe.result as Record<string, unknown> | undefined;
    if (!probe.error && result) {
      if (result.capabilities && typeof result.capabilities === 'object') {
        options.capabilities = result.capabilities as Record<string, unknown>;
      }
      if (typeof result.sessionId === 'string' && result.sessionId) {
        suiteSessionId = result.sessionId;
      }
      if (!options.negotiatedVersion && typeof result.protocolVersion === 'string') {
        options.negotiatedVersion = result.protocolVersion;
      }
    }
    if (!options.capabilities) {
      probeFailure = probe.error
        ? `capability probe handshake failed: ${probe.error.code} ${probe.error.message}`
        : 'capability probe handshake returned no capabilities';
    }
  }

  // §3 (wire 1.11.0): a runtime that meters calls requires a sessionId, so the suite
  // establishes one session per transport and carries it into every dispatched case.
  // A caller that supplied capabilities skipped the probe handshake above; ask once.
  if (!suiteSessionId && wireVersionAtLeast(spec.protocolVersion, '1.11.0')) {
    const sessionProbe = await transport.request({
      jsonrpc: '2.0',
      id: 'fixtures-session',
      method: 'oumv/handshake',
      params: { protocolVersion: spec.protocolVersion },
    });
    const sessionResult = sessionProbe.result as Record<string, unknown> | undefined;
    if (typeof sessionResult?.sessionId === 'string' && sessionResult.sessionId) {
      suiteSessionId = sessionResult.sessionId;
    }
  }
  const withSession = (params: Record<string, unknown>, method: string): Record<string, unknown> => {
    if (!suiteSessionId) return params;
    if (method === 'oumv/handshake' || method === 'handshake' || method === 'oumv/disconnect') return params;
    if (params && typeof params.sessionId === 'string') return params;
    return { ...params, sessionId: suiteSessionId };
  };

  // §4.1 result versioning (wire 1.6.0): the ifVersion cases need the runtime's
  // CURRENT token, and earlier cases legitimately mutate the workspace, so it is
  // captured just in time (right before a case that references it) rather than
  // once up front. Skipped for older wire versions, where the token does not exist.
  const captureWorkspaceVersion = async (): Promise<void> => {
    if (!wireVersionAtLeast(options.negotiatedVersion, '1.6.0')) return;
    const probe = await transport.request({
      jsonrpc: '2.0',
      id: 'workspace-version-probe',
      method: 'oumv/observe',
      params: withSession({ level: 'L0' }, 'oumv/observe'),
    });
    const token = (probe.result as Record<string, unknown> | undefined)?.workspaceVersion;
    if (typeof token === 'string' && token) markers.workspaceVersion = token;
  };
  const needsWorkspaceVersion = (value: unknown): boolean => {
    if (typeof value === 'string') return value.includes('${WORKSPACE_VERSION}');
    if (Array.isArray(value)) return value.some(needsWorkspaceVersion);
    if (value && typeof value === 'object') {
      return Object.values(value as Record<string, unknown>).some(needsWorkspaceVersion);
    }
    return false;
  };

  // Opt-in families share the ordered loop: a step in front of the cases, so the
  // lease can be proven against the runtime's own file before the suite edits it.
  const orderedCases = options.lease ? [...(spec.leaseCases ?? []), ...spec.cases] : spec.cases;
  for (const testCase of orderedCases) {
    // stdio has one reader; concurrent frames cannot be interleaved there, so the
    // parallel OCC case applies to HTTP/WS transports only.
    if (testCase.parallel && transport.name === 'stdio') continue;
    if (testCase.minWireVersion && !wireVersionAtLeast(options.negotiatedVersion, testCase.minWireVersion)) continue;
    // A case that needs an unadvertised capability (a mutating or verifying case on a
    // read-only runtime, §8.5) is not part of this runtime's report at all — unless
    // the capability is mandatory for a read-write runtime (OCC, §10.1) or the
    // capabilities could not be probed, which fail the case instead.
    if (testCase.requiresCapability && !capabilityAdvertised(options.capabilities, testCase.requiresCapability)) {
      const reason = probeFailure ?? unadvertisedMandatory(options.capabilities, testCase.requiresCapability, testCase.level);
      if (!reason) continue;
      const result: CaseResult = { id: testCase.id, level: testCase.level, status: 'failed', error: reason };
      results.push(result);
      options.onCase?.(result);
      continue;
    }
    // A per-request header (`If-Match`, §4.3) needs a binding that carries headers; a
    // transport without them cannot send the lease at all, so the case is not part of
    // its report. The capability gate above still runs first: a read-write runtime that
    // lacks `mutate.occ` fails its lease cases rather than dropping them (§10.1).
    if (testCase.headers && !transport.supportsHeaders) continue;
    if (needsWorkspaceVersion(testCase.params)) await captureWorkspaceVersion();
    const result: CaseResult = { id: testCase.id, level: testCase.level, status: 'passed' };
    let failure = '';

    for (const precondition of testCase.preconditions ?? []) {
      if (precondition !== 'verify') {
        failure = `unknown precondition ${JSON.stringify(precondition)}`;
        break;
      }
      const response = await transport.request({
        jsonrpc: '2.0',
        id: `${testCase.id}-precondition`,
        method: 'oumv/verify',
        params: withSession({ target: markers.verifyTarget, action: 'conformance-probe' }, 'oumv/verify'),
      });
      if (response.error) {
        failure = `verify precondition failed: ${response.error.code} ${response.error.message}`;
        break;
      }
    }

    const params = withSession(substituteMarkers(testCase.params, markers), testCase.method);
    // Headers carry markers too (`If-Match: ${EDIT_CONTENT_VERSION}` is a lease).
    const caseHeaders = testCase.headers
      ? substituteMarkers(testCase.headers, markers) as Record<string, string>
      : undefined;
    if (!failure && testCase.parallel) {
      const { count, successes, errorCode } = testCase.parallel;
      const responses = await Promise.all(
        Array.from({ length: count }, (_, index) =>
          transport.request(
            { jsonrpc: '2.0', id: `${testCase.id}-${index}`, method: testCase.method, params },
            caseHeaders ? { headers: caseHeaders } : undefined
          )
        )
      );
      const passed = responses.filter((response) => !response.error).length;
      const refused = responses.filter((response) => response.error?.code === errorCode).length;
      if (passed !== successes || refused !== count - successes) {
        failure = `parallel ${count}x: expected ${successes} success and ${count - successes} error ${errorCode}, ` +
          `got ${passed} success and ${responses.map((r) => (r.error ? r.error.code : 'ok')).join(',')}`;
      }
    } else if (!failure && testCase.idempotencyReplay) {
      const first = await transport.request(
        { jsonrpc: '2.0', id: `${testCase.id}-1`, method: testCase.method, params },
        caseHeaders ? { headers: caseHeaders } : undefined
      );
      const second = await transport.request(
        { jsonrpc: '2.0', id: `${testCase.id}-2`, method: testCase.method, params },
        caseHeaders ? { headers: caseHeaders } : undefined
      );
      if (first.error) {
        failure = `idempotency first call failed: ${first.error.code} ${first.error.message}`;
      } else if (second.error) {
        failure = `idempotency replay failed: ${second.error.code} ${second.error.message}`;
      } else if (JSON.stringify(first.result) !== JSON.stringify(second.result)) {
        failure = 'idempotency replay returned a different result instead of the cached one';
      }
    } else if (!failure) {
      const response = await transport.request(
        { jsonrpc: '2.0', id: testCase.id, method: testCase.method, params },
        caseHeaders ? { headers: caseHeaders } : undefined
      );
      failure = evaluateCase(testCase, response, markers);
    }

    if (failure) {
      result.status = 'failed';
      result.error = failure;
    }
    results.push(result);
    options.onCase?.(result);
  }

  // Opt-in timeout cases: the target must be built with a slow allowlisted
  // command; only a certifier that asked for them exercises the family.
  if (options.timeoutCases) {
    for (const timeoutCase of spec.timeoutCases ?? []) {
      if (timeoutCase.requiresCapability && !capabilityAdvertised(options.capabilities, timeoutCase.requiresCapability)) {
        continue;
      }
      const result: CaseResult = { id: timeoutCase.id, level: timeoutCase.level, status: 'passed' };
      const params = withSession(substituteMarkers(timeoutCase.params, markers), timeoutCase.method);
      let failure: string | null = null;
      if (timeoutCase.cancelActive) {
        // The host can lose this race on its own: PHP's built-in server forks
        // workers that all accept the same socket, so a worker blocked in the
        // build can be handed the cancel too and only reads it once the build has
        // exited — the cancel then answers `finished` (or `not_running` when the
        // marker was never seen). That is the host's concurrency, not the
        // adapter's cancellation, and the claim under test is the adapter's, so
        // the attempt is repeated a bounded number of times with a fresh
        // requestId. Every attempt's answer is reported if they all miss, so a
        // broken cancel still fails and still says why.
        const attempts = 5;
        const answers: string[] = [];
        for (let attempt = 1; attempt <= attempts; attempt++) {
          const activeId = `${timeoutCase.id}-active-${attempt}`;
          const pending = transport.request({
            jsonrpc: '2.0',
            id: activeId,
            method: timeoutCase.method,
            params: { ...params, requestId: activeId },
          });
          // A fixed delay races a fast build that finishes first; wait (bounded)
          // until the transport reports the build in-flight, then cancel at once.
          if (transport.pending) {
            const deadline = Date.now() + 2_000;
            while (!transport.pending(activeId) && Date.now() < deadline) {
              await new Promise((resolve) => setTimeout(resolve, 5));
            }
          }
          const cancel = await transport.request({
            jsonrpc: '2.0',
            id: `${timeoutCase.id}-cancel-${attempt}`,
            method: 'oumv/cancel',
            params: withSession({ requestId: activeId }, 'oumv/cancel'),
          });
          const response = await pending;
          const answered = cancel.result as Record<string, unknown> | undefined;
          const cancelled = answered?.cancelled;
          const reason = (response.error?.data as Record<string, unknown> | undefined)?.reason;
          if (cancelled !== true) {
            answers.push(
              `cancelled=${String(cancelled)}${answered?.reason ? ` (${String(answered.reason)})` : ''}`
            );
            continue;
          }
          if (!response.error || response.error.code !== -32008 || reason !== 'cancelled') {
            failure = `cancelled build answered ${response.error ? `${response.error.code} ${String(reason ?? '')}` : 'a result'}`;
          }
          break;
        }
        if (failure === null && answers.length === attempts) {
          failure = `${answers.length} attempts failed: ${answers.join(', ')}`;
        }
      } else {
        const response = await transport.request({
          jsonrpc: '2.0',
          id: timeoutCase.id,
          method: timeoutCase.method,
          params,
        });
        failure = evaluateCase(timeoutCase, response, markers);
      }
      if (failure) {
        result.status = 'failed';
        result.error = failure;
      }
      results.push(result);
      options.onCase?.(result);
    }
  }

  // Push cases run only for the transport this certificate is produced for: a
  // certificate names one transport, and a claim without a report is not made.
  if (options.push) {    for (const pushCase of spec.pushCases ?? []) {
      if (pushCase.transport !== options.push.kind) continue;
      const result: CaseResult = { id: pushCase.id, level: pushCase.level, status: 'passed' };
      const failure = await runPushCase(
        pushCase,
        transport,
        options.push,
        markers,
        options.pushTimeoutMs ?? 5_000,
        suiteSessionId
      );
      if (failure) {
        result.status = 'failed';
        result.error = failure;
      }
      results.push(result);
      options.onCase?.(result);
    }
  }

  // Capability cases prove an advertised claim. A runtime that does not advertise
  // it is not penalised: the case is not part of that report at all, so levels
  // stay comparable and no claim is ever certified by a skipped case.
  if (options.capabilities) {
    for (const capabilityCase of spec.capabilityCases ?? []) {
      // A policy-off certificate runs against a runtime whose query permission is
      // switched off: the query capability cases require exactly that permission,
      // so they cannot be part of this report (the policyCases family proves the
      // refusal instead).
      if (options.policy && capabilityCase.requiresCapability === 'observeQuery.readOnly') {
        continue;
      }
      if (!capabilityAdvertised(options.capabilities, capabilityCase.requiresCapability)) {
        const reason = unadvertisedMandatory(options.capabilities, capabilityCase.requiresCapability, capabilityCase.level);
        if (!reason) continue;
        const result: CaseResult = { id: capabilityCase.id, level: capabilityCase.level, status: 'failed', error: reason };
        results.push(result);
        options.onCase?.(result);
        continue;
      }
      const result: CaseResult = { id: capabilityCase.id, level: capabilityCase.level, status: 'passed' };
      if (needsWorkspaceVersion(capabilityCase.params)) await captureWorkspaceVersion();
      await cleanupPaths(transport, capabilityCase.cleanup ?? [], markers, suiteSessionId);
      const response = await transport.request({
        jsonrpc: '2.0',
        id: capabilityCase.id,
        method: capabilityCase.method,
        params: withSession(substituteMarkers(capabilityCase.params, markers), capabilityCase.method),
      });
      let failure = evaluateCase(capabilityCase, response, markers);
      if (!failure && capabilityCase.followUp) {
        const followUp = capabilityCase.followUp;
        const followResponse = await transport.request({
          jsonrpc: '2.0',
          id: `${capabilityCase.id}-follow-up`,
          method: followUp.method,
          params: withSession(substituteMarkers(followUp.params, markers), followUp.method),
        });
        const followFailure = evaluateCase(followUp, followResponse, markers);
        if (followFailure) failure = `follow-up: ${followFailure}`;
      }
      if (failure) {
        result.status = 'failed';
        result.error = failure;
      }
      results.push(result);
      options.onCase?.(result);
    }
  }

  // Absence cases prove the other half of the contract: a parameter that needs an
  // unadvertised capability is refused with -32006, never silently ignored. They
  // run only for a read-write runtime of the declared profile; an advertised
  // capability, a read-only deployment (where verify itself is absent) and an
  // unknown profile all leave the case out of the report.
  if (options.capabilities) {
    for (const absenceCase of spec.absenceCases ?? []) {
      if (capabilityAdvertised(options.capabilities, absenceCase.absentCapability)) continue;
      if (capabilityAdvertised(options.capabilities, 'readOnly')) continue;
      if (
        absenceCase.profiles &&
        (!options.profile || !absenceCase.profiles.includes(options.profile as 'frontend' | 'backend'))
      ) {
        continue;
      }
      const result: CaseResult = { id: absenceCase.id, level: absenceCase.level, status: 'passed' };
      const response = await transport.request({
        jsonrpc: '2.0',
        id: absenceCase.id,
        method: absenceCase.method,
        params: withSession(substituteMarkers(absenceCase.params, markers), absenceCase.method),
      });
      const failure = evaluateCase(absenceCase, response, markers);
      if (failure) {
        result.status = 'failed';
        result.error = failure;
      }
      results.push(result);
      options.onCase?.(result);
    }
  }

  // Discovery cases (spec §9.2, revision v1.19) assert the workspace registry the
  // runtime wrote at boot. The artifact is a host file, so the certifier supplies
  // the workspace; without it (stdio sidecars, embedded runtimes) the family stays
  // out of the report instead of failing or passing vacuously.
  if (options.discovery) {
    const probe: DescriptorProbe = readDescriptorFile(options.discovery.workspace, options.discovery.home);
    for (const discoveryCase of spec.discoveryCases ?? []) {
      const profile = discoveryCase.profile ?? (options.profile as 'frontend' | 'backend' | undefined);
      if (!profile) continue;
      if (discoveryCase.profile && options.profile && discoveryCase.profile !== options.profile) continue;
      const result: CaseResult = { id: discoveryCase.id, level: discoveryCase.level, status: 'passed' };
      const failure = evaluateDescriptorCase(discoveryCase, probe, profile, options.discovery.baseUrl);
      if (failure) {
        result.status = 'failed';
        result.error = failure;
      }
      results.push(result);
      options.onCase?.(result);
    }
  }

  // Kill-during-write cases (spec §4.3, revision v1.40) are the one family the
  // certifier cannot reach through the transport: it launches the runtime, kills it
  // mid-write and reads the file back. Without a launch command the family stays out
  // of the report instead of passing vacuously.
  if (options.crash && (spec.crashCases ?? []).length > 0) {
    for (const crashCase of spec.crashCases ?? []) {
      const result: CaseResult = { id: crashCase.id, level: crashCase.level, status: 'passed' };
      const failure = await runCrashCase(crashCase, options.crash);
      if (failure) {
        result.status = 'failed';
        result.error = failure;
      }
      results.push(result);
      options.onCase?.(result);
    }
  }

  // Wire cases (spec §2.2, revision v1.19): malformed frames, batches,
  // notifications, Content-Type and the maxBodyBytes refusal. They run only on a
  // transport that carries raw frames, and only for the transports the case names.
  if (isRawTransport(transport)) {
    for (const wireCase of spec.wireCases ?? []) {
      if (!wireCase.transports.includes(transport.name as WireTransportName)) continue;
      const result: CaseResult = { id: wireCase.id, level: wireCase.level, status: 'passed' };
      const failure = await runWireCase(wireCase, transport, spec.protocolVersion);
      if (failure) {
        result.status = 'failed';
        result.error = failure;
      }
      results.push(result);
      options.onCase?.(result);
    }
  }

  if (options.production && spec.productionCases) {
    for (const result of await runProductionCases(transport, spec, options.production.lockedUrl)) {
      results.push(result);
      options.onCase?.(result);
    }
  }

  // Session cases prove the TTL the handshake advertises: a session issued with a
  // short lifetime must be dead after it, with the spec's -32011/session_expired.
  for (const sessionCase of spec.sessionCases ?? []) {
    if (!options.capabilities) continue;
    if (
      sessionCase.requiresCapability &&
      !capabilityAdvertised(options.capabilities, sessionCase.requiresCapability)
    ) {
      continue;
    }
    const result: CaseResult = { id: sessionCase.id, level: sessionCase.level, status: 'passed' };
    let failure = '';
    const handshakeParams: Record<string, unknown> = { protocolVersion: spec.protocolVersion };
    if (sessionCase.ttlSeconds) handshakeParams.sessionTtlSeconds = sessionCase.ttlSeconds;
    if (sessionCase.rateLimitRequests) handshakeParams.rateLimitRequests = sessionCase.rateLimitRequests;
    const handshake = await transport.request({
      jsonrpc: '2.0',
      id: `${sessionCase.id}-handshake`,
      method: 'oumv/handshake',
      params: handshakeParams,
    });
    const handshakeResult = handshake.result as Record<string, unknown> | undefined;
    const sessionId = handshakeResult?.sessionId;
    if (handshake.error) {
      failure = `handshake with session params failed: ${handshake.error.code} ${handshake.error.message}`;
    } else if (typeof sessionId !== 'string' || !sessionId) {
      failure = 'handshake returned no sessionId';
    } else if (sessionCase.disconnect) {
      const closed = await transport.request({
        jsonrpc: '2.0',
        id: `${sessionCase.id}-disconnect`,
        method: 'oumv/disconnect',
        params: { sessionId },
      });
      if (closed.error) {
        failure = `oumv/disconnect failed: ${closed.error.code} ${closed.error.message}`;
      } else {
        const response = await transport.request({
          jsonrpc: '2.0',
          id: sessionCase.id,
          method: sessionCase.method,
          params: { ...substituteMarkers(sessionCase.params, markers), sessionId },
        });
        failure = evaluateCase(sessionCase, response, markers);
      }
    } else if (sessionCase.rateLimitRequests) {
      // Wire 1.8.0: the granted limit may be stricter than requested, never looser.
      const grantedLimit = handshakeResult?.rateLimit as { requests?: unknown; windowSeconds?: unknown } | undefined;
      const grantedRequests = grantedLimit?.requests;
      if (typeof grantedRequests !== 'number' || grantedRequests > sessionCase.rateLimitRequests) {
        failure = `runtime granted rateLimit.requests=${String(grantedRequests)}, expected <= ${sessionCase.rateLimitRequests}`;
      } else if (typeof grantedLimit?.windowSeconds !== 'number') {
        failure = 'handshake rateLimit.windowSeconds is not a number';
      } else {
        // The budget under test is the one the runtime GRANTED: a stricter grant than
        // requested is legal, so the first refused call is `grantedRequests + 1`.
        const total = Math.max(sessionCase.requests ?? 0, grantedRequests + 1);
        for (let index = 0; index < total; index += 1) {
          const response = await transport.request({
            jsonrpc: '2.0',
            id: `${sessionCase.id}-${index + 1}`,
            method: sessionCase.method,
            params: sessionCase.omitSession
              ? substituteMarkers(sessionCase.params, markers)
              : { ...substituteMarkers(sessionCase.params, markers), sessionId },
          });
          if (index < grantedRequests) {
            const allowedFailure = evaluateCase({ ...sessionCase, expectError: undefined }, response, markers);
            if (allowedFailure) {
              failure = `request ${index + 1}/${total} within the granted limit failed: ${allowedFailure}`;
              break;
            }
          } else {
            failure = evaluateCase(sessionCase, response, markers);
            break;
          }
        }
      }
    } else {
      const granted = handshakeResult?.ttlSeconds;
      if (typeof granted !== 'number' || granted > sessionCase.ttlSeconds!) {
        failure = `runtime granted ttlSeconds=${String(granted)}, expected <= ${sessionCase.ttlSeconds}`;
      } else {
        await delay(sessionCase.ttlSeconds! * 1000 + 300);
        const base = substituteMarkers(sessionCase.params, markers);
        const response = await transport.request({
          jsonrpc: '2.0',
          id: sessionCase.id,
          method: sessionCase.method,
          params: sessionCase.omitSession ? base : { ...base, sessionId },
        });
        failure = evaluateCase(sessionCase, response, markers);
      }
    }
    if (failure) {
      result.status = 'failed';
      result.error = failure;
    }
    results.push(result);
    options.onCase?.(result);
  }

  // Auth cases (spec §12) are transport-level: an ordinary request carrying a
  // defective credential must be refused before dispatch. They run only when the
  // certifier states the target was started with auth enabled (`auth: true`) and
  // the transport can report a status; a stdio binding has no transport auth.
  if (options.auth && isStatusTransport(transport)) {
    for (const authCase of spec.authCases ?? []) {
      const result: CaseResult = { id: authCase.id, level: authCase.level, status: 'passed' };
      const request: JsonRpcRequest = {
        jsonrpc: '2.0',
        id: authCase.id,
        method: authCase.method,
        params: substituteMarkers(authCase.params, markers),
      };
      const headers: Record<string, string> =
        authCase.auth === 'invalid'
          ? { 'X-OUMV-Session-Token': 'oumv-conformance-invalid-token' }
          : authCase.auth === 'wrong-scheme'
            ? { Authorization: 'Basic b3Vtdi1ub3QtdGhlLXNjaGVtZQ==' }
            : {};
      const probe = await transport.requestWithStatus(request, {
        headers,
        omitAuth: authCase.auth === 'missing',
      });
      let failure =
        probe.status === authCase.expectHttpStatus
          ? ''
          : `expected HTTP ${authCase.expectHttpStatus} for auth=${authCase.auth}, got ${probe.status ?? 'no status'}`;
      if (!failure) failure = evaluateCase(authCase, probe.response, markers);
      if (failure) {
        result.status = 'failed';
        result.error = failure;
      }
      results.push(result);
      options.onCase?.(result);
    }
  }

  // Host/Origin guard cases (spec §2.2, revision v1.21): a foreign or opaque
  // Origin and a DNS-rebinding Host are refused before dispatch (403 + -32007
  // with data.reason), and the loopback control still succeeds. A Host probe is
  // skipped when the target runs with a token: the rule is void there by design.
  if (options.crossSite && isStatusTransport(transport)) {
    for (const crossCase of spec.crossSiteCases ?? []) {
      if (crossCase.requiresNoToken && options.auth) continue;
      if (crossCase.requiresToken && !options.auth) continue;
      const result: CaseResult = { id: crossCase.id, level: crossCase.level, status: 'passed' };
      const request: JsonRpcRequest = {
        jsonrpc: '2.0',
        id: crossCase.id,
        method: crossCase.method,
        params: withSession(substituteMarkers(crossCase.params, markers), crossCase.method),
      };
      const probe = await transport.requestWithStatus(request, {
        headers: { [crossCase.header]: crossCase.value },
      });
      let failure =
        probe.status === crossCase.expectHttpStatus
          ? ''
          : `expected HTTP ${crossCase.expectHttpStatus} for ${crossCase.header}: ${crossCase.value}, got ${probe.status ?? 'no status'}`;
      if (!failure) failure = evaluateCase(crossCase, probe.response, markers);
      if (failure) {
        result.status = 'failed';
        result.error = failure;
      }
      results.push(result);
      options.onCase?.(result);
    }
  }

  // Browser-attached cases (spec §10.2, revision v1.12) prove the one claim a
  // server runtime cannot make about itself: that a live page is attached and
  // answered through the browser bridge. Like auth cases, they are opt-in — a
  // certificate produced without a page must not carry a browser verdict.
  if (options.browser) {
    for (const browserCase of spec.browserCases ?? []) {
      if (
        browserCase.requiresCapability &&
        !capabilityAdvertised(options.capabilities, browserCase.requiresCapability)
      ) {
        continue;
      }
      const result: CaseResult = { id: browserCase.id, level: browserCase.level, status: 'passed' };
      await cleanupPaths(transport, browserCase.cleanup ?? [], markers, suiteSessionId);
      const response = await transport.request({
        jsonrpc: '2.0',
        id: browserCase.id,
        method: browserCase.method,
        params: withSession(substituteMarkers(browserCase.params, markers), browserCase.method),
      });
      let failure = evaluateCase(browserCase, response, markers);
      if (!failure && browserCase.followUp) {
        const followUp = browserCase.followUp;
        const followResponse = await transport.request({
          jsonrpc: '2.0',
          id: `${browserCase.id}-follow-up`,
          method: followUp.method,
          params: withSession(substituteMarkers(followUp.params, markers), followUp.method),
        });
        const followFailure = evaluateCase(followUp, followResponse, markers);
        if (followFailure) failure = `follow-up: ${followFailure}`;
      }
      if (failure) {
        result.status = 'failed';
        result.error = failure;
      }
      results.push(result);
      options.onCase?.(result);
    }
  }

  // Workspace-policy cases (spec §3.1 rule 5, §14.2, revision v1.13) run only
  // against a target started with the policy switched off. A policy refusal is a
  // `-32007` on a registered method — the opposite shape of a read-only runtime,
  // where the method is absent — so the certificate records which build it ran.
  if (options.policy) {
    for (const policyCase of spec.policyCases ?? []) {
      if (
        policyCase.requiresCapability &&
        !capabilityAdvertised(options.capabilities, policyCase.requiresCapability)
      ) {
        continue;
      }
      const result: CaseResult = { id: policyCase.id, level: policyCase.level, status: 'passed' };
      await cleanupPaths(transport, policyCase.cleanup ?? [], markers, suiteSessionId);
      const response = await transport.request({
        jsonrpc: '2.0',
        id: policyCase.id,
        method: policyCase.method,
        params: withSession(substituteMarkers(policyCase.params, markers), policyCase.method),
      });
      const failure = evaluateCase(policyCase, response, markers);
      if (failure) {
        result.status = 'failed';
        result.error = failure;
      }
      results.push(result);
      options.onCase?.(result);
    }
  }

  const passed = results.filter((r) => r.status === 'passed').length;
  const failed = results.length - passed;
  const skipped = results.filter((r) => r.status === 'skipped').length;
  const coverage = familyCoverageFor(spec, results, transport, options);
  return {
    adapterName: options.adapterName,
    ...(options.framework ? { framework: options.framework } : {}),
    // The wire version this run actually exercised: the runtime's negotiated answer,
    // not the fixture file's ceiling (a 1.6.0 runtime must not carry a 1.8.0 claim).
    specVersion: options.negotiatedVersion || spec.protocolVersion,
    fixtureVersion: spec.fixtureVersion,
    total: results.length,
    passed,
    failed,
    skipped,
    attainedLevel: determineConformanceLevel(results),
    levels: summarizeLevels(results) as unknown as Record<'1' | '2' | '3', LevelStatus>,
    familyCoverage: coverage.familyCoverage,
    notRun: coverage.notRun,
    cases: results,
    generatedAt: new Date().toISOString(),
    ...(options.environment ? { environment: options.environment } : {}),
  };
}
