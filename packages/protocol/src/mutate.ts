import type { VerifyParams, VerifyResult } from './verify.js';
import type { OumvCommonParams } from './envelope.js';

/**
 * §4.3 `oumv/getSource` request. `path` is the canonical spelling; the v1.0
 * `filePath` is a deprecated alias (§4.7) accepted on input and not modelled here.
 */
export interface GetSourceParams extends OumvCommonParams {
  path: string;
  symbol?: string;
  /** 1-based first line of the returned window (wire 1.3.0); OCC still covers the whole file. */
  startLine?: number;
  /** 1-based last line of the returned window, clamped to the file length. */
  endLine?: number;
  /** Answer `unchanged: true` without bytes when the file still has this version. */
  ifVersion?: string;
}

/** §4.3 result; `source` is present exactly when `unchanged` is not true. */
export interface GetSourceResult {
  path: string;
  symbol?: string;
  /** sha256 of the whole file's raw bytes. */
  version: string;
  source?: string;
  unchanged?: boolean;
  startLine?: number;
  endLine?: number;
}

export interface ApplyEditHunk {
  target: string;
  replacement: string;
  startLine?: number;
  endLine?: number;
  replaceAll?: boolean;
}

/**
 * `applyEdit` params in the wire 1.5.0 shape (§4.3). The v1.0
 * `filePath`/`source` spellings are deprecated aliases (§4.7) accepted on
 * input, never emitted, and are not modelled here.
 */
export interface ApplyEditParams extends OumvCommonParams {
  path: string;
  mode?: 'replace' | 'create' | 'patch' | 'symbol' | 'delete' | 'rename';
  symbol?: string;
  renameTo?: string;
  replacement?: string;
  hunks?: ApplyEditHunk[];
  expectedVersion?: string;
  /**
   * Wire 1.7.0: inline verify (§4.3). The same object as the `oumv/verify`
   * request params, dispatched after the write and syntax pre-flight. The edit
   * is never rolled back when verify fails or errors. Not accepted in the batch
   * `edits` envelope.
   */
  verify?: VerifyParams;
}

/** The JSON-RPC error object carried by `ApplyEditResult.verifyError` (wire 1.7.0). */
export interface InlineVerifyError {
  code: number;
  message: string;
  data?: Record<string, unknown>;
}

/** `applyEdit` result (§4.3); mirrors `schemas/oumv-mutate.json#/$defs/ApplyEditResponse`. */
export interface ApplyEditResult {
  status: 'CURRENT' | 'APPLIED';
  path: string;
  symbol?: string;
  /** sha256 of the bytes now on disk; absent when the file no longer exists (mode=delete). */
  newVersion?: string;
  /** True when mode=create created the file. */
  created?: boolean;
  /** The destination of mode=rename. */
  newPath?: string;
  /** True when mode=delete removed the file. */
  deleted?: boolean;
  /** Number of hunks applied by mode=patch. */
  hunksApplied?: number;
  syntaxCheck?: { status: 'passed' | 'failed' | 'skipped'; tool?: string; error?: string };
  backupPath?: string;
  rollbackHint?: string;
  /**
   * Wire 1.7.0: the successful inline `oumv/verify` response when the request
   * carried `verify`. Mutually exclusive with `verifyError`.
   */
  verify?: VerifyResult;
  /** Wire 1.7.0: the inline verify dispatch error; the edit itself still applied. */
  verifyError?: InlineVerifyError;
}

/** One item of a multi-file atomic mutation (wire 1.5.0). */
export interface ApplyEditBatchItem {
  path: string;
  /** Defaults to `replace`; `symbol`/`delete`/`rename` answer -32006 inside a batch. */
  mode?: 'replace' | 'create' | 'patch';
  expectedVersion?: string;
  replacement?: string;
  hunks?: ApplyEditHunk[];
}

/**
 * Batch envelope (wire 1.5.0). It carries no inline `verify`: that field exists
 * only on the six single-edit variants (§3.1 rule 6, §4.3).
 */
export interface ApplyEditBatchParams extends OumvCommonParams {
  edits: ApplyEditBatchItem[];
}

export interface ApplyEditBatchResult {
  status: 'APPLIED';
  edits: Array<{
    path: string;
    newVersion: string;
    created?: boolean;
    hunksApplied?: number;
  }>;
}
