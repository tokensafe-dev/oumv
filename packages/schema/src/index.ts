import { z } from 'zod';
import type {
  OumvCommonParams,
  OumvHandshakeParams,
  OumvHandshakeResult,
  ObserveParams,
  ObserveResult,
  UnderstandParams,
  ImpactResult,
  CausalityResult,
  UnderstandResult,
  GetSourceParams,
  GetSourceResult,
  ApplyEditParams,
  ApplyEditResult,
  ApplyEditBatchParams,
  ApplyEditBatchResult,
  VerifyParams,
  VerifyResult,
  PreviewEditParams,
  PreviewEditResult,
  IndexParams,
  IndexResult,
  QueryParams,
  QueryResult,
  BuildParams,
  BuildResult,
  CancelParams,
  CancelResult,
  DiagnosticEvent,
  EvidenceMetadata,
} from '@oumv/protocol';

/**
 * Every schema below is typed against its `@oumv/protocol` contract twice:
 * `satisfies z.ZodType<T>` (what Zod produces fits the type) and an `Exact`
 * assertion at the bottom of this file (the type has no field Zod drops). A field
 * added to one side and not the other is therefore a `tsc` error, not drift.
 */

const SHA256 = /^sha256:[a-f0-9]{64}$/;
const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

// §2.1/§3: fields every request may carry (schemas/oumv-envelope.json#/$defs/CommonParams).
const CommonParamsShape = {
  sessionId: z.string().optional(),
  requestId: z.string().optional(),
  timeoutMs: z.number().int().positive().optional(),
  idempotencyKey: z.string().optional(),
};
export const CommonParamsSchema = z.object(CommonParamsShape) satisfies z.ZodType<OumvCommonParams>;

// Handshake Schemas
export const OumvHandshakeParamsSchema = z.object({
  ...CommonParamsShape,
  // Required: a handshake without it is -32602 (§5.2).
  protocolVersion: z.string().regex(SEMVER),
  minVersion: z.string().regex(SEMVER).optional(),
  clientInfo: z
    .object({
      name: z.string(),
      version: z.string(),
    })
    .optional(),
  supportedTransports: z.array(z.enum(['http', 'sse', 'ws', 'stdio', 'memory'])).optional(),
  requestedCapabilities: z.record(z.string(), z.unknown()).optional(),
  // Wire 1.5.0: the client may ask for a shorter lifetime; runtimes clamp to 1..86400.
  sessionTtlSeconds: z.number().int().min(1).max(86400).optional(),
  // Wire 1.8.0: a stricter per-session request budget; runtimes clamp to 1..10000.
  rateLimitRequests: z.number().int().min(1).max(10000).optional(),
}) satisfies z.ZodType<OumvHandshakeParams>;

// §3.1/§8.5: every pillar is optional — a read-only runtime advertises
// `readOnly: true` and omits mutate/verify; an absent key is unsupported.
export const OumvCapabilitiesSchema = z.object({
  readOnly: z.boolean().optional(),
  observe: z
    .object({
      levels: z.array(z.enum(['L0', 'L1', 'L2', 'L3', 'L4'])),
      formats: z.array(z.enum(['json', 'yaml'])),
    })
    .optional(),
  understand: z
    .object({
      causality: z.boolean().optional(),
      signalsGraph: z.boolean().optional(),
      impactAnalysis: z.boolean().optional(),
      typeGraph: z.boolean().optional(),
    })
    .optional(),
  mutate: z
    .object({
      occ: z.boolean().optional(),
      syntaxGuard: z.boolean().optional(),
      ephemeralDispatch: z.boolean().optional(),
      multiFile: z.boolean().optional(),
      preview: z.boolean().optional(),
      // Wire 1.7.0: single-edit applyEdit accepts an inline `verify` probe.
      inlineVerify: z.boolean().optional(),
    })
    .optional(),
  verify: z
    .object({
      multiMetric: z.boolean().optional(),
      surfaceDiff: z.boolean().optional(),
      sandboxRollback: z.boolean().optional(),
      sandboxEphemeral: z.boolean().optional(),
      assertions: z.boolean().optional(),
      contractValidation: z.boolean().optional(),
      faultAttribution: z.boolean().optional(),
      build: z.boolean().optional(),
    })
    .optional(),
  sessions: z
    .object({
      ttlSeconds: z.boolean().optional(),
      cancel: z.boolean().optional(),
      idempotency: z.boolean().optional(),
      rateLimit: z.boolean().optional(),
    })
    .optional(),
  index: z.object({ symbols: z.boolean().optional() }).optional(),
  observeQuery: z.object({ readOnly: z.boolean().optional() }).optional(),
  events: z.object({ diagnostic: z.boolean().optional() }).optional(),
  transports: z.array(z.enum(['http', 'sse', 'ws', 'stdio', 'memory', 'batch'])).optional(),
});

