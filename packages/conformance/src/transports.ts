/**
 * Transports for the conformance runner and the `oumv-certify` CLI.
 *
 * Implemented without runtime dependencies so the CLI runs from a bare Node
 * install: HTTP via fetch, stdio via child_process NDJSON (spec §2.5), and a
 * minimal RFC 6455 client (spec §2.4) over `node:net`.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { connect as netConnect, isIP, type Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import { createHash, randomBytes } from 'node:crypto';
import { URL } from 'node:url';
import type {
  JsonRpcRequest,
  JsonRpcResponse,
  PushEvent,
  PushEventSource,
  RawRequestOptions,
  RawTransport,
  RpcRequestOptions,
  RpcTransport,
  StatusTransport,
} from './fixtures.js';

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label}: timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * fetch + body read under ONE deadline that aborts the request: a server that
 * sends headers and then stalls the body must not hang the certifier, and a timed
 * out request must not keep its socket open behind the runner's back.
 */
async function fetchText(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  label: string
): Promise<{ status: number; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    return { status: response.status, text };
  } catch (err: any) {
    if (controller.signal.aborted) throw new Error(`${label}: timed out after ${timeoutMs}ms`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function authHeaders(token?: string): Record<string, string> {
  return token ? { 'X-OUMV-Auth-Token': token } : {};
}

/**
 * A POST through node:http instead of fetch. The WHATWG fetch implementation
 * silently drops a `Host` header (it is a forbidden request header), so a
 * DNS-rebinding probe could not reach the guard at all; node:http sends it.
 */
const MAX_HTTP_BODY_BYTES = 64 * 1024 * 1024;

function stripIpv6Brackets(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, '');
}

async function rawHttpPost(
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
  label: string
): Promise<{ status: number; text: string }> {
  const target = new URL(url);
  const mod: any =
    target.protocol === 'https:' ? await import('node:https') : await import('node:http');
  return await new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const req = mod.request(
      {
        hostname: stripIpv6Brackets(target.hostname),
        port: target.port || (target.protocol === 'https:' ? 443 : 80),
        path: `${target.pathname}${target.search}`,
        method: 'POST',
        headers,
      },
      (res: any) => {
        const chunks: Buffer[] = [];
        let bytes = 0;
        res.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          bytes += buf.length;
          if (bytes > MAX_HTTP_BODY_BYTES) {
            const err = new Error(`${label}: response body exceeded ${MAX_HTTP_BODY_BYTES} bytes`);
            req.destroy(err);
            res.destroy?.(err);
            done(() => reject(err));
            return;
          }
          chunks.push(buf);
        });
        res.on('end', () => {
          done(() => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks, bytes).toString('utf8') }));
        });
        res.on('error', (err: Error) => done(() => reject(err)));
      }
    );
    const timer = setTimeout(() => {
      const err = new Error(`${label}: timed out after ${timeoutMs}ms`);
      req.destroy(err);
      done(() => reject(err));
    }, timeoutMs);
    req.setTimeout(timeoutMs, () => {
      const err = new Error(`${label}: timed out after ${timeoutMs}ms`);
      req.destroy(err);
      done(() => reject(err));
    });
    req.on('error', (err: Error) => done(() => reject(err)));
    req.write(body);
    req.end();
  });
}

function transportError(message: string, code = -32008): JsonRpcResponse {
  return { jsonrpc: '2.0', id: null, error: { code, message } };
}

/** In-process transport: the runtime is a function (tests, embedded runtimes). */
export function memoryTransport(handler: (request: JsonRpcRequest) => JsonRpcResponse | Promise<JsonRpcResponse>): RpcTransport {
  const inFlight = new Set<string | number | null>();
  return {
    name: 'memory',
    request: async (request) => {
      inFlight.add(request.id);
      try {
        return await handler(request);
      } finally {
        inFlight.delete(request.id);
      }
    },
    pending: (id) => inFlight.has(id),
  };
}

