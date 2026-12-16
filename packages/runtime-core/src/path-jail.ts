import fs from 'node:fs';
import path from 'node:path';

const SENSITIVE_PATTERN =
  /(^|[\\/])(\.env(\..*)?|id_rsa|id_ed25519|\.npmrc|\.pypirc|credentials\.json|secrets\.ya?ml|[^\\/]*\.pem|[^\\/]*\.key)$/i;
const KEYS_DIR_PATTERN = /(^|[\\/])\.tokensafe[\\/]keys([\\/]|$)/i;
const VCS_INTERNAL_PATTERN = /(^|[\\/])\.git([\\/]|$)/i;

export type PathJailReason = 'path_traversal' | 'sensitive_path' | 'invalid_params';

/** Structured workspace path-jail violation mapping to OUMV `-32003` or `-32602`. */
export class PathJailError extends Error {
  readonly code: -32003 | -32602;
  readonly reason: PathJailReason;

  constructor(code: -32003 | -32602, reason: PathJailReason, message: string) {
    super(message);
    this.name = 'PathJailError';
    this.code = code;
    this.reason = reason;
  }
}

/** Return `'sensitive_path'` when `resolvedPath` hits credentials, private keys, or VCS internals. */
export function isSensitivePath(resolvedPath: string): 'sensitive_path' | null {
  if (SENSITIVE_PATTERN.test(resolvedPath)) return 'sensitive_path';
  if (VCS_INTERNAL_PATTERN.test(resolvedPath)) return 'sensitive_path';
  if (KEYS_DIR_PATTERN.test(resolvedPath)) return 'sensitive_path';
  return null;
}

function realpathSegments(resolved: string, seen: Set<string> = new Set()): string {
  const root = path.parse(resolved).root;
  const segments = path.relative(root, resolved).split(path.sep).filter(Boolean);
  let current = root;

  for (let index = 0; index < segments.length; index += 1) {
    const candidate = path.join(current, segments[index]);
    let info: fs.Stats | undefined;
    try {
      info = fs.lstatSync(candidate, { throwIfNoEntry: false });
    } catch (error: any) {
      throw new PathJailError(
        -32003,
        'path_traversal',
        `SECURITY_VIOLATION: cannot resolve ${JSON.stringify(resolved)}: ${error?.message ?? error}`
      );
    }
    if (!info) {
      return path.join(candidate, ...segments.slice(index + 1));
    }
    if (!info.isSymbolicLink()) {
      current = candidate;
      continue;
    }
    try {
      current = fs.realpathSync(candidate);
    } catch (error: any) {
      if (error?.code !== 'ENOENT') {
        throw new PathJailError(
          -32003,
          'path_traversal',
          `SECURITY_VIOLATION: cannot resolve symlink ${JSON.stringify(candidate)}: ${error?.message ?? error}`
        );
      }
      if (seen.has(candidate)) {
        throw new PathJailError(
          -32003,
          'path_traversal',
          `SECURITY_VIOLATION: symlink loop blocked: ${JSON.stringify(candidate)}`
        );
      }
      seen.add(candidate);
      const raw = fs.readlinkSync(candidate);
      const target = path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(path.dirname(candidate), raw);
      current = realpathSegments(target, seen);
    }
  }
  return path.resolve(current);
}

/**
 * Resolve `inputPath` strictly inside `workspaceDir` (§7.2): follows existing and
 * dangling symlinks segment-by-segment and blocks traversal, `.env`, keys, and `.git`.
 */
export function resolveWorkspacePath(inputPath: string, workspaceDir: string): string {
  if (!String(inputPath ?? '').trim()) {
    throw new PathJailError(-32602, 'invalid_params', 'INVALID_PARAMS: path is required');
  }

  let canonicalRoot = path.resolve(workspaceDir);
  try {
    if (fs.existsSync(canonicalRoot)) canonicalRoot = fs.realpathSync(canonicalRoot);
  } catch {
    // Keep lexical workspace root if realpath fails before creation.
  }

  const resolvedLexical = path.isAbsolute(inputPath)
    ? path.resolve(inputPath)
    : path.resolve(canonicalRoot, inputPath);
  const resolved = realpathSegments(resolvedLexical);

  const rootWithSep = canonicalRoot.endsWith(path.sep) ? canonicalRoot : canonicalRoot + path.sep;
  if (resolved !== canonicalRoot && !resolved.startsWith(rootWithSep)) {
    throw new PathJailError(
      -32003,
      'path_traversal',
      `SECURITY_VIOLATION: path traversal blocked: ${JSON.stringify(inputPath)} escapes the workspace`
    );
  }

  if (SENSITIVE_PATTERN.test(resolved) || KEYS_DIR_PATTERN.test(resolved)) {
    throw new PathJailError(
      -32003,
      'sensitive_path',
      `SECURITY_VIOLATION: access to a credential file is blocked: ${JSON.stringify(inputPath)}`
    );
  }
  if (VCS_INTERNAL_PATTERN.test(resolved)) {
    throw new PathJailError(
      -32003,
      'sensitive_path',
      `SECURITY_VIOLATION: access to VCS internals is blocked: ${JSON.stringify(inputPath)}`
    );
  }
  return resolved;
}

/** Split `"path#symbol"` into its normalized file path and optional symbol name (§4.1). */
export function splitSourceTarget(target: string): { path: string; symbol?: string } {
  const [rawPath, symbol] = target.split('#');
  return { path: rawPath.trim(), symbol: symbol?.trim() || undefined };
}
