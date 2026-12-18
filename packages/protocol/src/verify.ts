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

/** One step of an ordered multi-request scenario (wire 1.2.0, §4.5). */
export interface VerifyStep {
  target: string;
  action?: string;
  payload?: any;
  headers?: Record<string, string>;
}

/** §4.5 request: `target` or `steps` (at least one). */
export interface VerifyParams extends OumvCommonParams {
  target?: string;
  /** HTTP method override for a backend target. */
  method?: string;
  action?: string;
  payload?: any;
  headers?: Record<string, string>;
  /** Ordered multi-request scenario sharing state (wire 1.2.0). */
  steps?: VerifyStep[];
  /** Transactional rollback request (wire 1.4.0). */
  sandbox?: { mode: 'rollback' };
}

/** The verdict of one scenario step. */
export interface VerifyStepResult {
  target: string;
  statusCode: number;
  status: 'passed' | 'failed';
  responseBody?: any;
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
}

/** The evidence block a verify result carries (§6, no extension fields). */
export interface VerifyEvidence {
  provenance: EvidenceProvenance;
  sourceAdapter: string;
  confidence: EvidenceConfidence;
}

/** Optional browser-side telemetry observed during a live verify. */
export interface BrowserTelemetry {
  errors?: Array<{ message: string; timestamp?: number }>;
  networkErrors?: Array<{ url: string; method?: string; status?: number }>;
  layoutShift?: { count?: number; totalValue?: number; maxValue?: number };
  aria?: { landmarks?: number; liveRegions?: number; invalidFields?: number; unlabeledInteractive?: number };
}

/** §4.5 result; mirrors `schemas/oumv-verify.json#/$defs/Response`. */
export interface VerifyResult {
  status: 'passed' | 'failed';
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
}
