import type { OumvCommonParams } from './envelope.js';

export interface OumvObserveCapabilities {
  levels: ('L0' | 'L1' | 'L2' | 'L3' | 'L4')[];
  formats: ('json' | 'yaml')[];
}

/** An absent flag is unsupported (§3.1 rule 4). */
export interface OumvUnderstandCapabilities {
  causality?: boolean;
  signalsGraph?: boolean;
  impactAnalysis?: boolean;
  typeGraph?: boolean;
}

/** An absent flag is unsupported (§3.1 rule 4). */
export interface OumvMutateCapabilities {
  occ?: boolean;
  syntaxGuard?: boolean;
  ephemeralDispatch?: boolean;
  /** Atomic multi-file `applyEdit` (`edits: [...]`, wire 1.5.0). */
  multiFile?: boolean;
  /** `oumv/previewEdit` with the full §4.4 guard order (wire 1.6.0). */
  preview?: boolean;
  /**
   * Single-edit `applyEdit` accepts the optional `verify` object and answers
   * `result.verify` or `result.verifyError` (wire 1.7.0). Advertised only when
   * `applyEdit` is registered.
   */
  inlineVerify?: boolean;
}

/** §3 session negotiation (wire 1.5.0). */
export interface OumvSessionCapabilities {
  /** Honours a client-requested handshake `sessionTtlSeconds`. */
  ttlSeconds?: boolean;
  /** Accepts `oumv/cancel` for in-flight requests (wire 1.6.0). */
  cancel?: boolean;
  /** applyEdit/previewEdit honour `idempotencyKey` with first-result-wins replay (§3). */
  idempotency?: boolean;
  /** Enforces a per-session request budget and answers -32012 once it is spent (§3, wire 1.8.0). */
  rateLimit?: boolean;
}

/** An absent flag is unsupported (§3.1 rule 4). */
export interface OumvVerifyCapabilities {
  multiMetric?: boolean;
  surfaceDiff?: boolean;
  /** Transactional rollback with observed evidence (spec §4.5 verify `sandbox`). */
  sandboxRollback?: boolean;
  /** Ephemeral DB/schema sandbox supporting real commits (spec §4.5). */
  sandboxEphemeral?: boolean;
  /** Declarative `expect` assertions evaluated on verify responses/state. */
  assertions?: boolean;
  /** Response validation against OpenAPI/JSON Schema/DTO contracts. */
  contractValidation?: boolean;
  /** Structured `faultOrigin` attribution & fail-open `adapterWarnings[]`. */
  faultAttribution?: boolean;
  /** `oumv/build` — structured build/test diagnostics (§14.3, wire 1.6.0). */
  build?: boolean;
}

/** §14.1 optional extension (wire 1.6.0). */
export interface OumvIndexCapabilities {
  symbols?: boolean;
}

/** §14.2 optional extension (wire 1.6.0). */
export interface OumvObserveQueryCapabilities {
  readOnly?: boolean;
}

/** §2.6 push diagnostics (wire 1.6.0). */
export interface OumvEventsCapabilities {
  diagnostic?: boolean;
}

/**
 * The advertised capability set (§3.1). Every pillar is optional: a read-only
 * deployment (§8.5) advertises `readOnly: true` and omits `mutate` and `verify`,
 * and an absent key means the methods it covers are not registered (rule 5).
 */
export interface OumvCapabilities {
  /** Read-only deployment: the mutating methods are not registered (§8.5). */
  readOnly?: boolean;
  observe?: OumvObserveCapabilities;
  understand?: OumvUnderstandCapabilities;
  mutate?: OumvMutateCapabilities;
  verify?: OumvVerifyCapabilities;
  /** §3 session lifecycle negotiation. */
  sessions?: OumvSessionCapabilities;
  /** Bindings this runtime actually mounted (spec §2.3/§2.4). */
  transports?: ('http' | 'sse' | 'ws' | 'stdio' | 'memory' | 'batch')[];
  /** §14 optional extensions + push diagnostics (wire 1.6.0). */
  index?: OumvIndexCapabilities;
  observeQuery?: OumvObserveQueryCapabilities;
  events?: OumvEventsCapabilities;
}

export interface OumvClientInfo {
  name: string;
  version: string;
}

export interface OumvRuntimeInfo {
  name: string;
  version: string;
  framework?: string;
  /** §3 (wire 1.10.0): absolute realpath of the served workspace. */
  workspaceRoot: string;
  /** §3: optional stable workspace identifier. */
  workspaceId?: string;
}

export type OumvTransportName = 'http' | 'sse' | 'ws' | 'stdio' | 'memory';

export interface OumvHandshakeParams extends OumvCommonParams {
  /** Required: a handshake without it is -32602 (§5.2). */
  protocolVersion: string;
  /** §11: minimum wire version accepted by the client. */
  minVersion?: string;
  clientInfo?: OumvClientInfo;
  supportedTransports?: OumvTransportName[];
  requestedCapabilities?: Record<string, unknown>;
  /** Requested session lifetime in seconds (1..86400, clamped by the runtime). */
  sessionTtlSeconds?: number;
  /** Requested per-session request budget (1..10000, wire 1.8.0); tighter, never looser. */
  rateLimitRequests?: number;
}

/** Granted per-session request budget (§3, wire 1.8.0). */
export interface OumvRateLimit {
  requests: number;
  windowSeconds: number;
}

export interface OumvHandshakeResult {
  protocolVersion: string;
  /** §11: negotiated protocol version when runtime supports client's MINOR. */
  negotiatedVersion?: string;
  /** The profile of the attached surface (§3.1 rule 2). */
  profile: 'frontend' | 'backend';
  sessionId: string;
  /** Granted session lifetime: the clamped request, or the runtime default. */
  ttlSeconds?: number;
  /** Absent when the runtime enforces no limit. */
  rateLimit?: OumvRateLimit;
  runtimeInfo: OumvRuntimeInfo;
  capabilities: OumvCapabilities;
}
