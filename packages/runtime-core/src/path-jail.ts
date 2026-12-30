import fs from 'node:fs';
import path from 'node:path';

const ENV_ALLOWLIST = new Set(['.env.example', '.env.sample', '.env.template']);
const EXACT_SENSITIVE_NAMES = new Set([
  '.npmrc',
  '.pypirc',
  '.netrc',
  'credentials.json',
  'service_account.json',
  'secrets.json',
  'secrets.yaml',
  'secrets.yml',
]);
const PRIVATE_KEY_PREFIXES = ['id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519'];
const SENSITIVE_EXTENSIONS = ['.pem', '.key', '.p12', '.pfx', '.jks', '.keystore'];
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

function isSensitiveBasename(resolvedPath: string): boolean {
  const normalized = resolvedPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = (normalized.split('/').pop() ?? '').toLowerCase();
  if (!base) return false;
  if (EXACT_SENSITIVE_NAMES.has(base)) return true;
  if (base === '.env' || base.startsWith('.env.')) {
    return !ENV_ALLOWLIST.has(base);
  }
  if (PRIVATE_KEY_PREFIXES.some((prefix) => base.startsWith(prefix))) return true;
  if (SENSITIVE_EXTENSIONS.some((ext) => base.endsWith(ext))) return true;
  return false;
}

/** Return `'sensitive_path'` when `resolvedPath` hits credentials, private keys, or VCS internals. */
export function isSensitivePath(resolvedPath: string): 'sensitive_path' | null {
  if (VCS_INTERNAL_PATTERN.test(resolvedPath)) return 'sensitive_path';
  if (KEYS_DIR_PATTERN.test(resolvedPath)) return 'sensitive_path';
  if (isSensitiveBasename(resolvedPath)) return 'sensitive_path';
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
  const cmpResolved = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  const cmpRoot = process.platform === 'win32' ? canonicalRoot.toLowerCase() : canonicalRoot;
  const cmpRootWithSep = process.platform === 'win32' ? rootWithSep.toLowerCase() : rootWithSep;
  if (cmpResolved !== cmpRoot && !cmpResolved.startsWith(cmpRootWithSep)) {
    throw new PathJailError(
      -32003,
      'path_traversal',
      `SECURITY_VIOLATION: path traversal blocked: ${JSON.stringify(inputPath)} escapes the workspace`
    );
  }

  if (
    isSensitiveBasename(resolvedLexical) ||
    KEYS_DIR_PATTERN.test(resolvedLexical) ||
    isSensitiveBasename(resolved) ||
    KEYS_DIR_PATTERN.test(resolved)
  ) {
    throw new PathJailError(
      -32003,
      'sensitive_path',
      `SECURITY_VIOLATION: access to a credential file is blocked: ${JSON.stringify(inputPath)}`
    );
  }
  if (VCS_INTERNAL_PATTERN.test(resolvedLexical) || VCS_INTERNAL_PATTERN.test(resolved)) {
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
  const idx = target.lastIndexOf('#');
  if (idx <= 0) return { path: target.trim() };
  const rawPath = target.slice(0, idx).trim();
  const tail = target.slice(idx + 1).trim();
  if (!tail || tail.includes('/') || tail.includes('\\') || !/^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(tail)) {
    return { path: target.trim() };
  }
  return { path: rawPath, symbol: tail };
}
