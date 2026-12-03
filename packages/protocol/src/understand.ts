import type { OumvCommonParams } from './envelope.js';
import type { EvidenceMetadata } from './resources.js';

export type UnderstandQuery =
  | 'impact'
  | 'dependencies'
  | 'causality'
  | 'why_state'
  | 'signals'
  /** Static L2 flow (§4.2): handler → callees → literal client routes. */
  | 'flow';

export interface UnderstandParams extends OumvCommonParams {
  /** §4.1 freshness handshake (wire 1.6.0), mirroring observe. */
  ifVersion?: string;
  query: UnderstandQuery;
  target?: string;
}

/**
 * §4.2 impact payload (schemas/oumv-understand.json#/$defs/Impact): the `impact`
 * object of an understand result, not the response envelope.
 */
export interface ImpactResult {
  target: string;
  affectedSymbols?: string[];
  breakingRisk?: 'LOW' | 'MEDIUM' | 'HIGH' | 'UNKNOWN' | 'low' | 'medium' | 'high' | 'unknown';
  summary?: string;
  observed?: boolean;
  evidence?: EvidenceMetadata;
}

/**
 * §4.2 causality payload (schemas/oumv-understand.json#/$defs/Causality): the
 * `causality` object of an understand result, not the response envelope.
 */
export interface CausalityResult {
  target: string;
  observed: boolean;
  traceCount?: number;
  traceChain?: string[];
  statusCode?: number;
  latencyMs?: number;
  rootCause?: string;
  note?: string;
  evidence?: EvidenceMetadata;
}

/**
 * The understand response envelope: the query payload plus the §4.1 freshness
 * token (wire 1.6.0) observe carries — `understand` honours the same handshake.
 */
export interface UnderstandResult {
  query: UnderstandQuery;
  target?: string;
  impact?: ImpactResult;
  causality?: CausalityResult;
  /** §4.1 (wire 1.6.0): the freshness token over the workspace inventory. */
  workspaceVersion?: string;
  /** True only for the short ifVersion-match answer. */
  unchanged?: boolean;
}