export interface HttpTransportOptions {
  url: string;
  token?: string;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

const AUTH_HEADER = /^(authorization|x-oumv-auth-token|x-oumv-session-token)$/i;

/**
 * HTTP binding (spec §2.2): one JSON-RPC object per POST, 200 even for RPC errors.
 * Also implements `requestWithStatus`, because the only way to prove an auth
 * refusal (spec §12) is to observe the 401/403 the binding answers before dispatch.
 */
export function httpTransport(options: HttpTransportOptions): StatusTransport & RawTransport {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const inFlight = new Set<string | number | null>();

  const send = async (
    request: JsonRpcRequest,
    requestOptions: RpcRequestOptions = {}
  ): Promise<{ status?: number; response: JsonRpcResponse }> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(options.headers ?? {}) };
    // A probe must replace the credential it is testing, not stack on top of the
    // transport's valid one: an auth case that still carries the configured token
    // would be dispatched and prove nothing.
    const overrides = requestOptions.headers ?? {};
    const replacesCredential = Object.keys(overrides).some((key) => AUTH_HEADER.test(key));
    if (replacesCredential) {
      for (const existing of Object.keys(headers)) if (AUTH_HEADER.test(existing)) delete headers[existing];
    } else if (!requestOptions.omitAuth) {
      Object.assign(headers, authHeaders(options.token));
    }
    for (const [key, value] of Object.entries(overrides)) headers[key] = value;
    if (requestOptions.omitAuth) {
      for (const existing of Object.keys(headers)) if (AUTH_HEADER.test(existing)) delete headers[existing];
    }
    try {
      // fetch drops `Host`; a rebinding probe must send it, so branch to node:http.
      const controlsHost = Object.keys(headers).some((key) => key.toLowerCase() === 'host');
      const response = controlsHost
        ? await rawHttpPost(options.url, headers, JSON.stringify(request), timeoutMs, 'http')
        : await fetchText(
            options.url,
            { method: 'POST', headers, body: JSON.stringify(request) },
            timeoutMs,
            'http'
          );
      const text = response.text;
      let payload: any = undefined;
      try {
        payload = text ? JSON.parse(text) : undefined;
      } catch {
        return {
          status: response.status,
          response: transportError(`HTTP ${response.status} returned non-JSON body: ${text.slice(0, 200)}`),
        };
      }
      if (!payload || typeof payload !== 'object') {
        return {
          status: response.status,
          response: transportError(`HTTP ${response.status} returned no JSON-RPC response`),
        };
      }
      if (payload.jsonrpc === undefined && payload.error === undefined) {
        payload = { jsonrpc: '2.0', id: request.id, ...payload };
      }
      return { status: response.status, response: payload as JsonRpcResponse };
    } catch (err: any) {
      return { response: transportError(err.message) };
    }
  };

  /** Sends an unparsed body (spec §2.2 wire cases). */
  const sendRaw = async (
    payload: string,
    requestOptions: RawRequestOptions = {}
  ): Promise<{ status?: number; response?: JsonRpcResponse | JsonRpcResponse[] }> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(options.headers ?? {}) };
    if (options.token) Object.assign(headers, authHeaders(options.token));
    for (const [key, value] of Object.entries(requestOptions.headers ?? {})) {
      for (const existing of Object.keys(headers)) if (existing.toLowerCase() === key.toLowerCase()) delete headers[existing];
      headers[key] = value;
    }
    try {
      const response = await fetchText(options.url, { method: 'POST', headers, body: payload }, timeoutMs, 'http-raw');
      const text = response.text;
      let parsed: unknown;
      try {
        parsed = text ? JSON.parse(text) : undefined;
      } catch {
        parsed = undefined;
      }
      return {
        status: response.status,
        response: parsed as JsonRpcResponse | JsonRpcResponse[] | undefined,
      };
    } catch (err: any) {
      return { response: transportError(err.message) };
    }
  };

  return {
    name: 'http',
    supportsHeaders: true,
    request: async (request, requestOptions) => {
      inFlight.add(request.id);
      try {
        return (await send(request, requestOptions)).response;
      } finally {
        inFlight.delete(request.id);
      }
    },
    pending: (id) => inFlight.has(id),
    requestWithStatus: send,
    requestRaw: sendRaw,
  };
}

export interface StdioTransportOptions {
  command: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
}