export const OumvHandshakeResultSchema = z.object({
  protocolVersion: z.string().regex(SEMVER),
  negotiatedVersion: z.string().regex(SEMVER).optional(),
  // §3.1 rule 2.
  profile: z.enum(['frontend', 'backend']),
  sessionId: z.string().min(1),
  ttlSeconds: z.number().int().min(1).max(86400).optional(),
  // Wire 1.8.0: the granted budget; absent when the runtime enforces no limit.
  rateLimit: z
    .object({
      requests: z.number().int().min(1),
      windowSeconds: z.number().int().min(1),
    })
    .optional(),
  runtimeInfo: z.object({
    name: z.string(),
    version: z.string(),
    framework: z.string().optional(),
    // §3 (wire 1.10.0): absolute realpath of the served workspace.
    workspaceRoot: z.string().min(1),
    workspaceId: z.string().optional(),
  }),
  capabilities: OumvCapabilitiesSchema,
}) satisfies z.ZodType<OumvHandshakeResult>;

// Observe Schemas
export const ObserveParamsSchema = z.object({
  ...CommonParamsShape,
  level: z.enum(['L0', 'L1', 'L2', 'L3', 'L4']),
  // §4.1: json is the default.
  format: z.enum(['json', 'yaml']).default('json'),
  target: z.string().optional(),
  componentId: z.string().optional(),
  // L1/L4 pagination.
  limit: z.number().int().min(1).optional(),
  cursor: z.string().optional(),
  // §8 freshness handshake (wire 1.6.0).
  ifVersion: z.string().regex(SHA256).optional(),
}) satisfies z.ZodType<ObserveParams>;

/**
 * Canonical observe result (spec §4.1): the envelope is `{level, format, data}`;
 * profile-specific fields belong inside `data`; `payload` is the optional YAML
 * rendering of the same information.
 */
// Evidence metadata is referenced by every result schema below.
export const EvidenceMetadataSchema = z.object({
  provenance: z.enum(['static', 'runtime', 'contract', 'inferred', 'external']),
  sourceAdapter: z.string(),
  confidence: z.enum(['confirmed', 'probable', 'unknown']),
  observedAt: z.number().optional(),
  filePath: z.string().optional(),
  lineRange: z.tuple([z.number(), z.number()]).optional(),
  details: z.record(z.string(), z.any()).optional(),
}) satisfies z.ZodType<EvidenceMetadata>;

export const ObserveResultSchema = z
  .object({
    level: z.enum(['L0', 'L1', 'L2', 'L3', 'L4']),
    format: z.enum(['json', 'yaml']),
    // Absent on the short ifVersion-match answer (`unchanged: true`).
    data: z.any().optional(),
    payload: z.string().optional(),
    tokenEstimate: z.number().optional(),
    timestamp: z.number().optional(),
    limit: z.number().optional(),
    cursor: z.string().optional(),
    hasMore: z.boolean().optional(),
    nextCursor: z.string().optional(),
    workspaceVersion: z.string().regex(SHA256).optional(),
    unchanged: z.boolean().optional(),
    evidence: EvidenceMetadataSchema.passthrough().optional(),
  })
  .passthrough() satisfies z.ZodType<ObserveResult>;

// Understand Schemas
export const UnderstandParamsSchema = z.object({
  ...CommonParamsShape,
  // `flow` is the TokenSafe static-flow extension; §4.2 defines the other five.
  query: z.enum(['impact', 'dependencies', 'causality', 'why_state', 'signals', 'flow']),
  target: z.string().optional(),
  // §8 freshness handshake (wire 1.6.0), mirroring observe.
  ifVersion: z.string().regex(SHA256).optional(),
}) satisfies z.ZodType<UnderstandParams>;

