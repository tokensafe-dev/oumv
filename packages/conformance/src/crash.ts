/**
 * Kill-during-write probe for the conformance runner (spec §4.3, revision v1.40).
 *
 * A `crashCases` entry does not assert a JSON-RPC answer: it asserts the bytes on
 * disk after the runtime has been killed in the middle of a write. The certifier
 * therefore launches the runtime itself, seeds the target file, sends the
 * mutation, `SIGKILL`s the process and reads the file back. A runtime that writes
 * in place leaves a mix (or a truncated file); a runtime that writes a sibling
 * temp file and renames it over the target leaves the previous bytes or the
 * complete new bytes.
 *
 * Like the discovery probe, this is a host-side decision. The TS runner implements
 * it here; the Go and Python certifiers implement the same four steps.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { httpTransport } from './transports.js';
import type { JsonRpcRequest, JsonRpcResponse } from './fixtures.js';

/** One kill-during-write case (§4.3). */
export interface CrashCase {
  id: string;
  level: 1 | 2 | 3;
  /** Workspace-relative path the mutation targets. */
  path: string;
  /** Bytes the certifier writes before launching the runtime. */
  originalContent: string;
  /** Bytes the mutation would write. */
  replacement: string;
  /** Wait this long after the mutation is in flight before `SIGKILL`. */
  killAfterMs?: number;
}

/** How to launch the runtime under test. */
export interface CrashLaunch {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  /** Workspace the runtime serves and the probe reads back. */
  workspace: string;
  /** JSON-RPC endpoint the launched runtime is expected to serve. */
  url: string;
  /** Give up waiting for the handshake after this long. */
  readinessMs?: number;
  token?: string;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function waitForRuntime(
  launch: CrashLaunch,
  child: ChildProcess,
  getSpawnError: () => Error | null
): Promise<string> {
  const deadline = Date.now() + (launch.readinessMs ?? 10_000);
  const transport = httpTransport({ url: launch.url, token: launch.token, timeoutMs: 1_000 });
  let last = '';
  while (Date.now() < deadline) {
    const spawnError = getSpawnError();
    if (spawnError) {
      return `the runtime could not be launched: ${spawnError.message}`;
    }
    if (child.exitCode !== null || child.signalCode !== null) {
      return `the runtime exited before answering a handshake (${child.exitCode ?? child.signalCode})`;
    }
    const response: JsonRpcResponse = await transport.request({
      jsonrpc: '2.0',
      id: 'crash-handshake',
      method: 'oumv/handshake',
      params: { protocolVersion: '1.11.0' },
    });
    const postSpawnError = getSpawnError();
    if (postSpawnError) {
      return `the runtime could not be launched: ${postSpawnError.message}`;
    }
    if (child.exitCode !== null || child.signalCode !== null) {
      return `the runtime exited before answering a handshake (${child.exitCode ?? child.signalCode})`;
    }
    if (!response.error) return '';
    last = `${response.error.code} ${response.error.message}`;
    await sleep(50);
  }
  return `the runtime at ${launch.url} did not answer a handshake within ${launch.readinessMs ?? 10_000}ms (${last})`;
}

/**
 * Runs one crash case. Returns '' on success, otherwise the failure reason.
 * Always kills the runtime and removes nothing else from the workspace, so a
 * failed probe can be inspected by hand.
 */
export async function runCrashCase(c: CrashCase, launch: CrashLaunch): Promise<string> {
  const target = join(launch.workspace, c.path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, c.originalContent);

  const child = spawn(launch.command, launch.args ?? [], {
    cwd: launch.workspace,
    env: { ...process.env, ...(launch.env ?? {}) },
    stdio: 'ignore',
  });
  let spawnError: Error | null = null;
  let spawnSettled = false;
  const spawned = new Promise<void>((done) => {
    const settle = () => {
      if (spawnSettled) return;
      spawnSettled = true;
      done();
    };
    child.once('spawn', settle);
    child.once('error', (err) => {
      spawnError = err;
      settle();
    });
    child.once('exit', settle);
  });
  const exited = new Promise<void>((done) => {
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      done();
    };
    child.once('exit', settle);
    child.once('error', (err) => {
      spawnError = err;
      settle();
    });
  });
  let failure = '';

  try {
    await spawned;
    failure = await waitForRuntime(launch, child, () => spawnError);
    if (failure) return failure;

    const transport = httpTransport({ url: launch.url, token: launch.token, timeoutMs: 30_000 });
    const request: JsonRpcRequest = {
      jsonrpc: '2.0',
      id: `${c.id}-mutate`,
      method: 'oumv/applyEdit',
      params: {
        path: c.path,
        replacement: c.replacement,
        expectedVersion: `sha256:${sha256Of(c.originalContent)}`,
      },
    };
    // The answer is irrelevant: the process is killed while the write is in
    // flight. Swallowing the rejection keeps a refused mutation from looking like
    // a crash (the bytes assertion below decides).
    void transport.request(request).catch(() => undefined);
    await sleep(c.killAfterMs ?? 25);
  } finally {
    child.kill('SIGKILL');
    await exited;
  }

  let actual: Buffer;
  try {
    actual = readFileSync(target);
  } catch (err: any) {
    return `${c.path} is unreadable after the kill: ${err?.message ?? String(err)}`;
  }
  const originalBytes = Buffer.from(c.originalContent, 'utf-8');
  const replacementBytes = Buffer.from(c.replacement, 'utf-8');
  if (actual.equals(originalBytes) || actual.equals(replacementBytes)) return '';
  const text = actual.toString('utf-8');
  const preview = (s: string) => JSON.stringify(s.length > 60 ? `${s.slice(0, 60)}…` : s);
  return `${c.path} is neither the previous nor the complete new file after the kill (${actual.length} bytes: ${preview(text)})`;
}

/** The OCC token of a file's raw bytes (§4.3) — the version the lease must match. */
function sha256Of(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
