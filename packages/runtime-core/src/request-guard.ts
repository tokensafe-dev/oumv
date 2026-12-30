import fs from 'node:fs';
import path from 'node:path';
import { getTokensafeHomeDir } from './fs-atomic.js';

export const OUMV_CORS_ALLOW_HEADERS =
  'Content-Type, Authorization, X-OUMV-Auth-Token, X-OUMV-Session-Token, X-OUMV-Bridge-Session, X-OUMV-Bridge-Token, Last-Event-ID';
export const CORS_ALLOW_HEADERS = 'Content-Type, Authorization, X-OUMV-Auth-Token, X-OUMV-Session-Token, Last-Event-ID';
export const CORS_ALLOW_METHODS = 'GET, POST, OPTIONS';

export interface OumvRequestGuardOptions {
  allowedOrigins?: string[];
  allowedHosts?: string[];
  /** @deprecated Unused; retained for option-type compatibility. */
  requireAuth?: boolean;
  env?: Record<string, string | undefined>;
}

export interface OumvGuardDecision {
  allowed: boolean;
  reason?: string;
  code?: 'origin_not_allowed' | 'host_not_allowed';
  corsOrigin?: string;
}

export interface OumvRequestGuard {
  check(req: { headers?: Record<string, string | string[] | undefined> }): OumvGuardDecision;
  corsHeaders(decision: OumvGuardDecision): Record<string, string>;
}

export interface OriginPolicyOptions {
  allowedOrigins?: readonly (string | undefined | null)[];
  allowedHosts?: readonly (string | undefined | null)[];
  token?: string;
  env?: Record<string, string | undefined>;
}

export type OriginVerdict =
  | { ok: true; origin?: string }
  | { ok: false; reason: 'origin_not_allowed' | 'host_not_allowed' };

export interface OriginPolicy {
  readonly allowedOrigins: ReadonlySet<string>;
  readonly allowedHosts: ReadonlySet<string>;
  check(
    rawOrigin: string | string[] | null | undefined,
    rawHost: string | string[] | null | undefined,
    rawSecFetchSite?: string | string[] | null
  ): OriginVerdict;
}

/** Split a comma-separated environment variable into trimmed, non-empty entries. */
export function parseList(value: string | undefined | null): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function headerValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string | undefined {
  if (!headers) return undefined;
  let raw = headers[name];
  if (raw === undefined) {
    const target = name.toLowerCase();
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === target) {
        raw = value;
        break;
      }
    }
  }
  if (raw === undefined) return undefined;
  return Array.isArray(raw) ? raw[0] : String(raw);
}

function firstValue(value: string | string[] | null | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined || raw === null) return undefined;
  return String(raw).trim();
}

function normalizeHostname(hostname: string): string {
  let out = hostname.trim().toLowerCase();
  if (out.startsWith('[') && out.endsWith(']')) out = out.slice(1, -1);
  if (out.endsWith('.')) out = out.slice(0, -1);
  return out;
}

/** True for `localhost`, `*.localhost`, `127.0.0.0/8`, `::1`, and `0:0:0:0:0:0:0:1`. */
export function isLoopbackHostname(hostname: string): boolean {
  const host = normalizeHostname(hostname);
  if (
    host === 'localhost' ||
    (host.endsWith('.localhost') &&
      host.length > '.localhost'.length &&
      !host.startsWith('.') &&
      !host.includes('..'))
  ) {
    return true;
  }
  if (host === '::1' || host === '0:0:0:0:0:0:0:1') return true;
  const octets = host.split('.');
  if (octets.length === 4 && octets[0] === '127') {
    return octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255);
  }
  return false;
}

/** Extract lowercased hostname (keeping `[...]` on bracketed IPv6) from a Host header. */
export function hostnameOf(host: string): string {
  const value = host.trim().toLowerCase();
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    return end === -1 ? value : value.slice(0, end + 1);
  }
  const colon = value.indexOf(':');
  if (colon !== -1 && value.indexOf(':', colon + 1) === -1) return value.slice(0, colon);
  return value;
}

