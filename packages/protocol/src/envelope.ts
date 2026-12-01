import { OumvErrorCode } from './errors.js';

/** A JSON-RPC id: a string, a number, or null (revision v1.20, §2.2). */
export type OumvId = string | number | null;

/**
 * Fields every OUMV request may carry (§2.1, §3); mirrors
 * `schemas/oumv-envelope.json#/$defs/CommonParams`.
 */
export interface OumvCommonParams {
  /** §3: the sessionId issued by `oumv/handshake`. */
  sessionId?: string;
  /** §2.1: opaque correlation id, echoed as the response's top-level `requestId`. */
  requestId?: string;
  /** §3: per-request budget in ms; exceeding it answers -32008 `reason="timeout"`. */
  timeoutMs?: number;
  /** §3: per-session replay key, honoured by applyEdit/previewEdit, ignored elsewhere. */
  idempotencyKey?: string;
}

export interface OumvRequest<TMethod extends string = string, TParams = any> {
  jsonrpc: '2.0';
  id: OumvId;
  method: TMethod;
  params: TParams;
}

export interface OumvResponse<TResult = any> {
  jsonrpc: '2.0';
  id: OumvId;
  /** Echo of `params.requestId` (§2.1) for request correlation (wire 1.6.0). */
  requestId?: string;
  result: TResult;
}

export interface OumvErrorResponse {
  jsonrpc: '2.0';
  id: OumvId;
  /** Echo of `params.requestId` (§2.1) for request correlation (wire 1.6.0). */
  requestId?: string;
  error: {
    code: OumvErrorCode | number;
    message: string;
    data?: any;
  };
}

/** A request without an id (§2.2): the receiver MUST NOT answer it. */
export interface OumvNotification<TMethod extends string = string, TParams = any> {
  jsonrpc: '2.0';
  method: TMethod;
  params?: TParams;
}

export type OumvMessage = OumvRequest | OumvNotification | OumvResponse | OumvErrorResponse;
