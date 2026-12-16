import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getTokensafeHomeDir, getWorkspaceRuntimeId } from './fs-atomic.js';

/** Check whether a PID currently refers to a living OS process. */
export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    return err?.code === 'EPERM';
  }
}

/** Out-of-repo lock directory for a workspace under `TOKENSAFE_HOME/locks/<id>`. */
export function lockRootDir(
  workspaceDir: string,
  env: Record<string, string | undefined> = process.env,
  fallbackHome?: string
): string {
  return path.join(getTokensafeHomeDir(env, fallbackHome), 'locks', getWorkspaceRuntimeId(workspaceDir));
}

function tryReclaimStaleLock(lockPath: string, staleMs: number): boolean {
  try {
    const info = JSON.parse(fs.readFileSync(lockPath, 'utf-8')) as { pid?: unknown; startedAt?: unknown };
    const pid = Number(info?.pid);
    const age = Date.now() - Number(info?.startedAt || 0);
    if ((pid && !isPidAlive(pid)) || age > staleMs) {
      fs.rmSync(lockPath, { force: true });
      return true;
    }
  } catch {
    try {
      const stat = fs.statSync(lockPath);
      if (Date.now() - stat.mtimeMs > staleMs) {
        fs.rmSync(lockPath, { force: true });
        return true;
      }
    } catch {
      return true;
    }
  }
  return false;
}

export interface FileLockOptions {
  timeoutMs?: number;
  staleMs?: number;
  pollIntervalMs?: number;
  env?: Record<string, string | undefined>;
  fallbackHome?: string;
}

/**
 * Acquire an exclusive advisory lock file for `file` asynchronously without blocking
 * the event loop (uses `setTimeout` backoff instead of `Atomics.wait` or busy loops).
 */
export async function acquireFileLock(
  workspaceDir: string,
  file: string,
  options: FileLockOptions = {}
): Promise<() => void> {
  const timeoutMs = options.timeoutMs ?? 5000;
  const staleMs = options.staleMs ?? 60_000;
  const pollIntervalMs = Math.max(1, options.pollIntervalMs ?? 10);
  const lockDir = lockRootDir(workspaceDir, options.env, options.fallbackHome);
  fs.mkdirSync(lockDir, { recursive: true });
  const key = crypto
    .createHash('sha256')
    .update(path.relative(workspaceDir, file) || file)
    .digest('hex')
    .slice(0, 16);
  const lockPath = path.join(lockDir, `${key}.lock`);
  const deadline = Date.now() + timeoutMs;

  let fd: number | undefined;
  while (fd === undefined) {
    try {
      fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        fs.writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: Date.now() }));
      } catch {
        // Metadata write is advisory; lock ownership already succeeded via O_EXCL.
      }
    } catch (err: any) {
      if (err?.code !== 'EEXIST') throw err;
      if (tryReclaimStaleLock(lockPath, staleMs)) continue;
      if (Date.now() >= deadline) {
        throw new Error(`Timed out acquiring file lock for ${file}`);
      }
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  }

  return () => {
    try {
      fs.closeSync(fd);
    } catch {
      // Ignore already-closed descriptor errors.
    }
    try {
      fs.rmSync(lockPath, { force: true });
    } catch {
      // Ignore cleanup errors if the lock file was already removed.
    }
  };
}

/**
 * Synchronous exclusive file lock for registry descriptor updates that must expose
 * synchronous helpers; reclaims stale PID or >10s locks automatically.
 */
export function withDescriptorLockSync<T>(targetPath: string, fn: () => T, timeoutMs = 2000): T {
  const lockPath = `${targetPath}.lock`;
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const deadline = Date.now() + timeoutMs;
  let acquired = false;
  while (!acquired) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        fs.writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: Date.now() }));
      } finally {
        fs.closeSync(fd);
      }
      acquired = true;
    } catch (err: any) {
      if (err?.code !== 'EEXIST') throw err;
      if (tryReclaimStaleLock(lockPath, 10_000)) continue;
      if (Date.now() >= deadline) break;
      const waitUntil = Date.now() + 5;
      while (Date.now() < waitUntil) {
        // Bounded 5ms backoff for synchronous descriptor call sites.
      }
    }
  }
  try {
    return fn();
  } finally {
    if (acquired) {
      try {
        fs.rmSync(lockPath, { force: true });
      } catch {
        // Ignore cleanup errors.
      }
    }
  }
}
