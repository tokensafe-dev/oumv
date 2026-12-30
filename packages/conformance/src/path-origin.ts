/**
 * §7.2 reference algorithm for path jail and Host/Origin policy.
 *
 * The language-neutral golden vectors live in `fixtures/path-origin-vectors.json`;
 * every runtime implements the same decisions, and the `caseId` on each vector
 * names the conformance case that proves it end to end. This module is the
 * executable reference those vectors are checked against.
 */
import path from 'node:path';

export interface PathVector {
  id: string;
  workspace: string;
  candidate: string;
  symlinks?: Record<string, string>;
  expect: 'allow' | 'deny';
  reason?: string;
  resolved?: string;
  caseId?: string;
}

export interface OriginVector {
  id: string;
  host: string;
  origin: string | null;
  tokenConfigured?: boolean;
  allowedOrigins?: string[];
  expect: 'allow' | 'deny';
  reason?: string;
  caseId?: string;
}

/** Credential files no runtime reads or writes, even inside the workspace (§12). */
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

function isSensitiveRelative(relative: string): boolean {
  const normalized = relative.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = normalized.split('/').filter(Boolean).map((p) => p.toLowerCase());
  if (parts.includes('.git')) return true;
  for (let i = 0; i + 1 < parts.length; i += 1) {
    if (parts[i] === '.tokensafe' && parts[i + 1] === 'keys') return true;
  }
  const base = parts[parts.length - 1] ?? '';
  if (!base) return false;
  if (EXACT_SENSITIVE_NAMES.has(base)) return true;
  if (base === '.env' || base.startsWith('.env.')) return !ENV_ALLOWLIST.has(base);
  if (PRIVATE_KEY_PREFIXES.some((prefix) => base.startsWith(prefix))) return true;
  if (SENSITIVE_EXTENSIONS.some((ext) => base.endsWith(ext))) return true;
  return false;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0:0:0:0:0:0:0:1']);

function isLoopbackHost(rawHost: string): boolean {
  const host = rawHost.endsWith('.') ? rawHost.slice(0, -1) : rawHost;
  if (LOOPBACK_HOSTS.has(host) || host.endsWith('.localhost')) return true;
  const octets = host.split('.');
  if (octets.length === 4 && octets[0] === '127') {
    return octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255);
  }
  return false;
}

/** Strips a port and brackets, lowercasing the host for the allow-list. */
export function originHost(host: string): string {
  const raw = String(host ?? '').trim().toLowerCase();
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    return end === -1 ? raw : raw.slice(1, end);
  }
  const colon = raw.indexOf(':');
  if (colon !== -1 && raw.indexOf(':', colon + 1) === -1) return raw.slice(0, colon);
  return raw;
}

export function evaluatePathVector(vector: PathVector): { allow: boolean; reason?: string; resolved?: string } {
  const candidate = String(vector.candidate ?? '').trim();
  if (!candidate) return { allow: false, reason: 'invalid_params' };
  const workspace = path.posix.normalize(String(vector.workspace));
  let resolved = path.posix.normalize(
    candidate.startsWith('/') ? candidate : path.posix.join(workspace, candidate)
  );
  const symlinks = Object.entries(vector.symlinks ?? {}).map(
    ([link, target]) => [path.posix.normalize(link), target] as const
  );
  let changed = false;
  for (let hop = 0; hop < 16; hop += 1) {
    changed = false;
    for (const [normalizedLink, target] of symlinks) {
      if (resolved === normalizedLink || resolved.startsWith(normalizedLink + '/')) {
        const base = path.posix.isAbsolute(target)
          ? target
          : path.posix.join(path.posix.dirname(normalizedLink), target);
        resolved = path.posix.normalize(base + resolved.slice(normalizedLink.length));
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
  if (changed) return { allow: false, reason: 'path_traversal', resolved };
  const inside = resolved === workspace || resolved.startsWith(workspace + '/');
  if (!inside) return { allow: false, reason: 'path_traversal', resolved };
  const relative = resolved.slice(workspace.length).replace(/^\//, '');
  if (isSensitiveRelative(relative)) return { allow: false, reason: 'sensitive_path', resolved };
  return { allow: true, resolved };
}

export function evaluateOriginVector(vector: OriginVector): { allow: boolean; reason?: string } {
  const hostAllowed = isLoopbackHost(originHost(vector.host));
  if (!hostAllowed && !vector.tokenConfigured) return { allow: false, reason: 'host_not_allowed' };
  const origin = vector.origin;
  if (origin !== null && origin !== undefined) {
    if (origin === 'null') return { allow: false, reason: 'origin_not_allowed' };
    const allowlisted = (vector.allowedOrigins ?? []).includes(origin);
    let loopbackOrigin = false;
    try {
      const parsed = new URL(origin);
      loopbackOrigin = isLoopbackHost(originHost(parsed.hostname)) && (parsed.protocol === 'http:' || parsed.protocol === 'https:');
    } catch {
      loopbackOrigin = false;
    }
    if (!allowlisted && !loopbackOrigin) return { allow: false, reason: 'origin_not_allowed' };
  }
  return { allow: true };
}
