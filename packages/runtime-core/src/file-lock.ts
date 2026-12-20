import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getCanonicalPath, getTokensafeHomeDir, getWorkspaceRuntimeId } from './fs-atomic.js';

const RECLAIM_STALE_MS = 5_000;
const EMPTY_LOCK_GRACE_MS = 2_000;
const SYNC_SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));

interface LockMetadata {
  pid?: unknown;
  startedAt?: unknown;
  token?: unknown;
}

/** Check whether a PID currently refers to a living OS process (POSIX; conservative on Windows). */
export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (process.platform === 'win32') return true;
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

/**
 * Canonical cross-language lock path (`$TOKENSAFE_HOME/locks/<sha256(realpath(abs))[:16]>.lock`).
 * Identical to Python's `tokensafe.oumv_home.lock_path_for`.
 */
export function lockPathForFile(
  filePath: string,
  options: Pick<FileLockOptions, 'env' | 'fallbackHome'> = {}
): string {
  const canonical = getCanonicalPath(filePath);
  const key = crypto.createHash('sha256').update(canonical, 'utf-8').digest('hex').slice(0, 16);
  return path.join(getTokensafeHomeDir(options.env, options.fallbackHome), 'locks', `${key}.lock`);
}

function readLockMetadata(lockPath: string): LockMetadata | null {
  try {
    const raw = fs.readFileSync(lockPath, 'utf-8').trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as LockMetadata) : null;
  } catch {
    return null;
  }
}

function isLockStale(lockPath: string, staleMs: number): boolean {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(lockPath);
  } catch {
    return false;
  }
  const info = readLockMetadata(lockPath);
  if (info) {
    const pid = Number(info.pid);
    if (Number.isInteger(pid) && pid > 0 && process.platform !== 'win32' && !isPidAlive(pid)) {
      return true;
    }
    const startedAt = Number(info.startedAt);
    if (Number.isFinite(startedAt) && startedAt > 0 && Date.now() - startedAt > staleMs) {
      return true;
    }
    return false;
  }
  // Empty or partially written lock file: wait past a grace window so a live creator is never evicted.
  const graceMs = Math.max(staleMs, EMPTY_LOCK_GRACE_MS);
  return Date.now() - stat.mtimeMs > graceMs;
}

function releaseIfOwner(lockPath: string, token: string): void {
  try {
    const info = readLockMetadata(lockPath);
    if (!info || info.token === token) {
      fs.rmSync(lockPath, { force: true });
    }
  } catch {
    // Ignore cleanup errors if the lock file was already removed.
  }
}

function tryAcquireReclaimGuard(reclaimPath: string): number | null {
  try {
    return fs.openSync(reclaimPath, 'wx', 0o600);
  } catch (err: any) {
    if (err?.code !== 'EEXIST') return null;
    try {
      const stat = fs.statSync(reclaimPath);
      if (Date.now() - stat.mtimeMs > RECLAIM_STALE_MS) {
        fs.rmSync(reclaimPath, { force: true });
        return fs.openSync(reclaimPath, 'wx', 0o600);
      }
    } catch {
      return null;
    }
    return null;
  }
}

function tryReclaimStaleLock(lockPath: string, staleMs: number): boolean {
  if (!isLockStale(lockPath, staleMs)) return false;
  const reclaimPath = `${lockPath}.reclaim`;
  const guardFd = tryAcquireReclaimGuard(reclaimPath);
  if (guardFd === null) return false;
  try {
    // Re-check staleness inside the reclaim guard so a live replacement is never unlinked.
    if (!fs.existsSync(lockPath)) return true;
    if (!isLockStale(lockPath, staleMs)) return false;
    fs.rmSync(lockPath, { force: true });
    return true;
  } catch {
    return false;
  } finally {
    try {
      fs.closeSync(guardFd);
    } catch {
      // Ignore already-closed descriptor.
    }
    try {
      fs.rmSync(reclaimPath, { force: true });
    } catch {
      // Ignore cleanup errors.
    }
  }
}

function sleepSync(ms: number): void {
  try {
    Atomics.wait(SYNC_SLEEP_BUF, 0, 0, Math.max(1, Math.floor(ms)));
  } catch {
    const waitUntil = Date.now() + ms;
    while (Date.now() < waitUntil) {
      // Fallback only if Atomics.wait is disallowed on the current thread.
    }
  }
}

export interface FileLockOptions {
  timeoutMs?: number;
  staleMs?: number;
  pollIntervalMs?: number;
  env?: Record<string, string | undefined>;
  fallbackHome?: string;
}

/**
 * Acquire an exclusive cross-language advisory lock file (`O_EXCL` + JSON owner token
 * + `.reclaim` guard) asynchronously without blocking the event loop.
 */
export async function acquireFileLock(
  workspaceDir: string,
  file: string,
  options: FileLockOptions = {}
): Promise<() => void> {
  const timeoutMs = options.timeoutMs ?? 5000;
  const staleMs = options.staleMs ?? 60_000;
  const pollIntervalMs = Math.max(1, options.pollIntervalMs ?? 10);
  const resolvedTarget = path.isAbsolute(file) ? file : path.resolve(workspaceDir, file);
  const lockPath = lockPathForFile(resolvedTarget, options);
  fs.mkdirSync(path.dirname(lockPath), { recursive: true, mode: 0o700 });
  const token = crypto.randomBytes(16).toString('hex');
  const deadline = Date.now() + timeoutMs;

  let fd: number | undefined;
  while (fd === undefined) {
    try {
      fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        fs.writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: Date.now(), token }));
      } catch {
        // Metadata write is advisory; lock ownership already succeeded via O_EXCL.
      }
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close errors after writing metadata.
      }
      break;
    } catch (err: any) {
      if (err?.code !== 'EEXIST') throw err;
      if (tryReclaimStaleLock(lockPath, staleMs)) continue;
      if (Date.now() >= deadline) {
        throw new Error(`Timed out acquiring file lock for ${file}`);
      }
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    releaseIfOwner(lockPath, token);
  };
}

/**
 * Synchronous exclusive file lock for registry descriptor updates that must expose
 * synchronous helpers. Reclaims stale PID or >10s locks under a `.reclaim` guard and
 * throws on timeout instead of running unlocked.
 */
export function withDescriptorLockSync<T>(targetPath: string, fn: () => T, timeoutMs = 2000): T {
  const lockPath = `${targetPath}.lock`;
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const token = crypto.randomBytes(16).toString('hex');
  const deadline = Date.now() + timeoutMs;
  let acquired = false;
  while (!acquired) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        fs.writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: Date.now(), token }));
      } finally {
        fs.closeSync(fd);
      }
      acquired = true;
    } catch (err: any) {
      if (err?.code !== 'EEXIST') throw err;
      if (tryReclaimStaleLock(lockPath, 10_000)) continue;
      if (Date.now() >= deadline) {
        throw new Error(`Timed out acquiring descriptor lock for ${targetPath}`);
      }
      sleepSync(5);
    }
  }
  try {
    return fn();
  } finally {
    if (acquired) {
      releaseIfOwner(lockPath, token);
    }
  }
}
