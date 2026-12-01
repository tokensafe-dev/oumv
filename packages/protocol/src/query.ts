/** §14.2 — runtime-enforced read-only data access (optional extension, capability `observeQuery.readOnly`). */

import type { OumvCommonParams } from './envelope.js';

export interface QueryParams extends OumvCommonParams {
  sql: string;
  params?: unknown[];
  limit?: number;
}

export interface QueryResult {
  columns: string[];
  /** Rows capped by `limit`; values JSON-native (null/number/string/boolean). */
  rows: unknown[][];
  rowCount: number;
  truncated: boolean;
}