function parseHostHeader(host: string): { hostname: string; host: string } | null {
  const trimmed = host.trim();
  if (!trimmed || /[\s\x00-\x1f\x7f/?#@\\]/.test(trimmed)) return null;
  try {
    const url = new URL(`http://${trimmed}`);
    if (
      url.username ||
      url.password ||
      (url.pathname !== '/' && url.pathname !== '') ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return { hostname: normalizeHostname(url.hostname), host: url.host.toLowerCase() };
  } catch {
    return null;
  }
}

function normalizeOrigin(origin: string): string | null {
  try {
    const trimmed = origin.trim();
    if (!trimmed || trimmed === '*' || trimmed.toLowerCase() === 'null') return null;
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    if (url.origin === 'null') return null;
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

function hostMatches(hostname: string, pattern: string): boolean {
  const entry = normalizeHostname(pattern);
  if (!entry) return false;
  if (entry.startsWith('.')) {
    const apex = entry.slice(1);
    return hostname === apex || hostname.endsWith(entry);
  }
  return hostname === entry;
}

/** Vite/browser cross-site & DNS-rebinding guard (`Sec-Fetch-Site` aware). */
export function createOumvRequestGuard(options: OumvRequestGuardOptions = {}): OumvRequestGuard {
  const env = options.env ?? (typeof process !== 'undefined' ? process.env : {});
  const allowedOrigins = new Set(
    [...(options.allowedOrigins ?? []), ...parseList(env.OUMV_ALLOWED_ORIGINS)]
      .map((origin) => normalizeOrigin(origin))
      .filter((origin): origin is string => Boolean(origin))
  );
  const allowedHosts = [...(options.allowedHosts ?? []), ...parseList(env.OUMV_ALLOWED_HOSTS)];

  const check: OumvRequestGuard['check'] = (req) => {
    const headers = req.headers;
    const hostHeader = headerValue(headers, 'host');
    const host = hostHeader !== undefined ? parseHostHeader(hostHeader) : null;
    if (hostHeader !== undefined && !host) {
      return { allowed: false, reason: 'malformed Host header', code: 'host_not_allowed' };
    }

    let corsOrigin: string | undefined;
    let originTrust: 'same' | 'loopback' | 'allowlist' = 'same';
    const originHeader = headerValue(headers, 'origin');
    if (originHeader !== undefined) {
      if (originHeader.trim().toLowerCase() === 'null') {
        return { allowed: false, reason: 'opaque Origin (null) is not allowed', code: 'origin_not_allowed' };
      }
      let url: URL;
      try {
        url = new URL(originHeader.trim());
      } catch {
        return { allowed: false, reason: 'malformed Origin header', code: 'origin_not_allowed' };
      }
      const origin = url.origin.toLowerCase();
      const isHttp = url.protocol === 'http:' || url.protocol === 'https:';
      if (!isHttp || url.username || url.password) {
        return { allowed: false, reason: `Origin ${originHeader.trim()} is not allowed`, code: 'origin_not_allowed' };
      }
      const sameOrigin = host !== null && url.host.toLowerCase() === host.host;
      if (!sameOrigin) {
        if (allowedOrigins.has(origin)) {
          corsOrigin = url.origin;
          originTrust = 'allowlist';
        } else if (isLoopbackHostname(url.hostname)) {
          corsOrigin = url.origin;
          originTrust = 'loopback';
        } else {
          return { allowed: false, reason: `Origin ${url.origin} is not allowed`, code: 'origin_not_allowed' };
        }
      }
    }

    if (
      originHeader !== undefined &&
      originTrust === 'loopback' &&
      (headerValue(headers, 'sec-fetch-site') || '').trim().toLowerCase() === 'cross-site'
    ) {
      return {
        allowed: false,
        reason: 'cross-site request from a loopback origin; add it to OUMV_ALLOWED_ORIGINS',
        code: 'origin_not_allowed',
      };
    }

    if (host) {
      const ok = isLoopbackHostname(host.hostname) || allowedHosts.some((entry) => hostMatches(host.hostname, entry));
      if (!ok) return { allowed: false, reason: `Host ${host.hostname} is not allowed`, code: 'host_not_allowed' };
    }

    return corsOrigin ? { allowed: true, corsOrigin } : { allowed: true };
  };

  const corsHeaders: OumvRequestGuard['corsHeaders'] = (decision): Record<string, string> => {
    if (!decision.allowed || !decision.corsOrigin) return {};
    return { 'Access-Control-Allow-Origin': decision.corsOrigin, Vary: 'Origin' };
  };

  return { check, corsHeaders };
}

export function oumvForbiddenBody(decision: OumvGuardDecision): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: null,
    error: {
      code: -32007,
      message: `PERMISSION_DENIED: ${decision.reason ?? 'cross-site request refused'}`,
      data: { reason: decision.code ?? 'origin_not_allowed' },
    },
  });
}

export function rejectOumvHttp(res: any, decision: OumvGuardDecision): void {
  const body = oumvForbiddenBody(decision);
  if (typeof res.writeHead === 'function') {
    res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  } else {
    res.statusCode = 403;
    res.setHeader?.('Content-Type', 'application/json');
  }
  res.end(body);
}

export function rejectOumvUpgrade(socket: { write(chunk: string): unknown; destroy(): void }): void {
  try {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  } catch {
    // Ignore errors on half-closed sockets.
  }
  socket.destroy();
}

function originAccepted(
  origin: string,
  allowed: ReadonlySet<string>
): { ok: true; origin: string; trust: 'loopback' | 'allowlist' } | { ok: false } {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return { ok: false };
  if (allowed.has(normalized)) return { ok: true, origin: normalized, trust: 'allowlist' };
  try {
    const url = new URL(normalized);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false };
    if (isLoopbackHostname(url.hostname)) {
      return { ok: true, origin: url.origin.toLowerCase(), trust: 'loopback' };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

function hostAccepted(host: string, allowed: ReadonlySet<string>): boolean {
  const parsed = parseHostHeader(host);
  if (!parsed) return false;
  if (isLoopbackHostname(parsed.hostname)) return true;
  if (allowed.has(parsed.host) || allowed.has(host.trim().toLowerCase())) return true;
  for (const pattern of allowed) {
    if (hostMatches(parsed.hostname, pattern)) return true;
  }
  return false;
}

/** Backend HTTP/Fetch origin & DNS-rebinding policy (§7.2, host-checked unless token is configured). */
export function createOriginPolicy(options: OriginPolicyOptions = {}): OriginPolicy {
  const env = options.env ?? process.env;
  const allowedOrigins = new Set<string>();
  for (const entry of [...(options.allowedOrigins ?? []), ...parseList(env.OUMV_ALLOWED_ORIGINS)]) {
    if (typeof entry !== 'string') continue;
    const normalized = normalizeOrigin(entry);
    if (normalized) allowedOrigins.add(normalized);
  }
  const allowedHosts = new Set<string>();
  for (const entry of [...(options.allowedHosts ?? []), ...parseList(env.OUMV_ALLOWED_HOSTS)]) {
    if (typeof entry !== 'string') continue;
    const raw = entry.trim().toLowerCase();
    if (!raw || raw === '*') continue;
    if (raw.startsWith('.')) {
      allowedHosts.add(raw);
    } else {
      const parsed = parseHostHeader(raw);
      allowedHosts.add(parsed ? parsed.host : raw);
    }
  }
  const tokenConfigured = Boolean(options.token);

  return {
    allowedOrigins,
    allowedHosts,
    check(rawOrigin, rawHost, rawSecFetchSite) {
      const origin = firstValue(rawOrigin);
      let normalizedOrigin: string | undefined;
      let originTrust: 'same' | 'loopback' | 'allowlist' = 'same';
      if (origin !== undefined) {
        const verdict = originAccepted(origin, allowedOrigins);
        if (!verdict.ok) {
          return { ok: false, reason: 'origin_not_allowed' };
        }
        normalizedOrigin = verdict.origin;
        originTrust = verdict.trust;
      }
      const secFetchSite = firstValue(rawSecFetchSite)?.toLowerCase();
      if (origin !== undefined && originTrust === 'loopback' && secFetchSite === 'cross-site') {
        return { ok: false, reason: 'origin_not_allowed' };
      }
      if (!tokenConfigured) {
        const host = firstValue(rawHost);
        if (host === undefined || host === '' || !hostAccepted(host, allowedHosts)) {
          return { ok: false, reason: 'host_not_allowed' };
        }
      }
      return normalizedOrigin === undefined ? { ok: true } : { ok: true, origin: normalizedOrigin };
    },
  };
}

export function checkFetchRequest(policy: OriginPolicy, request: Request): OriginVerdict {
  let host = request.headers.get('host');
  if (host === null) {
    try {
      host = new URL(request.url).host;
    } catch {
      host = null;
    }
  }
  return policy.check(request.headers.get('origin'), host, request.headers.get('sec-fetch-site'));
}

export function corsHeadersFor(verdict: OriginVerdict): Record<string, string> {
  if (!verdict.ok || !verdict.origin) return {};
  const normalized = normalizeOrigin(verdict.origin);
  if (!normalized) return {};
  return {
    'Access-Control-Allow-Origin': normalized,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
    'Access-Control-Allow-Methods': CORS_ALLOW_METHODS,
  };
}

export function refusalMessage(verdict: OriginVerdict): string {
  if (verdict.ok) return '';
  return verdict.reason === 'origin_not_allowed'
    ? 'PERMISSION_DENIED: request Origin is not allowed (loopback or OUMV_ALLOWED_ORIGINS)'
    : 'PERMISSION_DENIED: request Host is not allowed (loopback or OUMV_ALLOWED_HOSTS, or configure an auth token)';
}

// --- Deployment environment gate & §14.3 build allowlist ---

const PRODUCTION_NAMES = new Set(['production', 'prod', 'staging', 'stage']);
const DEVELOPMENT_NAMES = new Set(['development', 'dev', 'test', 'local', 'localhost']);
const DEFAULT_BUILD_ALLOWLIST = ['true', 'false'];

export function isProductionDeployment(env: NodeJS.ProcessEnv = process.env): boolean {
  for (const name of ['NODE_ENV', 'APP_ENV', 'ENVIRONMENT']) {
    const value = String(env[name] ?? '').trim().toLowerCase();
    if (value && PRODUCTION_NAMES.has(value)) return true;
  }
  return false;
}

export function isDevelopmentDeployment(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isProductionDeployment(env)) return false;
  let tierSet = false;
  for (const name of ['NODE_ENV', 'APP_ENV', 'ENVIRONMENT']) {
    const value = String(env[name] ?? '').trim().toLowerCase();
    if (!value) continue;
    tierSet = true;
    if (DEVELOPMENT_NAMES.has(value)) return true;
  }
  if (tierSet) return false;
  return /^(1|true|yes|on)$/i.test(String(env.TOKENSAFE_OUMV_AUTOMOUNT ?? '').trim());
}

export function oumvDeploymentAllowed(token: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (/^(0|false|no|off)$/i.test(String(env.TOKENSAFE_OUMV_ENABLED ?? '').trim())) return false;
  if (String(token ?? '').trim()) return true;
  return isDevelopmentDeployment(env);
}

export function repoBuildPolicyAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = String(env.TOKENSAFE_OUMV_ALLOW_REPO_BUILD ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

function userPolicyPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getTokensafeHomeDir(env), 'oumv.json');
}

function readPolicyAllowlist(filePath: string): string[] {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const policy = JSON.parse(raw) as { build?: { allowlist?: unknown } };
    if (Array.isArray(policy?.build?.allowlist)) {
      return policy.build.allowlist.filter((entry): entry is string => typeof entry === 'string');
    }
  } catch {
    // Missing or unreadable policy file.
  }
  return [];
}

export function buildAllowlist(
  workspaceDir: string,
  configured: string[] = [],
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const entries = [...DEFAULT_BUILD_ALLOWLIST, ...configured];
  entries.push(...String(env.TOKENSAFE_OUMV_BUILD_ALLOWLIST ?? '').split(','));
  entries.push(...readPolicyAllowlist(userPolicyPath(env)));
  if (repoBuildPolicyAllowed(env)) {
    entries.push(...readPolicyAllowlist(path.join(workspaceDir, '.tokensafe', 'oumv.json')));
  }
  return [...new Set(entries.map((entry) => entry.trim()).filter(Boolean))];
}

export function buildCommandAllowed(
  command: string,
  workspaceDir: string,
  configured: string[] = [],
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return buildAllowlist(workspaceDir, configured, env).includes(String(command ?? '').trim());
}

export interface ProjectBuildCommand {
  command: string;
  argv?: string[];
  source: 'policy' | 'project';
}

export function tokenizeCommand(command: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let hasToken = false;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (escaped) {
      if (inDouble && ch !== '$' && ch !== '`' && ch !== '"' && ch !== '\\' && ch !== '\n') {
        current += '\\' + ch;
      } else if (!(inDouble && ch === '\n')) {
        current += ch;
      }
      escaped = false;
      hasToken = true;
      continue;
    }
    if (!inSingle && ch === '\\') {
      escaped = true;
      hasToken = true;
      continue;
    }
    if (!inDouble && ch === "'") {
      inSingle = !inSingle;
      hasToken = true;
      continue;
    }
    if (!inSingle && ch === '"') {
      inDouble = !inDouble;
      hasToken = true;
      continue;
    }
    if (!inSingle && !inDouble && /\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (inSingle || inDouble || escaped) {
    throw new Error('Unterminated quote or escape in build command');
  }
  if (hasToken) tokens.push(current);
  return tokens;
}

function packageManager(workspaceDir: string): string {
  for (const [marker, manager] of [
    ['bun.lock', 'bun'],
    ['bun.lockb', 'bun'],
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
  ] as const) {
    if (fs.existsSync(path.join(workspaceDir, marker))) return manager;
  }
  return 'npm';
}

function shellJoin(argv: string[]): string {
  return argv
    .map((arg) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`))
    .join(' ');
}

function readDeclaredPolicyBuild(filePath: string): ProjectBuildCommand | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const policy = JSON.parse(raw) as {
      commands?: { build?: unknown };
      build?: { command?: unknown };
    };
    const declared = policy?.commands?.build ?? policy?.build?.command;
    if (Array.isArray(declared)) {
      const argv = declared.map(String).filter((item) => item.trim());
      if (argv.length) return { command: shellJoin(argv), argv, source: 'policy' };
    }
    if (typeof declared === 'string' && declared.trim()) {
      const cmd = declared.trim();
      return { command: cmd, argv: tokenizeCommand(cmd), source: 'policy' };
    }
  } catch {
    // Missing or unreadable policy file.
  }
  return null;
}

export function projectBuildCommand(
  workspaceDir: string,
  env: NodeJS.ProcessEnv = process.env
): ProjectBuildCommand | null {
  const userCmd = readDeclaredPolicyBuild(userPolicyPath(env));
  if (userCmd) return userCmd;
  if (repoBuildPolicyAllowed(env)) {
    const repoCmd = readDeclaredPolicyBuild(path.join(workspaceDir, '.tokensafe', 'oumv.json'));
    if (repoCmd) return repoCmd;
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(workspaceDir, 'package.json'), 'utf-8')) as {
      scripts?: Record<string, unknown>;
    };
    if (typeof pkg?.scripts?.build === 'string' && String(pkg.scripts.build).trim()) {
      const argv = [packageManager(workspaceDir), 'run', 'build'];
      return { command: shellJoin(argv), argv, source: 'project' };
    }
  } catch {
    // Missing or unreadable package.json.
  }
  return null;
}