/** §4.2 impact payload (schemas/oumv-understand.json#/$defs/Impact). */
export const ImpactResultSchema = z
  .object({
    target: z.string(),
    affectedSymbols: z.array(z.string()).optional(),
    breakingRisk: z.enum(['LOW', 'MEDIUM', 'HIGH', 'UNKNOWN', 'low', 'medium', 'high', 'unknown']).optional(),
    summary: z.string().optional(),
    observed: z.boolean().optional(),
    evidence: EvidenceMetadataSchema.passthrough().optional(),
  })
  .passthrough() satisfies z.ZodType<ImpactResult>;

/** §4.2 causality payload (schemas/oumv-understand.json#/$defs/Causality). */
export const CausalityResultSchema = z
  .object({
    target: z.string(),
    observed: z.boolean(),
    traceCount: z.number().optional(),
    traceChain: z.array(z.string()).optional(),
    statusCode: z.number().optional(),
    latencyMs: z.number().optional(),
    rootCause: z.string().optional(),
    note: z.string().optional(),
    evidence: EvidenceMetadataSchema.passthrough().optional(),
  })
  .passthrough() satisfies z.ZodType<CausalityResult>;

/**
 * §4.2 understand result envelope (schemas/oumv-understand.json#/$defs/Response):
 * `impact`/`causality` appear per query; the short ifVersion-match answer carries
 * only `query`, `unchanged` and `workspaceVersion`.
 */
export const UnderstandResultSchema = z
  .object({
    query: z.enum(['impact', 'dependencies', 'causality', 'why_state', 'signals', 'flow']),
    target: z.string().optional(),
    impact: ImpactResultSchema.optional(),
    causality: CausalityResultSchema.optional(),
    workspaceVersion: z.string().regex(SHA256).optional(),
    unchanged: z.boolean().optional(),
  })
  .passthrough() satisfies z.ZodType<UnderstandResult>;

// Evidence & Resource Schemas

export const ResourceReferenceSchema = z.object({
  id: z.string(),
  type: z.enum([
    'frontend.component',
    'frontend.route',
    'frontend.action',
    'frontend.state',
    'frontend.effect',
    'backend.service',
    'backend.endpoint',
    'backend.handler',
    'backend.middleware',
    'backend.dto',
    'backend.model',
    'backend.operation',
    'project.dependency',
    'project.module',
    'project.contract',
  ]),
  name: z.string(),
  parentRef: z.string().optional(),
  sourceLocation: z
    .object({
      filePath: z.string(),
      lineStart: z.number().optional(),
      lineEnd: z.number().optional(),
    })
    .optional(),
  versionToken: z.string().optional(),
  evidence: EvidenceMetadataSchema,
  availableOperations: z.array(z.string()),
  schemaRef: z.string().optional(),
});

// Verify Schemas
// Wire 1.7.0: declared before the mutate schemas because a single-edit applyEdit
// reuses the same request object as its optional `verify` field.
const VerifyExpectPredicateSchema = z.object({
  path: z.string(),
  op: z.enum(['eq', 'neq', 'contains', 'gt', 'gte', 'lt', 'lte', 'type', 'exists', 'regex', 'in']),
  value: z.any().optional(),
});

const VerifySqlInvariantSchema = z.object({
  sql: z.string(),
  expectRowCount: z.number().int().nonnegative().optional(),
  expectScalar: z.any().optional(),
});

const VerifyExpectSchema = z.object({
  statusCode: z.union([z.number().int(), z.array(z.number().int())]).optional(),
  fields: z.record(z.string(), z.any()).optional(),
  predicates: z.array(VerifyExpectPredicateSchema).optional(),
  state: z.record(z.string(), z.any()).optional(),
  sqlInvariants: z.array(VerifySqlInvariantSchema).optional(),
});

const VerifyAssertionMismatchSchema = z.object({
  path: z.string(),
  op: z.string(),
  expected: z.any().optional(),
  received: z.any().optional(),
  message: z.string(),
});

export const SideEffectPolicySchema = z.object({
  mode: z.enum(['fail_closed', 'record_stub', 'allow']).optional(),
  allowHosts: z.array(z.string()).optional(),
});

