import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Resolve the per-user TokenSafe state directory (`TOKENSAFE_HOME` or `~/.tokensafe`). */
export function getTokensafeHomeDir(
  env: Record<string, string | undefined> = process.env,
  fallbackHome?: string
): string {
  const configured = String(env.TOKENSAFE_HOME ?? '').trim();
  if (configured) return path.resolve(configured);
  if (fallbackHome && String(fallbackHome).trim()) return path.resolve(fallbackHome);
  return path.join(os.homedir(), '.tokensafe');
}

/** Resolve symlinks on an existing workspace root so descriptors match across paths. */
export function getCanonicalWorkspaceRoot(rootDir: string): string {
  const abs = path.resolve(rootDir);
  try {
    return fs.existsSync(abs) ? fs.realpathSync(abs) : abs;
  } catch {
    return abs;
  }
}

/**
 * Canonicalize any file path (existing or not-yet-created) by walking up to the
 * nearest existing ancestor and calling `realpathSync`, matching Python's
 * `os.path.realpath(os.path.abspath(path))` for cross-language lock keys.
 */
export function getCanonicalPath(filePath: string): string {
  const abs = path.resolve(filePath);
  const tail: string[] = [];
  let cursor = abs;
  while (true) {
    try {
      const real = fs.realpathSync(cursor);
      return tail.length ? path.join(real, ...tail.reverse()) : real;
    } catch {
      const parent = path.dirname(cursor);
      if (parent === cursor) return abs;
      tail.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

/** Stable 16-hex identifier for a canonical workspace path. */
export function getWorkspaceRuntimeId(rootDir: string): string {
  const canonical = getCanonicalWorkspaceRoot(rootDir);
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

/** Out-of-repo backup directory for a workspace under `TOKENSAFE_HOME`. */
export function getOutOfRepoBackupDir(
  rootDir: string,
  env: Record<string, string | undefined> = process.env
): string {
  return path.join(getTokensafeHomeDir(env), 'backups', getWorkspaceRuntimeId(rootDir));
}

/**
 * Atomically write bytes or UTF-8 text via same-directory exclusive temp file,
 * fsync, mode preservation, and rename.
 */
export function writeFileAtomic(filePath: string, data: string | Buffer, mode?: number): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  let fileMode = mode;
  if (fileMode === undefined) {
    try {
      fileMode = fs.statSync(filePath).mode & 0o777;
    } catch {
      fileMode = 0o644;
    }
  }
  const suffix = crypto.randomBytes(4).toString('hex');
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${suffix}.tmp`);
  try {
    const fd = fs.openSync(tmpPath, 'wx', fileMode);
    try {
      const buf = typeof data === 'string' ? Buffer.from(data, 'utf-8') : data;
      let offset = 0;
      while (offset < buf.length) {
        const written = fs.writeSync(fd, buf, offset, buf.length - offset, offset);
        if (written <= 0) throw new Error(`Short write while writing ${tmpPath}`);
        offset += written;
      }
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.chmodSync(tmpPath, fileMode);
    } catch {
      // Best-effort permission sync on platforms without full POSIX modes.
    }
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // Ignore cleanup errors for partial temp files.
    }
    throw err;
  }
}
