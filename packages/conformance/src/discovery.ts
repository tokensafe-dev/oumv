/**
 * Discovery-registry probe for the conformance runner (spec §9.2, revision v1.19).
 *
 * A discovery case does not assert a JSON-RPC answer: it asserts the per-workspace
 * registry file the runtime wrote at boot —
 * `~/.tokensafe/runtimes/<sha256(realpath(workspace))[:16]>.json`, mode 0600.
 * Because the artifact is a host file, the TS/Go/Python runners each implement
 * the same probe locally; that keeps the suite language-neutral without teaching
 * the JSON-RPC transport about the filesystem.
 */
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { DiscoveryCase } from './fixtures.js';

export interface DescriptorProbe {
  /** Absolute registry path the probe looked at ('' when the workspace is unresolvable). */
  path: string;
  /** Canonical workspace path used for the hash. */
  workspaceRoot?: string;
  exists: boolean;
  /** POSIX permission bits (0o600 expected); undefined on Windows or when unreadable. */
  mode?: number;
  json?: Record<string, unknown>;
  error?: string;
}

/** `~/.tokensafe/runtimes/<sha256(realpath(workspace))[:16]>.json` (spec §9.2). */
export function descriptorPath(workspace: string, home?: string): string {
  const canonical = realpathSync(workspace);
  const digest = createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16);
  const envHome = process.env.TOKENSAFE_HOME?.trim();
  const root = home || envHome || join(homedir(), '.tokensafe');
  return join(root, 'runtimes', `${digest}.json`);
}

/** Reads the registry without assuming it exists; never throws. */
export function readDescriptorFile(workspace: string, home?: string): DescriptorProbe {
  let path = '';
  let workspaceRoot = '';
  try {
    workspaceRoot = realpathSync(workspace);
    path = descriptorPath(workspace, home);
  } catch (err) {
    return { path, exists: false, error: `workspace is not resolvable: ${(err as Error).message}` };
  }
  try {
    const stat = statSync(path);
    const json = JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>;
    return { path, workspaceRoot, exists: true, mode: stat.mode & 0o777, json };
  } catch (err: any) {
    if (err?.code === 'ENOENT') return { path, workspaceRoot, exists: false };
    return { path, workspaceRoot, exists: true, error: err?.message ?? String(err) };
  }
}

function jsonPath(data: unknown, path: string): { found: boolean; value?: unknown } {
  let current: unknown = data;
  for (const segment of path.split('.')) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return { found: false };
      current = current[index];
      continue;
    }
    if (current === null || typeof current !== 'object') return { found: false };
    const record = current as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(record, segment)) return { found: false };
    current = record[segment];
  }
  return { found: true, value: current };
}

/** Endpoints compare scheme- and loopback-alias-insensitively (a WS certificate probes the same entry). */
function normalizeUrl(value: string): string {
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol === 'ws:') parsed.protocol = 'http:';
    else if (parsed.protocol === 'wss:') parsed.protocol = 'https:';
    if (parsed.hostname.toLowerCase() === 'localhost') parsed.hostname = '127.0.0.1';
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return value.trim().replace(/\/+$/, '');
  }
}

/**
 * Evaluates one discovery case. Returns '' on success, otherwise the failure
 * reason (the same wording shape the Go and Python probes produce).
 */
export function evaluateDescriptorCase(
  c: DiscoveryCase,
  probe: DescriptorProbe,
  profile: string,
  baseUrl?: string
): string {
  if (probe.error) return `descriptor ${probe.path || '(unresolved)'} is unreadable: ${probe.error}`;
  if (!probe.exists || !probe.json) return `descriptor ${probe.path} was not written`;
  const entry = probe.json[profile];
  if (!entry || typeof entry !== 'object') {
    return `descriptor has no ${profile} entry (spec §9.2)`;
  }
  const record = entry as Record<string, unknown>;
  for (const field of c.expectDescriptor.fields) {
    if (!jsonPath(record, field).found) {
      return `${profile} entry missing expected field ${JSON.stringify(field)}`;
    }
  }
  if (c.expectDescriptor.urlMatchesTransport) {
    if (typeof record.url !== 'string' || !record.url) {
      return `${profile} entry has no url`;
    }
    if (baseUrl && normalizeUrl(record.url) !== normalizeUrl(baseUrl)) {
      return `descriptor url ${JSON.stringify(record.url)} does not match the certified endpoint ${JSON.stringify(baseUrl)}`;
    }
  }
  if (c.expectDescriptor.workspaceRootMatches) {
    const root = probe.json.workspaceRoot;
    if (typeof root !== 'string' || root !== probe.workspaceRoot) {
      return `workspaceRoot ${JSON.stringify(root)} is not the canonical workspace ${JSON.stringify(probe.workspaceRoot)}`;
    }
  }
  if (c.expectDescriptor.mode && process.platform !== 'win32') {
    const want = Number.parseInt(c.expectDescriptor.mode, 8);
    if (probe.mode !== want) {
      return `descriptor mode must be ${c.expectDescriptor.mode}, got 0o${(probe.mode ?? 0).toString(8)}`;
    }
  }
  if (c.expectDescriptor.preservesProfile) {
    const other = probe.json[c.expectDescriptor.preservesProfile];
    if (!other || typeof other !== 'object') {
      return `writer did not preserve the ${c.expectDescriptor.preservesProfile} entry (read-modify-write)`;
    }
  }
  return '';
}