export const SideEffectRecordSchema = z.object({
  kind: z.enum(['http', 'broker', 'email', 'file', 'external']),
  target: z.string(),
  method: z.string().optional(),
  topic: z.string().optional(),
  action: z.enum(['blocked', 'stubbed', 'allowed']),
  summary: z.string().optional(),
});

export const DistributedChainStepSchema = z.object({
  service: z.string(),
  target: z.string(),
  status: z.enum(['passed', 'failed', 'unsupported']),
  statusCode: z.number().int().optional(),
  faultOrigin: z.enum(['application', 'oumv_adapter', 'sandbox', 'unknown']).optional(),
  dbDiff: z.record(z.string(), z.any()).optional(),
  sideEffectsCaptured: z.array(SideEffectRecordSchema).optional(),
});

export const VerifyParamsSchema = z
  .object({
    ...CommonParamsShape,
    target: z.string().optional(),
    action: z.string().optional(),
    payload: z.any().optional(),
    method: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    steps: z
      .array(
        z.object({
          target: z.string(),
          action: z.string().optional(),
          payload: z.any().optional(),
          headers: z.record(z.string(), z.string()).optional(),
          expect: VerifyExpectSchema.optional(),
        })
      )
      .optional(),
    sandbox: z
      .object({
        mode: z.enum(['rollback', 'ephemeral']),
      })
      .optional(),
    expect: VerifyExpectSchema.optional(),
    bypassSandbox: z.boolean().optional(),
    contractSchema: z.record(z.string(), z.any()).optional(),
    sideEffects: SideEffectPolicySchema.optional(),
    sandboxSession: z.string().optional(),
    traceparent: z.string().optional(),
  })
  .refine((v) => v.target !== undefined || v.steps !== undefined, {
    message: 'verify takes a target or steps (§4.5)',
  }) satisfies z.ZodType<VerifyParams>;

export const VerifyResultSchema = z
  .object({
  status: z.enum(['passed', 'failed']),
  transportStatus: z.enum(['passed', 'failed']).optional(),
  assertionStatus: z.enum(['passed', 'failed', 'not_checked']).optional(),
  assertionMismatches: z.array(VerifyAssertionMismatchSchema).optional(),
  contractValidation: z
    .object({
      status: z.enum(['passed', 'failed', 'unavailable']),
      schema: z.string().optional(),
      errors: z.array(z.string()).optional(),
    })
    .optional(),
  faultOrigin: z.enum(['application', 'oumv_adapter', 'sandbox']).optional(),
  adapterWarnings: z.array(z.string()).optional(),
  target: z.string().optional(),
  statusCode: z.number().int().optional(),
  diff: z.record(z.string(), z.any()),
  surfaceDiff: z
    .array(
      z.object({
        op: z.enum(['attr', 'text', 'visibility']),
        target: z.string(),
        attr: z.string().optional(),
        before: z.any().optional(),
        after: z.any().optional(),
      })
    )
    .optional(),
  // Optional browser-side telemetry collected during a live verify.
  browserTelemetry: z
    .object({
      errors: z.array(z.object({ message: z.string().optional(), timestamp: z.number().optional() })).max(10).optional(),
      networkErrors: z.array(z.object({ url: z.string().optional(), method: z.string().optional(), status: z.number().optional() })).max(20).optional(),
      layoutShift: z
        .object({
          count: z.number().int().nonnegative().optional(),
          totalValue: z.number().nonnegative().optional(),
          maxValue: z.number().nonnegative().optional(),
        })
        .optional(),
      aria: z
        .object({
          landmarks: z.number().int().nonnegative().optional(),
          liveRegions: z.number().int().nonnegative().optional(),
          invalidFields: z.number().int().nonnegative().optional(),
          unlabeledInteractive: z.number().int().nonnegative().optional(),
        })
        .optional(),
    })
    .optional(),
  // §4.5: timings and scope are mandatory — an honest verdict says what ran.
  timings: z.object({
    t_action_ms: z.number().nonnegative(),
    t_schema_ms: z.number().nonnegative(),
    t_propagation_ms: z.number().nonnegative(),
    t_dom_ms: z.number().nonnegative(),
    t_total_ms: z.number().nonnegative(),
  }),
  durationMs: z.number().nonnegative(),
  scope: z.object({
    // §4.5 (wire 1.10.0): where the verification actually ran.
    dispatch: z.enum(['in-process', 'http-loopback', 'browser']),
    checked: z.array(z.string()),
    notExecuted: z.array(z.string()),
    notSupported: z.array(z.string()),
  }),
  evidence: z
    .object({
      provenance: z.enum(['static', 'runtime', 'contract', 'inferred', 'external']),
      sourceAdapter: z.string(),
      confidence: z.enum(['confirmed', 'probable', 'unknown']),
    })
    .optional(),
  rolledBack: z.boolean().optional(),
  rollbackStatus: z.enum(['verified', 'unverified', 'not_applicable']).optional(),
  // Sandbox evidence: the statement count and redacted table diffs, never SQL values.
  dbDiff: z
    .object({
      rollback: z.boolean(),
      queries: z.number().int().nonnegative().optional(),
      driver: z.string().optional(),
      tableDiffs: z
        .array(
          z.object({
            table: z.string(),
            inserted: z.number().int().nonnegative().optional(),
            updated: z.number().int().nonnegative().optional(),
            deleted: z.number().int().nonnegative().optional(),
            columns: z.array(z.string()).optional(),
          })
        )
        .optional(),
      constraintViolation: z
        .object({
          kind: z.string(),
          table: z.string().optional(),
          column: z.string().optional(),
          constraint: z.string().optional(),
          sqlState: z.string().optional(),
        })
        .optional(),
      deferredChecked: z.boolean().optional(),
      foreignKeysEnabled: z.boolean().optional(),
      savepointUsed: z.boolean().optional(),
    })
    .optional(),
  sideEffectsCaptured: z.array(SideEffectRecordSchema).optional(),
  sandboxSession: z.string().optional(),
  distributedChain: z.array(DistributedChainStepSchema).optional(),
  error: z.string().optional(),
  steps: z
    .array(
      z.object({
        target: z.string(),
        statusCode: z.number().int(),
        status: z.enum(['passed', 'failed']),
        responseBody: z.any().optional(),
        transportStatus: z.enum(['passed', 'failed']).optional(),
        assertionStatus: z.enum(['passed', 'failed', 'not_checked']).optional(),
        assertionMismatches: z.array(VerifyAssertionMismatchSchema).optional(),
      })
    )
    .optional(),
  })
  .passthrough() satisfies z.ZodType<VerifyResult>;

