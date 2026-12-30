import type { EvidenceProvenance, EvidenceConfidence } from './resources.js';
import type { OumvCommonParams } from './envelope.js';

export interface VerificationTimings {
  t_action_ms: number;
  t_schema_ms: number;
  t_propagation_ms: number;
  t_dom_ms: number;
  t_total_ms: number;
}

export interface SurfaceDiffItem {
  op: 'attr' | 'text' | 'visibility';
  target: string;
  attr?: string;
  before?: any;
  after?: any;
}

export interface StateDiff {
  [key: string]: {
    before: any;
    after: any;
  };
}

export type VerifyPredicateOp =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'type'
  | 'exists'
  | 'regex'
  | 'in';

export interface VerifyExpectPredicate {
  path: string;
  op: VerifyPredicateOp;
  value?: any;
}

export interface VerifySqlInvariant {
  sql: string;
  expectRowCount?: number;
  expectScalar?: any;
}

export interface VerifyExpect {
  statusCode?: number | number[];
  fields?: Record<string, any>;
  predicates?: VerifyExpectPredicate[];
  state?: Record<string, any>;
  sqlInvariants?: VerifySqlInvariant[];
}

export interface VerifyAssertionMismatch {
  path: string;
  op: string;
  expected?: any;
  received?: any;
  message: string;
}

export interface VerifyContractValidation {
  status: 'passed' | 'failed' | 'unavailable';
  schema?: string;
  errors?: string[];
}

export interface VerifyTableDiff {
  table: string;
  inserted?: number;
  updated?: number;
  deleted?: number;
  columns?: string[];
}

export interface VerifyConstraintViolation {
  kind: string;
  table?: string;
  column?: string;
  constraint?: string;
  sqlState?: string;
}

/** One step of an ordered multi-request scenario (wire 1.2.0, §4.5). */
export interface VerifyStep {
  target: string;
  action?: string;
  payload?: any;
  headers?: Record<string, string>;
  expect?: VerifyExpect;
}

/** §4.5 request: `target` or `steps` (at least one). */
export interface SideEffectPolicy {
  mode?: 'fail_closed' | 'record_stub' | 'allow';
  allowHosts?: string[];
}

export interface SideEffectRecord {
  kind: 'http' | 'broker' | 'email' | 'file' | 'external';
  target: string;
  method?: string;
  topic?: string;
  action: 'blocked' | 'stubbed' | 'allowed';
  summary?: string;
}

export interface DistributedChainStep {
  service: string;
  target: string;
  status: 'passed' | 'failed' | 'unsupported';
  statusCode?: number;
  faultOrigin?: 'application' | 'oumv_adapter' | 'sandbox' | 'unknown';
  dbDiff?: Record<string, any>;
  sideEffectsCaptured?: SideEffectRecord[];
}

export interface VerifyParams extends OumvCommonParams {
  target?: string;
  /** HTTP method override for a backend target. */
  method?: string;
  action?: string;
  payload?: any;
  headers?: Record<string, string>;
  /** Ordered multi-request scenario sharing state (wire 1.2.0). */
  steps?: VerifyStep[];
  /** Transactional rollback or ephemeral DB sandbox request (wire 1.4.0+). */
  sandbox?: { mode: 'rollback' | 'ephemeral' };
  /** Declarative assertions / invariants evaluated against response & state. */
  expect?: VerifyExpect;
  /** Opt-in bypass of sandbox for read-only A/B control checks. */
  bypassSandbox?: boolean;
  /** Explicit JSON Schema / OpenAPI response schema for contract validation. */
  contractSchema?: Record<string, any>;
  /** Outbound HTTP/broker side-effect policy during sandboxed verify. */
  sideEffects?: SideEffectPolicy;
  /** Distributed sandbox session id propagated via X-OUMV-Sandbox-Session. */
  sandboxSession?: string;
  /** W3C traceparent for cross-service verify correlation. */
  traceparent?: string;
}

/** The verdict of one scenario step. */
export interface VerifyStepResult {
  target: string;
  statusCode: number;
  status: 'passed' | 'failed';
  responseBody?: any;
  transportStatus?: 'passed' | 'failed';
  assertionStatus?: 'passed' | 'failed' | 'not_checked';
  assertionMismatches?: VerifyAssertionMismatch[];
}

/** Honest verification scope (§4.5): where it ran and what it covered. */
export interface VerifyScope {
  /** Wire 1.10.0: the execution surface, as an enum instead of a free-text label. */
  dispatch: 'in-process' | 'http-loopback' | 'browser';
  checked: string[];
  notExecuted: string[];
  notSupported: string[];
}

/** Sandbox evidence: the rollback flag and the statement count (never SQL text). */
export interface VerifyDbDiff {
  rollback: boolean;
  queries?: number;
  driver?: string;
  tableDiffs?: VerifyTableDiff[];
  constraintViolation?: VerifyConstraintViolation;
  deferredChecked?: boolean;
  foreignKeysEnabled?: boolean;
  savepointUsed?: boolean;
}

/** The evidence block a verify result carries (§6, no extension fields). */
export interface VerifyEvidence {
  provenance: EvidenceProvenance;
  sourceAdapter: string;
  confidence: EvidenceConfidence;
}

/** Optional browser-side telemetry observed during a live verify. */
export interface BrowserTelemetry {
  errors?: Array<{ message?: string; timestamp?: number }>;
  networkErrors?: Array<{ url?: string; method?: string; status?: number }>;
  layoutShift?: { count?: number; totalValue?: number; maxValue?: number };
  aria?: { landmarks?: number; liveRegions?: number; invalidFields?: number; unlabeledInteractive?: number };
}

/** §4.5 result; mirrors `schemas/oumv-verify.json#/$defs/Response`. */
export interface VerifyResult {
  status: 'passed' | 'failed';
  transportStatus?: 'passed' | 'failed';
  assertionStatus?: 'passed' | 'failed' | 'not_checked';
  assertionMismatches?: VerifyAssertionMismatch[];
  contractValidation?: VerifyContractValidation;
  faultOrigin?: 'application' | 'oumv_adapter' | 'sandbox';
  adapterWarnings?: string[];
  target?: string;
  statusCode?: number;
  diff: StateDiff;
  surfaceDiff?: SurfaceDiffItem[];
  browserTelemetry?: BrowserTelemetry;
  timings: VerificationTimings;
  durationMs: number;
  scope: VerifyScope;
  /** Evidence-gated DB sandbox result (wire 1.4.0). */
  rolledBack?: boolean;
  rollbackStatus?: 'verified' | 'unverified' | 'not_applicable';
  dbDiff?: VerifyDbDiff;
  evidence?: VerifyEvidence;
  error?: string;
  /** Per-step verdicts of a `steps` scenario. */
  steps?: VerifyStepResult[];
  /** Captured outbound side effects intercepted during sandboxed verify. */
  sideEffectsCaptured?: SideEffectRecord[];
  /** Echoed distributed sandbox session id. */
  sandboxSession?: string;
  /** Aggregated cross-service distributed verify chain. */
  distributedChain?: DistributedChainStep[];
}
