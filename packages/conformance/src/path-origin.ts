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
const SENSITIVE = /(^|[\\/])(\.env(\..*)?|\.git|id_rsa|id_ed25519|\.npmrc|\.pypirc|credentials\.json|secrets\.ya?ml)([\\/]|$)/i;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0:0:0:0:0:0:0:1']);

/** Strips a port and brackets, lowercasing the host for the allow-list. */
export function originHost(host: string): string {
  const raw = String(host ?? '').trim().toLowerCase();
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    return end === -1 ? raw : raw.slice(1, end);
  }
  return raw.split(':')[0];
}

export function evaluatePathVector(vector: PathVector): { allow: boolean; reason?: string; resolved?: string } {
  const candidate = String(vector.candidate ?? '').trim();
  if (!candidate) return { allow: false, reason: 'invalid_params' };
  const workspace = path.posix.normalize(String(vector.workspace));
  let resolved = path.posix.normalize(
    candidate.startsWith('/') ? candidate : path.posix.join(workspace, candidate)
  );
  for (const [link, target] of Object.entries(vector.symlinks ?? {})) {
    const normalizedLink = path.posix.normalize(link);
    if (resolved === normalizedLink || resolved.startsWith(normalizedLink + '/')) {
      resolved = path.posix.normalize(target + resolved.slice(normalizedLink.length));
    }
  }
  const inside = resolved === workspace || resolved.startsWith(workspace + '/');
  if (!inside) return { allow: false, reason: 'path_traversal', resolved };
  const relative = resolved.slice(workspace.length).replace(/^\//, '');
  if (SENSITIVE.test(relative)) return { allow: false, reason: 'sensitive_path', resolved };
  return { allow: true, resolved };
}

export function evaluateOriginVector(vector: OriginVector): { allow: boolean; reason?: string } {
  const hostAllowed = LOOPBACK_HOSTS.has(originHost(vector.host));
  if (!hostAllowed && !vector.tokenConfigured) return { allow: false, reason: 'host_not_allowed' };
  const origin = vector.origin;
  if (origin !== null && origin !== undefined) {
    if (origin === 'null') return { allow: false, reason: 'origin_not_allowed' };
    const allowlisted = (vector.allowedOrigins ?? []).includes(origin);
    let loopbackOrigin = false;
    try {
      const parsed = new URL(origin);
      loopbackOrigin = LOOPBACK_HOSTS.has(originHost(parsed.hostname)) && (parsed.protocol === 'http:' || parsed.protocol === 'https:');
    } catch {
      loopbackOrigin = false;
    }
    if (!allowlisted && !loopbackOrigin) return { allow: false, reason: 'origin_not_allowed' };
  }
  return { allow: true };
}