// Mutate Schemas
// §4.3: `path` is canonical; the v1.0 `filePath` is a deprecated input alias (§4.7).
export const GetSourceParamsSchema = z.object({
  ...CommonParamsShape,
  path: z.string(),
  symbol: z.string().optional(),
  // v1.2 (wire 1.3.0): windowed reads and the dedup pointer. `version` stays the
  // sha256 of the whole file, so OCC never depends on the window.
  startLine: z.number().int().min(1).optional(),
  endLine: z.number().int().min(1).optional(),
  ifVersion: z.string().regex(SHA256).optional(),
}) satisfies z.ZodType<GetSourceParams>;

export const GetSourceResultSchema = z
  .object({
    path: z.string(),
    symbol: z.string().optional(),
    version: z.string().regex(SHA256),
    source: z.string().optional(),
    unchanged: z.boolean().optional(),
    startLine: z.number().int().min(1).optional(),
    endLine: z.number().int().min(1).optional(),
  })
  .passthrough()
  .refine((v) => (v.unchanged === true) === (v.source === undefined), {
    message: 'source is present exactly when unchanged is not true (§4.3)',
  }) satisfies z.ZodType<GetSourceResult>;

export const ApplyEditHunkSchema = z.object({
  target: z.string().min(1),
  replacement: z.string(),
  startLine: z.number().int().min(1).optional(),
  endLine: z.number().int().min(1).optional(),
  replaceAll: z.boolean().optional(),
});

