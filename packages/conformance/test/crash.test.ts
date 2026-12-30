import { describe, expect, it } from 'vitest';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCrashCase } from '../src/crash.js';

/**
 * The kill-during-write probe (§4.3, revision v1.40) is host-side: it launches a
 * runtime, kills it mid-write and reads the file back. These tests use two fake
 * runtimes — one that writes in place (must be caught) and one that renames a temp
 * file over the target (must pass) — so the probe itself is proven, not the runtime
 * under test.
 */

const ORIGINAL = 'value = 41\n';
const REPLACEMENT = 'value = 42\n';

/** A fake runtime: handshake, then a mutation the probe kills mid-flight. */
function runtimeScript(atomic: boolean): string {
  return `
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const workspace = process.env.CRASH_WORKSPACE;
const target = path.join(workspace, '__oumv_conformance_kill.py');
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    const request = JSON.parse(body);
    const reply = (result) => res.end(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }));
    if (request.method === 'oumv/handshake') {
      return reply({ protocolVersion: '1.11.0', sessionId: 'sess-crash', capabilities: {} });
    }
    if (request.method === 'oumv/applyEdit') {
      if (${atomic ? 'true' : 'false'}) {
        // Conforming: write a sibling temp file and rename it over the target.
        const temp = target + '.tmp';
        fs.writeFileSync(temp, ${JSON.stringify(REPLACEMENT)});
        fs.renameSync(temp, target);
      } else {
        // Non-conforming: truncate in place and dribble the new bytes out slowly.
        fs.writeFileSync(target, '');
        setTimeout(() => fs.writeFileSync(target, 'value = 4'), 400);
      }
      return reply({ status: 'APPLIED', newPath: target });
    }
    return reply({});
  });
});
server.listen(Number(process.env.CRASH_PORT), '127.0.0.1');
`;
}

async function run(atomic: boolean, killAfterMs: number): Promise<string> {
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'oumv-crash-')));
  const scriptPath = join(workspace, 'runtime.cjs');
  writeFileSync(scriptPath, runtimeScript(atomic));
  const port = 40000 + Math.floor(Math.random() * 20000);
  try {
    return await runCrashCase(
      {
        id: 'kill-during-write',
        level: 2,
        path: '__oumv_conformance_kill.py',
        originalContent: ORIGINAL,
        replacement: REPLACEMENT,
        killAfterMs,
      },
      {
        command: process.execPath,
        args: [scriptPath],
        env: { CRASH_WORKSPACE: workspace, CRASH_PORT: String(port) },
        workspace,
        url: `http://127.0.0.1:${port}/__oumv/rpc`,
        readinessMs: 5_000,
      }
    );
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

describe('kill-during-write probe (§4.3)', () => {
  it('passes a runtime that renames a temp file over the target', async () => {
    expect(await run(true, 50)).toBe('');
  });

  it('fails a runtime that writes in place, even when it finishes quickly', async () => {
    const failure = await run(false, 100);
    expect(failure).toMatch(/neither the previous nor the complete new file/);
  });

  it('reports a runtime that never answers a handshake instead of hanging', async () => {
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'oumv-crash-')));
    try {
      const failure = await runCrashCase(
        {
          id: 'kill-during-write',
          level: 2,
          path: '__oumv_conformance_kill.py',
          originalContent: ORIGINAL,
          replacement: REPLACEMENT,
        },
        {
          command: process.execPath,
          args: ['-e', 'process.exit(3)'],
          workspace,
          url: 'http://127.0.0.1:9/__oumv/rpc',
          readinessMs: 1_000,
        }
      );
      expect(failure).toMatch(/exited before answering a handshake|did not answer a handshake/);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  it('reports ENOENT immediately when the launch command does not exist', async () => {
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'oumv-crash-')));
    const started = Date.now();
    try {
      const failure = await runCrashCase(
        {
          id: 'kill-during-write',
          level: 2,
          path: '__oumv_conformance_kill.py',
          originalContent: ORIGINAL,
          replacement: REPLACEMENT,
        },
        {
          command: '/nonexistent/oumv-crash-binary',
          workspace,
          url: 'http://127.0.0.1:9/__oumv/rpc',
          readinessMs: 5_000,
        }
      );
      expect(failure).toMatch(/could not be launched|ENOENT/);
      expect(Date.now() - started).toBeLessThan(2_000);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  it('fails ENOENT even when another server is already answering on launch.url', async () => {
    const http = await import('node:http');
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        const reqJson = JSON.parse(body);
        res.end(JSON.stringify({ jsonrpc: '2.0', id: reqJson.id, result: { protocolVersion: '1.11.0', sessionId: 'other', capabilities: {} } }));
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const port = (server.address() as any).port;
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'oumv-crash-')));
    try {
      const failure = await runCrashCase(
        {
          id: 'kill-during-write',
          level: 2,
          path: '__oumv_conformance_kill.py',
          originalContent: ORIGINAL,
          replacement: REPLACEMENT,
        },
        {
          command: '/nonexistent/oumv-crash-binary',
          workspace,
          url: `http://127.0.0.1:${port}/__oumv/rpc`,
          readinessMs: 5_000,
        }
      );
      expect(failure).toMatch(/could not be launched|ENOENT/);
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((done) => server.close(() => done()));
      rmSync(workspace, { recursive: true, force: true });
    }
  });
});
