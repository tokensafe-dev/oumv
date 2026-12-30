import { afterEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import net from 'node:net';
import { resolve } from 'node:path';
import { defaultMarkers, loadFixtures, runFixtureSuite, type JsonRpcRequest } from '../src/fixtures.js';
import { httpTransport, memoryTransport, sseEventSource, stdioTransport, websocketAccept, wsTransport } from '../src/transports.js';
import { descriptorPath, evaluateDescriptorCase } from '../src/discovery.js';
import { REFERENCE_SOURCE, occToken, referenceRuntime } from './helpers/reference-runtime.js';

const closers: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

/** Unmasked server frame with an explicit FIN bit and opcode. */
function serverFrame(payload: Buffer, opcode: number, fin = true): Buffer {
  const first = (fin ? 0x80 : 0) | opcode;
  if (payload.length < 126) return Buffer.concat([Buffer.from([first, payload.length]), payload]);
  const header = Buffer.alloc(4);
  header[0] = first;
  header[1] = 126;
  header.writeUInt16BE(payload.length, 2);
  return Buffer.concat([header, payload]);
}

/** Decodes the client's masked frames from a buffer; returns frames and the rest. */
function readClientFrames(buffer: Buffer): { frames: Array<{ opcode: number; payload: Buffer }>; rest: Buffer } {
  const frames: Array<{ opcode: number; payload: Buffer }> = [];
  let offset = 0;
  for (;;) {
    if (buffer.length - offset < 2) break;
    const opcode = buffer[offset] & 0x0f;
    let length = buffer[offset + 1] & 0x7f;
    let cursor = offset + 2;
    if (length === 126) {
      if (buffer.length - offset < 4) break;
      length = buffer.readUInt16BE(offset + 2);
      cursor = offset + 4;
    } else if (length === 127) {
      if (buffer.length - offset < 10) break;
      length = Number(buffer.readBigUInt64BE(offset + 2));
      cursor = offset + 10;
    }
    if (buffer.length < cursor + 4 + length) break;
    const mask = buffer.subarray(cursor, cursor + 4);
    const payload = Buffer.from(buffer.subarray(cursor + 4, cursor + 4 + length).map((b, i) => b ^ mask[i % 4]));
    frames.push({ opcode, payload });
    offset = cursor + 4 + length;
  }
  return { frames, rest: buffer.subarray(offset) };
}

interface ScriptedWs {
  url: string;
  pongs: Buffer[];
}

/**
 * A raw WS server whose upgrade answer and frame layout the test controls.
 * `afterUpgrade` bytes are written in the SAME write as the 101 response.
 */
async function scriptedWs(options: {
  accept?: (key: string) => string;
  afterUpgrade?: Buffer;
  reply: (request: JsonRpcRequest) => Buffer[];
}): Promise<ScriptedWs> {
  const pongs: Buffer[] = [];
  const server = net.createServer((socket) => {
    let head: Buffer = Buffer.alloc(0);
    let upgraded = false;
    let pending: Buffer = Buffer.alloc(0);
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      if (!upgraded) {
        head = Buffer.concat([head, chunk]);
        const end = head.indexOf('\r\n\r\n');
        if (end < 0) return;
        const key = /sec-websocket-key:\s*(.+)/i.exec(head.subarray(0, end).toString('latin1'))![1].trim();
        const accept = options.accept ? options.accept(key) : websocketAccept(key);
        const response = Buffer.from(
          `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
          'latin1'
        );
        socket.write(Buffer.concat([response, options.afterUpgrade ?? Buffer.alloc(0)]));
        upgraded = true;
        pending = head.subarray(end + 4);
      } else {
        pending = Buffer.concat([pending, chunk]);
      }
      const { frames, rest } = readClientFrames(pending);
      pending = rest;
      for (const frame of frames) {
        if (frame.opcode === 0xa) pongs.push(frame.payload);
        if (frame.opcode !== 0x1) continue;
        for (const out of options.reply(JSON.parse(frame.payload.toString('utf-8')))) socket.write(out);
      }
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  closers.push(() => new Promise<void>((done) => server.close(() => done())));
  const { port } = server.address() as net.AddressInfo;
  return { url: `ws://127.0.0.1:${port}/__oumv/rpc`, pongs };
}

const answer = (request: JsonRpcRequest, result: unknown) =>
  Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }), 'utf-8');

describe('WebSocket client (RFC 6455, spec §2.4)', () => {
  it('reassembles a message split into a text frame and continuation frames', async () => {
    const ws = await scriptedWs({
      reply: (request) => {
        const whole = answer(request, { text: 'héllo wörld' });
        // Split inside a multi-byte character to prove reassembly is byte-level.
        const cut = whole.indexOf(Buffer.from('ö')) + 1;
        return [serverFrame(whole.subarray(0, 5), 0x1, false), serverFrame(whole.subarray(5, cut), 0x0, false), serverFrame(whole.subarray(cut), 0x0, true)];
      },
    });
    const transport = wsTransport({ url: ws.url, timeoutMs: 2000 });
    closers.push(() => transport.close?.());
    const response = await transport.request({ jsonrpc: '2.0', id: 'frag', method: 'oumv/observe', params: {} });
    expect(response.error).toBeUndefined();
    expect(response.result).toEqual({ text: 'héllo wörld' });
  });

  it('decodes frames that arrive in the same chunk as the 101 as bytes, not UTF-8', async () => {
    // A 200-byte notification: its 16-bit length (0x00 0xC8) is not valid UTF-8.
    const notification = Buffer.from(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/oumv.state', params: { pad: 'x'.repeat(150) } }),
      'utf-8'
    );
    expect(notification.length).toBeGreaterThan(125);
    const ws = await scriptedWs({
      afterUpgrade: serverFrame(notification, 0x1),
      reply: (request) => [serverFrame(answer(request, { ok: true }), 0x1)],
    });
    const transport = wsTransport({ url: ws.url, timeoutMs: 2000 });
    closers.push(() => transport.close?.());
    const response = await transport.request({ jsonrpc: '2.0', id: 'after-101', method: 'oumv/observe', params: {} });
    expect(response.result).toEqual({ ok: true });
    const event = await transport.waitFor('notifications/oumv.state', {}, 1000);
    expect((event.data as { pad: string }).pad).toHaveLength(150);
  });

  it('refuses an upgrade whose Sec-WebSocket-Accept does not match the key', async () => {
    const ws = await scriptedWs({
      accept: () => 'bm90LXRoZS1yaWdodC1hY2NlcHQ=',
      reply: (request) => [serverFrame(answer(request, { ok: true }), 0x1)],
    });
    const transport = wsTransport({ url: ws.url, timeoutMs: 2000 });
    closers.push(() => transport.close?.());
    const response = await transport.request({ jsonrpc: '2.0', id: 'bad-accept', method: 'oumv/observe', params: {} });
    expect(response.error?.message).toMatch(/Sec-WebSocket-Accept/);
  });

  it('answers a ping with a pong carrying the same payload', async () => {
    const ws = await scriptedWs({
      reply: (request) => [serverFrame(Buffer.from('beat'), 0x9), serverFrame(answer(request, { ok: true }), 0x1)],
    });
    const transport = wsTransport({ url: ws.url, timeoutMs: 2000 });
    closers.push(() => transport.close?.());
    await transport.request({ jsonrpc: '2.0', id: 'ping', method: 'oumv/observe', params: {} });
    await new Promise((done) => setTimeout(done, 50));
    expect(ws.pongs.map((p) => p.toString())).toEqual(['beat']);
  });
});

describe('HTTP client timeouts (spec §2.2)', () => {
  it('times out a stalled body and aborts the request', async () => {
    let aborted = false;
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"jsonrpc":"2.0",'); // headers sent, body never finished
      req.socket.on('close', () => {
        aborted = true;
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    closers.push(() => {
      server.closeAllConnections();
      return new Promise<void>((done) => server.close(() => done()));
    });
    const { port } = server.address() as net.AddressInfo;
    const transport = httpTransport({ url: `http://127.0.0.1:${port}/__oumv/rpc`, timeoutMs: 200 });
    const started = Date.now();
    const response = await transport.request({ jsonrpc: '2.0', id: 'stall', method: 'oumv/observe', params: {} });
    expect(response.error?.message).toMatch(/http: timed out after 200ms/);
    expect(Date.now() - started).toBeLessThan(2000);
    await new Promise((done) => setTimeout(done, 100));
    expect(aborted).toBe(true);
  });
});

describe('stdio client robustness (spec §2.5)', () => {
  it('fails the request instead of crashing when the command cannot be spawned', async () => {
    const transport = stdioTransport({ command: '/nonexistent/oumv-runtime-binary', timeoutMs: 2000 });
    closers.push(() => transport.close?.());
    const response = await transport.request({ jsonrpc: '2.0', id: 'enoent', method: 'oumv/handshake', params: {} });
    expect(response.error?.code).toBe(-32603);
    expect(response.error?.message).toMatch(/ENOENT|stdio process/);
  });
});

describe('fixture runner request ids', () => {
  it('gives every cleanup call its own id', async () => {
    const spec = loadFixtures(resolve(__dirname, '../../../fixtures/conformance-cases.json'));
    const withCleanup = (spec.capabilityCases ?? []).filter((c) => (c.cleanup ?? []).length > 0);
    expect(withCleanup.length).toBeGreaterThan(0);
    const ids: string[] = [];
    const transport = memoryTransport((request) => {
      if (String(request.id).startsWith('cleanup')) ids.push(String(request.id));
      return referenceRuntime(request);
    });
    await runFixtureSuite(
      transport,
      { ...spec, cases: [], sessionCases: [], absenceCases: [], capabilityCases: withCleanup },
      defaultMarkers({ editVersion: occToken(REFERENCE_SOURCE) }),
      { adapterName: 'cleanup-ids' }
    );
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('regression fixes for transports and discovery', () => {
  it('parses SSE CRLF frames without space after colon and consumes matched events', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('event:state\r\nid:7\r\ndata:{"ok":true}\r\n\r\n');
      res.end();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    closers.push(() => {
      server.closeAllConnections();
      return new Promise<void>((done) => server.close(() => done()));
    });
    const { port } = server.address() as net.AddressInfo;
    const source = sseEventSource({ url: `http://127.0.0.1:${port}/__oumv/events`, timeoutMs: 1000 });
    closers.push(() => source.close());
    await source.start?.();
    const first = await source.waitFor('state', { ok: true }, 1000);
    expect(first.id).toBe('7');
    expect(source.lastEventId()).toBe('7');
    await expect(source.waitFor('state', { ok: true }, 100)).rejects.toThrow(/no "state" event/);
  });

  it('fails pending stdio requests when close() is called', async () => {
    const transport = stdioTransport({ command: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], timeoutMs: 5000 });
    const pending = transport.request({ jsonrpc: '2.0', id: 'hang', method: 'oumv/observe', params: {} });
    transport.close?.();
    const response = await pending;
    expect(response.error?.code).toBe(-32603);
    expect(response.error?.message).toMatch(/stdio transport closed/);
  });

  it('rejects oversized fragmented WebSocket continuation frames immediately at header time', { timeout: 5_000 }, async () => {
    const header64 = (payloadLen: bigint, opcode: number, fin: boolean): Buffer => {
      const h = Buffer.alloc(10);
      h[0] = (fin ? 0x80 : 0) | opcode;
      h[1] = 127;
      h.writeBigUInt64BE(payloadLen, 2);
      return h;
    };
    const first = Buffer.alloc(40 * 1024 * 1024, 0x61);
    const ws = await scriptedWs({
      reply: () => [
        header64(BigInt(first.length), 0x1, false),
        first,
        // Only send the continuation header declaring 30 MiB (total 70 MiB > 64 MiB):
        // transport must reject immediately without buffering the continuation payload.
        header64(BigInt(30 * 1024 * 1024), 0x0, true),
      ],
    });
    const transport = wsTransport({ url: ws.url, timeoutMs: 5_000 });
    closers.push(() => transport.close?.());
    const response = await transport.request({ jsonrpc: '2.0', id: 'ws-big', method: 'oumv/observe', params: {} });
    expect(response.error?.message).toMatch(/exceeds maximum allowed size/);
  });

  it('strips IPv6 brackets in rawHttpPost and wsTransport', async () => {
    const server = net.createServer();
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '::1', resolve);
      });
    } catch {
      return; // IPv6 loopback unavailable in this environment
    }
    const { port } = server.address() as net.AddressInfo;
    await new Promise<void>((done) => server.close(() => done()));
    const ws = await scriptedWs({
      reply: (req) => JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { ok: true } }),
    });
    expect(ws.url).toContain('127.0.0.1');
    const deadWs = wsTransport({ url: `ws://[::1]:${port}/__oumv/rpc`, timeoutMs: 500 });
    closers.push(() => deadWs.close?.());
    const res = await deadWs.request({ jsonrpc: '2.0', id: 'v6', method: 'oumv/observe', params: {} });
    expect(res.error?.message ?? '').not.toMatch(/ENOTFOUND \[::1\]/);
  });

  it('guards discovery jsonPath against prototype keys, trims TOKENSAFE_HOME, and avoids localhost prefix spoofing', () => {
    const prev = process.env.TOKENSAFE_HOME;
    process.env.TOKENSAFE_HOME = '   ';
    try {
      expect(descriptorPath(process.cwd())).not.toContain('   ');
    } finally {
      if (prev === undefined) delete process.env.TOKENSAFE_HOME;
      else process.env.TOKENSAFE_HOME = prev;
    }
    const protoErr = evaluateDescriptorCase(
      { id: 'd1', level: 1, expectDescriptor: { fields: ['toString'] } },
      { path: '/x', exists: true, json: { backend: { url: 'http://127.0.0.1:3000' } } },
      'backend'
    );
    expect(protoErr).toMatch(/missing expected field "toString"/);
    const hostErr = evaluateDescriptorCase(
      { id: 'd2', level: 1, expectDescriptor: { fields: ['url'], urlMatchesTransport: true } },
      { path: '/x', exists: true, json: { backend: { url: 'http://localhost.evil.com:3000' } } },
      'backend',
      'http://127.0.0.1.evil.com:3000'
    );
    expect(hostErr).toMatch(/does not match/);
  });
});