export const ApplyEditParamsSchema = z.object({
  // Wire 1.6.0 correlation/idempotency fields (§2.1/§3) accepted on every method.
  ...CommonParamsShape,
  path: z.string(),
  symbol: z.string().optional(),
  // `replacement`/`expectedVersion` are conditional on the mode (create forbids the
  // version; delete/rename forbid the replacement), so the schema cannot require both.
  replacement: z.string().optional(),
  expectedVersion: z.string().regex(SHA256).optional(),
  mode: z.enum(['replace', 'create', 'symbol', 'delete', 'rename', 'patch']).optional(),
  renameTo: z.string().optional(),
  hunks: z.array(ApplyEditHunkSchema).optional(),
  // Wire 1.7.0: single-edit inline verify; the same object as oumv/verify params.
  // Not accepted in the batch `edits` envelope.
  verify: VerifyParamsSchema.optional(),
}) satisfies z.ZodType<ApplyEditParams>;

export const ApplyEditResultSchema = z
  .object({
    status: z.enum(['APPLIED', 'CURRENT']),
    path: z.string(),
    symbol: z.string().optional(),
    // Absent when the file no longer exists (mode=delete).
    newVersion: z.string().regex(SHA256).optional(),
    created: z.boolean().optional(),
    newPath: z.string().optional(),
    deleted: z.boolean().optional(),
    hunksApplied: z.number().int().min(1).optional(),
    syntaxCheck: z
      .object({
        status: z.enum(['passed', 'skipped', 'failed']),
        tool: z.string().optional(),
        error: z.string().optional(),
      })
      .optional(),
    backupPath: z.string().optional(),
    rollbackHint: z.string().optional(),
    // Wire 1.7.0: exactly one of verify / verifyError when the request carried `verify`.
    verify: VerifyResultSchema.optional(),
    verifyError: z
      .object({
        code: z.number().int(),
        message: z.string(),
        data: z.record(z.string(), z.unknown()).optional(),
      })
      .optional(),
  })
  .passthrough() satisfies z.ZodType<ApplyEditResult>;

// Wire 1.5.0: multi-file atomic mutation. Every item is validated and
// syntax-checked before the first byte is written, so a failure leaves no bytes.
export const ApplyEditBatchItemSchema = z.object({
  path: z.string(),
  mode: z.enum(['replace', 'create', 'patch']).optional(),
  expectedVersion: z.string().regex(SHA256).optional(),
  replacement: z.string().optional(),
  hunks: z.array(ApplyEditHunkSchema).min(1).max(32).optional(),
});

// The batch envelope carries no inline `verify` (§3.1 rule 6): it is `.strict()`,
// so a `verify` field is rejected rather than silently stripped.
export const ApplyEditBatchParamsSchema = z
  .object({
    ...CommonParamsShape,
    edits: z.array(ApplyEditBatchItemSchema).min(1).max(16),
  })
  .strict() satisfies z.ZodType<ApplyEditBatchParams>;

export const ApplyEditBatchResultSchema = z
  .object({
    status: z.literal('APPLIED'),
    edits: z
      .array(
        z.object({
          path: z.string(),
          newVersion: z.string().regex(SHA256),
          created: z.boolean().optional(),
          hunksApplied: z.number().int().min(1).optional(),
        })
      )
      .min(1),
  })
  .passthrough() satisfies z.ZodType<ApplyEditBatchResult>;

// Wire 1.6.0 method schemas (spec §2.1/§3/§4.4/§14)
export const PreviewEditParamsSchema = z
  .object({
    ...CommonParamsShape,
    path: z.string().optional(),
    mode: z.enum(['replace', 'create', 'patch', 'symbol', 'delete', 'rename']).optional(),
    symbol: z.string().optional(),
    renameTo: z.string().optional(),
    replacement: z.string().optional(),
    hunks: z.array(ApplyEditHunkSchema).optional(),
    expectedVersion: z.string().regex(SHA256).optional(),
    edits: z.array(ApplyEditBatchItemSchema).min(1).max(16).optional(),
  })
  .refine(
    (v) =>
      !(
        v.edits &&
        (v.path !== undefined ||
          v.hunks !== undefined ||
          v.symbol !== undefined ||
          v.replacement !== undefined ||
          v.expectedVersion !== undefined ||
          v.renameTo !== undefined)
      ),
    {
      message: 'batch edits and single-edit fields are mutually exclusive (§4.4)',
    }
  ) satisfies z.ZodType<PreviewEditParams>;