/**
 * stdio binding (spec §2.5): newline-delimited JSON-RPC on stdin/stdout, one
 * object per line, diagnostics on stderr.
 */
export function stdioTransport(options: StdioTransportOptions): RpcTransport & RawTransport {
  const timeoutMs = options.timeoutMs ?? 30_000;
  let child: ChildProcessWithoutNullStreams | null = null;
  let buffer = '';
  const pending = new Map<string | number, (response: JsonRpcResponse) => void>();
  const stderr: string[] = [];
  /** One raw probe at a time: fixture execution is sequential. */
  let rawWaiter: ((message: unknown) => void) | null = null;

  const failAll = (message: string, spawned?: ChildProcessWithoutNullStreams) => {
    for (const [id, resolve] of pending) {
      pending.delete(id);
      resolve(transportError(message, -32603));
    }
    if (rawWaiter) {
      const resolveRaw = rawWaiter;
      rawWaiter = null;
      resolveRaw(transportError(message, -32603));
    }
    if (!spawned || child === spawned) child = null;
  };

  const ensureChild = (): ChildProcessWithoutNullStreams => {
    if (child) return child;
    child = spawn(options.command, options.args ?? [], {
      cwd: options.cwd,
      env: { ...process.env, ...(options.env ?? {}) },
      stdio: ['pipe', 'pipe', 'pipe'],
    }) as ChildProcessWithoutNullStreams;

    child.stdout.setEncoding('utf-8');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      let index = buffer.indexOf('\n');
      while (index >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        index = buffer.indexOf('\n');
        if (!line) continue;
        let message: any;
        try {
          message = JSON.parse(line);
        } catch {
          continue; // diagnostics must go to stderr; ignore stray stdout noise
        }
        if (rawWaiter) {
          // A server-initiated notification (spec §2.4) is not the probe answer.
          if (message && typeof message === 'object' && !Array.isArray(message) && typeof message.method === 'string') {
            continue;
          }
          const resolveRaw = rawWaiter;
          rawWaiter = null;
          resolveRaw(message);
          continue;
        }
        if (message && message.id !== undefined && message.id !== null) {
          const resolve = pending.get(message.id);
          if (resolve) {
            pending.delete(message.id);
            resolve(message as JsonRpcResponse);
          }
        }
      }
    });
    child.stderr.setEncoding('utf-8');
    child.stderr.on('data', (chunk: string) => {
      stderr.push(chunk);
      if (stderr.length > 50) stderr.shift();
    });
    const spawned = child;
    child.on('exit', (code) => {
      failAll(`stdio process exited (code ${code}): ${stderr.join('').slice(-500)}`, spawned);
    });
    // A command that cannot be spawned (ENOENT, EACCES) emits 'error', not 'exit';
    // unhandled, it would crash the certifier instead of failing the case.
    child.on('error', (err) => failAll(`stdio process error: ${err.message}`, spawned));
    // A child that died before reading its stdin must not raise EPIPE at us.
    child.stdin.on('error', () => {});
    return child;
  };

  return {
    name: 'stdio',
    request: async (request) => {
      const proc = ensureChild();
      return withTimeout(
        new Promise<JsonRpcResponse>((resolve) => {
          pending.set(request.id, resolve);
          proc.stdin.write(JSON.stringify(request) + '\n');
        }),
        timeoutMs,
        'stdio'
      ).catch((err: Error) => {
        // A timed-out entry must not linger: a late answer would otherwise resolve
        // nothing, and a later request reusing the id would get the stale reply.
        pending.delete(request.id);
        return transportError(err.message, -32603);
      });
    },
    pending: (id) => id !== null && pending.has(id),
    requestRaw: (payload: string, requestOptions: RawRequestOptions = {}) => {
      if (rawWaiter) {
        return Promise.resolve({ response: transportError('concurrent requestRaw is not supported', -32603) });
      }
      const proc = ensureChild();
      return new Promise<{ response?: JsonRpcResponse | JsonRpcResponse[] }>((resolve) => {
        let timer: ReturnType<typeof setTimeout>;
        const finish = (value: { response?: JsonRpcResponse | JsonRpcResponse[] }) => {
          clearTimeout(timer);
          if (rawWaiter === waiter) rawWaiter = null;
          resolve(value);
        };
        const waiter = (message: unknown) => finish({ response: message as JsonRpcResponse });
        rawWaiter = waiter;
        timer = setTimeout(() => finish({}), requestOptions.waitMs ?? timeoutMs);
        proc.stdin.write(payload + '\n');
      });
    },
    close: () => {
      const current = child;
      failAll('stdio transport closed', current ?? undefined);
      if (current) {
        current.stdin.end();
        current.kill();
      }
    },
  };
}