export const PreviewItemSchema = z
  .object({
    path: z.string(),
    mode: z.enum(['replace', 'create', 'patch', 'symbol', 'delete', 'rename']),
    unchanged: z.boolean().optional(),
    currentVersion: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional(),
    newVersion: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional(),
    diff: z.string().optional(),
    syntaxCheck: z
      .object({
        status: z.enum(['passed', 'failed', 'skipped']),
        tool: z.string().optional(),
        error: z.string().optional(),
      })
      .optional(),
    wouldApply: z.boolean(),
  })
  .passthrough();

export const PreviewEditResultSchema = z
  .object({
    status: z.literal('PREVIEW'),
    applied: z.literal(false),
    previews: z.array(PreviewItemSchema).min(1),
  })
  .passthrough() satisfies z.ZodType<PreviewEditResult>;

export const IndexParamsSchema = z.object({
  ...CommonParamsShape,
  query: z.string().min(1),
  kinds: z.array(z.string()).optional(),
  scope: z.string().optional(),
  limit: z.number().int().min(1).max(200).optional(),
}) satisfies z.ZodType<IndexParams>;

export const IndexMatchSchema = z.object({
  resourceId: z.string(),
  name: z.string(),
  kind: z.string(),
  file: z.string(),
  lines: z.tuple([z.number(), z.number()]),
  signature: z.string().optional(),
  refs: z.number().int().min(0).optional(),
  match: z.enum(['exact', 'prefix', 'qualified-suffix', 'substring']),
  evidence: z.record(z.string(), z.any()).optional(),
});

export const IndexResultSchema = z
  .object({
    matches: z.array(IndexMatchSchema),
    truncated: z.boolean(),
    totalMatches: z.number().int().min(0).optional(),
  })
  .passthrough() satisfies z.ZodType<IndexResult>;

export const QueryParamsSchema = z.object({
  ...CommonParamsShape,
  sql: z.string().min(1),
  params: z.array(z.unknown()).optional(),
  limit: z.number().int().min(1).max(1000).optional(),
}) satisfies z.ZodType<QueryParams>;

export const QueryResultSchema = z
  .object({
    columns: z.array(z.string()),
    rows: z.array(z.array(z.unknown())),
    rowCount: z.number().int().min(0),
    truncated: z.boolean(),
  })
  .passthrough() satisfies z.ZodType<QueryResult>;

export const BuildParamsSchema = z.object({
  ...CommonParamsShape,
  command: z.string().optional(),
  target: z.string().optional(),
}) satisfies z.ZodType<BuildParams>;

export const DiagnosticEventSchema = z.object({
  severity: z.enum(['error', 'warning', 'info']),
  source: z.enum(['build', 'test', 'hmr', 'tool']),
  message: z.string(),
  file: z.string().optional(),
  line: z.number().int().min(1).optional(),
  tool: z.string().optional(),
  reason: z.string().optional(),
  ts: z.number().optional(),
}) satisfies z.ZodType<DiagnosticEvent>;

export const BuildResultSchema = z
  .object({
    status: z.enum(['passed', 'failed', 'skipped']),
    command: z.string(),
    // §14.3 revision v1.39: whose command ran; `none` on a skip for an undeclared one.
    commandSource: z
      .enum(['client', 'option', 'policy', 'project', 'fallback', 'none'])
      .optional(),
    diagnostics: z.array(DiagnosticEventSchema),
    durationMs: z.number().optional(),
    truncated: z.boolean().optional(),
    skipReason: z.string().optional(),
  })
  .passthrough() satisfies z.ZodType<BuildResult>;

export const CancelParamsSchema = z
  .object({
    ...CommonParamsShape,
    target: z.enum(['last']).optional(),
  })
  .refine((v) => Boolean(v.requestId) !== Boolean(v.target), {
    message: 'cancel takes exactly one of requestId / target:"last"',
  }) satisfies z.ZodType<CancelParams>;

export const CancelResultSchema = z
  .object({
    cancelled: z.boolean(),
    requestId: z.string().optional(),
    finished: z.boolean().optional(),
  })
  .passthrough() satisfies z.ZodType<CancelResult>;

// ---------------------------------------------------------------------------
// Reverse drift check. `satisfies` proves Zod's output fits the contract; the
// assertions below prove the converse — a field the TS contract declares and the
// Zod schema forgets (or types differently) fails `tsc`. Params are compared on
// the input side (defaults make fields optional there), results on the output.

/** Drops index signatures (from `.passthrough()`) at every depth. */
type Known<T> = T extends (...args: any[]) => any
  ? T
  : T extends readonly (infer U)[]
    ? Known<U>[]
    : T extends object
      ? { [K in keyof T as string extends K ? never : number extends K ? never : K]: Known<T[K]> }
      : T;
type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type AllTrue<T> = false extends T[keyof T] ? false : true;
/**
 * Same key set at every depth. Mutual assignability alone misses an optional
 * field present on one side only, so the keys are compared explicitly.
 */
type SameKeys<A, B> = [A] extends [readonly (infer X)[]]
  ? [B] extends [readonly (infer Y)[]]
    ? SameKeys<NonNullable<X>, NonNullable<Y>>
    : false
  : [A] extends [object]
    ? [B] extends [object]
      ? Mutual<keyof A, keyof B> extends true
        ? AllTrue<{ [K in keyof A & keyof B]-?: SameKeys<NonNullable<A[K]>, NonNullable<B[K]>> }>
        : false
      : false
    : true;
type Exact<A, B> = Mutual<A, B> extends true ? SameKeys<A, B> : false;
type ExactInput<S extends z.ZodTypeAny, T> = Exact<Known<z.input<S>>, Known<T>>;
type ExactOutput<S extends z.ZodTypeAny, T> = Exact<Known<z.output<S>>, Known<T>>;
type Assert<T extends true> = T;

/** Compile-time only: each entry is `true` or `tsc` fails. Exported so it is never "unused". */
export type ContractParity = [
  Assert<ExactInput<typeof CommonParamsSchema, OumvCommonParams>>,
  Assert<ExactInput<typeof OumvHandshakeParamsSchema, OumvHandshakeParams>>,
  Assert<ExactOutput<typeof OumvHandshakeResultSchema, OumvHandshakeResult>>,
  Assert<ExactInput<typeof ObserveParamsSchema, ObserveParams>>,
  Assert<ExactOutput<typeof ObserveResultSchema, ObserveResult>>,
  Assert<ExactInput<typeof UnderstandParamsSchema, UnderstandParams>>,
  Assert<ExactOutput<typeof ImpactResultSchema, ImpactResult>>,
  Assert<ExactOutput<typeof CausalityResultSchema, CausalityResult>>,
  Assert<ExactOutput<typeof UnderstandResultSchema, UnderstandResult>>,
  Assert<ExactInput<typeof VerifyParamsSchema, VerifyParams>>,
  Assert<ExactOutput<typeof VerifyResultSchema, VerifyResult>>,
  Assert<ExactInput<typeof GetSourceParamsSchema, GetSourceParams>>,
  Assert<ExactOutput<typeof GetSourceResultSchema, GetSourceResult>>,
  Assert<ExactInput<typeof ApplyEditParamsSchema, ApplyEditParams>>,
  Assert<ExactOutput<typeof ApplyEditResultSchema, ApplyEditResult>>,
  Assert<ExactInput<typeof ApplyEditBatchParamsSchema, ApplyEditBatchParams>>,
  Assert<ExactOutput<typeof ApplyEditBatchResultSchema, ApplyEditBatchResult>>,
  Assert<ExactInput<typeof PreviewEditParamsSchema, PreviewEditParams>>,
  Assert<ExactOutput<typeof PreviewEditResultSchema, PreviewEditResult>>,
  Assert<ExactInput<typeof IndexParamsSchema, IndexParams>>,
  Assert<ExactOutput<typeof IndexResultSchema, IndexResult>>,
  Assert<ExactInput<typeof QueryParamsSchema, QueryParams>>,
  Assert<ExactOutput<typeof QueryResultSchema, QueryResult>>,
  Assert<ExactInput<typeof BuildParamsSchema, BuildParams>>,
  Assert<ExactOutput<typeof BuildResultSchema, BuildResult>>,
  Assert<ExactInput<typeof CancelParamsSchema, CancelParams>>,
  Assert<ExactOutput<typeof CancelResultSchema, CancelResult>>,
  Assert<ExactOutput<typeof DiagnosticEventSchema, DiagnosticEvent>>,
  Assert<ExactOutput<typeof EvidenceMetadataSchema, EvidenceMetadata>>,
];