export interface WsTransportOptions {
  url: string;
  token?: string;
  timeoutMs?: number;
}

/** WS transport plus the server-push surface (spec §2.4 notifications). */
export type WsTransport = RpcTransport & PushEventSource & RawTransport;

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function xorMask(payload: Buffer, mask: Buffer): Buffer {
  const out = Buffer.allocUnsafe(payload.length);
  for (let i = 0; i < payload.length; i += 1) {
    out[i] = payload[i] ^ mask[i & 3];
  }
  return out;
}

function maskFrame(payload: Buffer, opcode = 0x1): Buffer {
  const mask = randomBytes(4);
  const masked = xorMask(payload, mask);
  let header: Buffer;
  if (payload.length < 126) {
    header = Buffer.from([0x80 | opcode, 0x80 | payload.length]);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  return Buffer.concat([header, mask, masked]);
}

interface DecodedFrame {
  fin: boolean;
  opcode: number;
  payload: Buffer;
  size: number;
}

/** RFC 6455 §4.2.2: the Sec-WebSocket-Accept a server must answer for `key`. */
export function websocketAccept(key: string): string {
  return createHash('sha1').update(key + WS_GUID).digest('base64');
}

const HEADER_END = Buffer.from('\r\n\r\n');
const MAX_WS_HANDSHAKE_BYTES = 64 * 1024;
const MAX_WS_FRAME_BYTES = 64 * 1024 * 1024;

function peekHeader(chunks: Buffer[], bufferedBytes: number, needed: number): Buffer | null {
  if (bufferedBytes < needed || chunks.length === 0) return null;
  if (chunks[0].length >= needed) return chunks[0].subarray(0, needed);
  const out = Buffer.allocUnsafe(needed);
  let pos = 0;
  for (let i = 0; i < chunks.length && pos < needed; i += 1) {
    const take = Math.min(chunks[i].length, needed - pos);
    chunks[i].copy(out, pos, 0, take);
    pos += take;
  }
  return out;
}

function consumeBytes(chunks: Buffer[], count: number): Buffer {
  if (count === 0) return Buffer.alloc(0);
  if (chunks[0].length >= count) {
    const out = chunks[0].subarray(0, count);
    if (chunks[0].length === count) chunks.shift();
    else chunks[0] = chunks[0].subarray(count);
    return out;
  }
  const out = Buffer.allocUnsafe(count);
  let pos = 0;
  while (pos < count && chunks.length > 0) {
    const head = chunks[0];
    const take = Math.min(head.length, count - pos);
    head.copy(out, pos, 0, take);
    pos += take;
    if (take === head.length) chunks.shift();
    else chunks[0] = head.subarray(take);
  }
  return out;
}

function parseServerFrameHeader(
  chunks: Buffer[],
  bufferedBytes: number,
  fragmentBytes: number,
  hasFragments: boolean
): { fin: boolean; opcode: number; masked: boolean; length: number; offset: number; maskOffset: number } | null {
  const first2 = peekHeader(chunks, bufferedBytes, 2);
  if (!first2) return null;
  const fin = (first2[0] & 0x80) !== 0;
  const opcode = first2[0] & 0x0f;
  const masked = (first2[1] & 0x80) !== 0;
  let length = first2[1] & 0x7f;
  let offset = 2;
  if (length === 126) {
    const hdr = peekHeader(chunks, bufferedBytes, 4);
    if (!hdr) return null;
    length = hdr.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    const hdr = peekHeader(chunks, bufferedBytes, 10);
    if (!hdr) return null;
    const bigLen = hdr.readBigUInt64BE(2);
    if (bigLen > BigInt(MAX_WS_FRAME_BYTES)) {
      throw new Error(`WebSocket frame exceeds maximum allowed size (${MAX_WS_FRAME_BYTES} bytes)`);
    }
    length = Number(bigLen);
    offset = 10;
  }
  if (length > MAX_WS_FRAME_BYTES || (opcode === 0x0 && hasFragments && fragmentBytes + length > MAX_WS_FRAME_BYTES)) {
    throw new Error(`WebSocket frame exceeds maximum allowed size (${MAX_WS_FRAME_BYTES} bytes)`);
  }
  const maskOffset = offset;
  if (masked) offset += 4;
  return { fin, opcode, masked, length, offset, maskOffset };
}

function decodeServerFrameFromChunks(
  chunks: Buffer[],
  bufferedBytes: number,
  fragmentBytes: number,
  hasFragments: boolean
): DecodedFrame | null {
  const header = parseServerFrameHeader(chunks, bufferedBytes, fragmentBytes, hasFragments);
  if (!header) return null;
  const totalSize = header.offset + header.length;
  if (bufferedBytes < totalSize) return null;
  const raw = consumeBytes(chunks, totalSize);
  let payload = raw.subarray(header.offset, totalSize);
  if (header.masked) {
    const mask = raw.subarray(header.maskOffset, header.maskOffset + 4);
    payload = xorMask(payload, mask);
  }
  return { fin: header.fin, opcode: header.opcode, payload, size: totalSize };
}

/** WebSocket binding (spec §2.4): JSON-RPC text frames plus server notifications. */
export function wsTransport(options: WsTransportOptions): WsTransport {
  const timeoutMs = options.timeoutMs ?? 10_000;
  let socket: Socket | null = null;
  let connecting: Promise<Socket> | null = null;
  let closedByCaller = false;
  let chunks: Buffer[] = [];
  let bufferedBytes = 0;
  const pending = new Map<string | number, (response: JsonRpcResponse) => void>();
  const notifications: PushEvent[] = [];
  const watchers = new Set<() => void>();
  /** One raw probe at a time (fixture execution is sequential). */
  let rawWaiter: ((message: unknown) => void) | null = null;
  const notify = () => {
    for (const watcher of [...watchers]) watcher();
  };
  /** A fragmented text message being reassembled (RFC 6455 §5.4). */
  let fragments: Buffer[] | null = null;
  let fragmentBytes = 0;

  const resetBuffers = () => {
    chunks = [];
    bufferedBytes = 0;
    fragments = null;
    fragmentBytes = 0;
  };

  const failPending = (message: string) => {
    resetBuffers();
    for (const [id, resolvePending] of pending) {
      pending.delete(id);
      resolvePending(transportError(message));
    }
    if (rawWaiter) {
      const resolveRaw = rawWaiter;
      rawWaiter = null;
      resolveRaw(transportError(message));
    }
  };

  const dispatchText = (text: string) => {
    let message: any;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (rawWaiter) {
      if (message && typeof message === 'object' && !Array.isArray(message) && typeof message.method === 'string') {
        return; // server notification, not the probe answer
      }
      const resolveRaw = rawWaiter;
      rawWaiter = null;
      resolveRaw(message);
      return;
    }
    if (message?.id !== undefined && message?.id !== null) {
      const resolvePending = pending.get(message.id);
      if (resolvePending) {
        pending.delete(message.id);
        resolvePending(message as JsonRpcResponse);
      }
    } else if (typeof message?.method === 'string') {
      // Server-initiated notification (spec §2.4): buffer it for push cases.
      notifications.push({
        event: message.method,
        id: '',
        data: (message.params ?? {}) as Record<string, unknown>,
      });
      notify();
    }
  };

  const onFrames = (sock: Socket) => {
    for (;;) {
      let frame: DecodedFrame | null;
      try {
        frame = decodeServerFrameFromChunks(chunks, bufferedBytes, fragmentBytes, fragments !== null);
      } catch (err: any) {
        failPending(err?.message ?? 'Invalid WebSocket frame');
        sock.destroy();
        break;
      }
      if (!frame) break;
      bufferedBytes -= frame.size;
      switch (frame.opcode) {
        case 0x1: // text: complete, or the first fragment
          if (frame.fin) dispatchText(frame.payload.toString('utf-8'));
          else {
            fragments = [frame.payload];
            fragmentBytes = frame.payload.length;
          }
          break;
        case 0x0: // continuation
          if (!fragments) break; // continuation of a binary or unknown message
          fragmentBytes += frame.payload.length;
          if (fragmentBytes > MAX_WS_FRAME_BYTES) {
            fragments = null;
            fragmentBytes = 0;
            failPending(`WebSocket frame exceeds maximum allowed size (${MAX_WS_FRAME_BYTES} bytes)`);
            sock.destroy();
            return;
          }
          fragments.push(frame.payload);
          if (frame.fin) {
            const whole = Buffer.concat(fragments, fragmentBytes);
            fragments = null;
            fragmentBytes = 0;
            dispatchText(whole.toString('utf-8'));
          }
          break;
        case 0x2: // binary is not a JSON-RPC frame (§2.4): skip it and its continuations
          fragments = null;
          fragmentBytes = 0;
          break;
        case 0x8: // close
          try {
            sock.write(maskFrame(Buffer.alloc(0), 0x8));
          } catch {}
          sock.destroy();
          break;
        case 0x9: // ping -> pong with the same payload
          try {
            sock.write(maskFrame(frame.payload, 0xa));
          } catch {}
          break;
        default:
          break;
      }
    }
  };

  const connect = (): Promise<Socket> =>
    new Promise<Socket>((resolve, reject) => {
      const url = new URL(options.url);
      const key = randomBytes(16).toString('base64');
      const lines = [
        `GET ${url.pathname}${url.search} HTTP/1.1`,
        `Host: ${url.host}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
      ];
      if (options.token) {
        lines.push(`X-OUMV-Auth-Token: ${options.token}`, `Authorization: Bearer ${options.token}`);
      }
      const isTls = url.protocol === 'wss:';
      const port = Number(url.port || (isTls ? 443 : 80));
      const connectHost = stripIpv6Brackets(url.hostname);
      const sock: Socket = isTls
        ? tlsConnect({
            host: connectHost,
            port,
            ...(isIP(connectHost) ? {} : { servername: connectHost }),
          })
        : netConnect({ host: connectHost, port });
      if (closedByCaller) {
        sock.destroy();
        reject(new Error('WebSocket transport closed'));
        return;
      }
      let settled = false;
      const rejectOnce = (err: Error) => {
        if (settled) return;
        settled = true;
        sock.destroy();
        reject(err);
      };
      // The upgrade answer is collected as BYTES: the first frames may arrive in the
      // same chunk as the 101, and decoding them as UTF-8 text would corrupt any
      // binary length/mask bytes (and multi-byte characters split across chunks).
      let handshake = Buffer.alloc(0);
      const onData = (chunk: Buffer) => {
        handshake = Buffer.concat([handshake, chunk]);
        if (handshake.length > MAX_WS_HANDSHAKE_BYTES) {
          rejectOnce(new Error('WebSocket upgrade handshake exceeded size limit'));
          return;
        }
        const headerEnd = handshake.indexOf(HEADER_END);
        if (headerEnd < 0) return;
        sock.off('data', onData);
        sock.setTimeout(0);
        const head = handshake.subarray(0, headerEnd).toString('latin1');
        const [statusLine, ...headerLines] = head.split('\r\n');
        if (!/^HTTP\/1\.1 101/.test(statusLine)) {
          rejectOnce(new Error(`WebSocket upgrade rejected: ${statusLine}`));
          return;
        }
        const accept = headerLines
          .map((line) => /^sec-websocket-accept:\s*(.+)$/i.exec(line)?.[1]?.trim())
          .find(Boolean);
        if (accept !== websocketAccept(key)) {
          rejectOnce(new Error(`WebSocket upgrade has a wrong Sec-WebSocket-Accept: ${accept ?? '(missing)'}`));
          return;
        }
        if (closedByCaller) {
          rejectOnce(new Error('WebSocket transport closed'));
          return;
        }
        const tail = Buffer.from(handshake.subarray(headerEnd + HEADER_END.length));
        resetBuffers();
        if (tail.length > 0) {
          chunks.push(tail);
          bufferedBytes = tail.length;
        }
        settled = true;
        sock.on('data', (next: Buffer) => {
          if (next.length === 0) return;
          chunks.push(next);
          bufferedBytes += next.length;
          onFrames(sock);
        });
        sock.on('error', () => {});
        sock.on('close', () => {
          if (socket === sock) socket = null;
          failPending('WebSocket closed before the response arrived');
        });
        resolve(sock);
        if (bufferedBytes > 0) onFrames(sock);
      };
      sock.on('data', onData);
      sock.on('error', (err) => rejectOnce(err));
      sock.on('close', () => rejectOnce(new Error('WebSocket closed before handshake completed')));
      sock.setTimeout(timeoutMs, () => rejectOnce(new Error('WebSocket connect timed out')));
      sock.write(lines.join('\r\n') + '\r\n\r\n');
    });

  const ensureSocket = async (): Promise<Socket> => {
    if (closedByCaller) throw new Error('WebSocket transport closed');
    if (socket) return socket;
    if (!connecting) {
      connecting = withTimeout(connect(), timeoutMs, 'ws-connect')
        .then((sock) => {
          if (closedByCaller) {
            sock.destroy();
            throw new Error('WebSocket transport closed');
          }
          socket = sock;
          return sock;
        })
        .finally(() => {
          connecting = null;
        });
    }
    return connecting;
  };

  return {
    name: 'ws',
    kind: 'ws' as const,
    requestRaw: async (payload: string, requestOptions: RawRequestOptions = {}) => {
      if (rawWaiter) {
        return { response: transportError('concurrent requestRaw is not supported') };
      }
      try {
        const current = await ensureSocket();
        const waitMs = requestOptions.waitMs ?? timeoutMs;
        return await withTimeout(
          new Promise<{ response?: JsonRpcResponse | JsonRpcResponse[] }>((resolve) => {
            let timer: ReturnType<typeof setTimeout>;
            const finish = (value: { response?: JsonRpcResponse | JsonRpcResponse[] }) => {
              clearTimeout(timer);
              if (rawWaiter === waiter) rawWaiter = null;
              resolve(value);
            };
            const waiter = (message: unknown) => finish({ response: message as JsonRpcResponse });
            rawWaiter = waiter;
            timer = setTimeout(() => finish({}), waitMs);
            current.write(maskFrame(Buffer.from(payload, 'utf-8')));
          }),
          waitMs + 1000,
          'ws-raw'
        );
      } catch (err: any) {
        return { response: transportError(err.message) };
      }
    },
    lastEventId: () => '',
    waitFor: (event, match, waitMs) =>
      waitForPushEvent(notifications, watchers, event, match, waitMs, 'WS'),
    reconnect: async () => {
      throw new Error('WS has no replay cursor (spec §2.4 defines Last-Event-ID for SSE only)');
    },
    request: async (request) => {
      try {
        const current = await ensureSocket();
        return await withTimeout(
          new Promise<JsonRpcResponse>((resolve) => {
            pending.set(request.id, resolve);
            current.write(maskFrame(Buffer.from(JSON.stringify(request), 'utf-8')));
          }),
          timeoutMs,
          'ws'
        );
      } catch (err: any) {
        pending.delete(request.id);
        return transportError(err.message);
      }
    },
    pending: (id) => id !== null && pending.has(id),
    close: () => {
      closedByCaller = true;
      resetBuffers();
      if (socket) {
        try {
          socket.write(maskFrame(Buffer.alloc(0), 0x8));
        } catch {}
        socket.destroy();
        socket = null;
      }
      failPending('WebSocket transport closed');
    },
  };
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, idx) => deepEqual(item, b[idx]));
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  return keysA.every(
    (k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])
  );
}

/** Waits for a buffered push event whose payload matches every expected key. */
function waitForPushEvent(
  buffer: PushEvent[],
  watchers: Set<() => void>,
  event: string,
  match: Record<string, unknown>,
  timeoutMs: number,
  label: string
): Promise<PushEvent> {
  return new Promise<PushEvent>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    const matches = (candidate: PushEvent) =>
      candidate.event === event &&
      Object.entries(match).every(([key, value]) => deepEqual(candidate.data?.[key], value));
    const onChange = () => {
      const idx = buffer.findIndex(matches);
      if (idx < 0) return;
      const [found] = buffer.splice(idx, 1);
      clearTimeout(timer);
      watchers.delete(onChange);
      resolve(found);
    };
    timer = setTimeout(() => {
      watchers.delete(onChange);
      reject(new Error(`${label}: no "${event}" event within ${timeoutMs}ms`));
    }, timeoutMs);
    watchers.add(onChange);
    onChange();
  });
}

export interface SseEventSourceOptions {
  url: string;
  token?: string;
  timeoutMs?: number;
}

/**
 * SSE client for push cases (spec §2.3): parses `event:`/`id:`/`data:` frames,
 * keeps the last id as the `Last-Event-ID` cursor and can reconnect from it to
 * receive the replay.
 */
export function sseEventSource(options: SseEventSourceOptions): PushEventSource {
  const timeoutMs = options.timeoutMs ?? 10_000;
  let controller: AbortController | null = null;
  let events: PushEvent[] = [];
  let cursor = '';
  const watchers = new Set<() => void>();

  const open = async (lastEventId?: string): Promise<void> => {
    controller?.abort();
    controller = new AbortController();
    const headers: Record<string, string> = {
      Accept: 'text/event-stream',
      ...authHeaders(options.token),
    };
    if (lastEventId) headers['Last-Event-ID'] = lastEventId;
    const response = await withTimeout(
      fetch(options.url, { headers, signal: controller.signal }),
      timeoutMs,
      'sse'
    );
    if (!response.ok || !response.body) {
      throw new Error(`SSE ${options.url} answered HTTP ${response.status}`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    void (async () => {
      let buffer = '';
      const flushFrames = (final = false) => {
        buffer = buffer.replace(/\r\n/g, '\n');
        buffer = final ? buffer.replace(/\r/g, '\n') : buffer.replace(/\r(?!$)/g, '\n');
        let index = buffer.indexOf('\n\n');
        while (index >= 0) {
          const frame = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          index = buffer.indexOf('\n\n');
          const parsed = parseSseFrame(frame);
          if (!parsed) continue;
          events.push(parsed);
          if (parsed.id) cursor = parsed.id;
          for (const watcher of [...watchers]) watcher();
        }
      };
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) {
            buffer += decoder.decode();
            flushFrames(true);
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          flushFrames(false);
        }
      } catch {
        // Aborted on reconnect/close: the caller owns the lifecycle.
      }
    })();
  };

  return {
    kind: 'sse',
    start: () => open(),
    lastEventId: () => cursor,
    waitFor: (event, match, waitMs) =>
      waitForPushEvent(events, watchers, event, match, waitMs, 'SSE'),
    reconnect: async (lastEventId: string) => {
      events = [];
      await open(lastEventId);
    },
    close: () => {
      controller?.abort();
      controller = null;
    },
  };
}

function parseSseField(line: string, prefix: string): string | null {
  if (!line.startsWith(prefix)) return null;
  const rest = line.slice(prefix.length);
  return rest.startsWith(' ') ? rest.slice(1) : rest;
}

function parseSseFrame(frame: string): PushEvent | null {
  let event = 'message';
  let id = '';
  let data = '';
  const normalized = frame.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (const line of normalized.split('\n')) {
    const eventVal = parseSseField(line, 'event:');
    if (eventVal !== null) {
      event = eventVal.trim();
      continue;
    }
    const idVal = parseSseField(line, 'id:');
    if (idVal !== null) {
      id = idVal.trim();
      continue;
    }
    // SSE spec: multiple data: lines in one frame are joined with '\n'.
    const dataVal = parseSseField(line, 'data:');
    if (dataVal !== null) {
      data = data ? `${data}\n${dataVal}` : dataVal;
    }
  }
  if (!data) return null;
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(data) as Record<string, unknown>;
  } catch {
    payload = { data };
  }
  return { event, id, data: payload };
}
