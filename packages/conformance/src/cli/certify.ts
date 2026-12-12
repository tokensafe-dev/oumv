#!/usr/bin/env node
/**
 * `oumv-certify` — runs the language-neutral OUMV fixtures against a live
 * runtime over HTTP, WebSocket or stdio and writes a certification report that
 * conforms to `schemas/conformance-report.json` (spec §10.3).
 *
 *   oumv-certify --url http://127.0.0.1:8080/__oumv/rpc --adapter go-gin \
 *                --framework gin --token <token> --markers @markers.json
 *   oumv-certify --stdio "python -m app.oumv_stdio" --adapter python-fastapi
 *   oumv-certify --ws ws://127.0.0.1:5173/__oumv/rpc --adapter tokensafe-ui-react
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  defaultMarkers,
  loadFixtures,
  runFixtureSuite,
  runProductionSuite,
  type CaseMarkers,
  type PushEventSource,
  type RpcTransport,
} from '../fixtures.js';
import { httpTransport, sseEventSource, stdioTransport, wsTransport } from '../transports.js';

export interface CertifyOptions {
  adapter: string;
  framework?: string;
  profile?: string;
  url?: string;
  ws?: string;
  stdio?: string;
  /** SSE events endpoint: requests stay on `--url`, push cases run over SSE. */
  sse?: string;
  token?: string;
  fixtures?: string;
  markers?: Partial<CaseMarkers>;
  report?: string;
  minLevel: number;
  timeoutMs?: number;
  quiet?: boolean;
  /** Target was started with auth enabled: run the fixture file's auth cases. */
  auth?: boolean;
  /** A live page is attached through the browser bridge: run the `browserCases`. */
  browser?: boolean;
  /** Target runs with `permissions.query: false`: run the `policyCases`. */
  policy?: boolean;
  timeoutCases?: boolean;
  /** Run the production gate family (fixtures 28): the ACKed target is --url. */
  production?: boolean;
  /** Only the production gate, written as its own certificate. */
  productionOnly?: boolean;
  /** The production endpoint started without an acknowledgement. */
  lockedUrl?: string;
  /** Target enforces the §2.2 Host/Origin guard: run the `crossSiteCases`. */
  crossSite?: boolean;
  /** Target reads the `If-Match` lease (§4.3): also run the `leaseCases`. */
  ifMatchLease?: boolean;
  /**
   * Workspace whose `~/.tokensafe/runtimes/<hash>.json` the `discoveryCases`
   * assert (spec §9.2). Supplied by server certificates; stdio sidecars omit it
   * and the family is dropped from their report.
   */
  discoveryWorkspace?: string;
  /** Registry home override (default `$TOKENSAFE_HOME` or `~/.tokensafe`). */
  discoveryHome?: string;
  /**
   * Launch command for the `crashCases` (spec §4.3): the certifier spawns this
   * runtime, sends a mutation, SIGKILLs it mid-write and reads the workspace back.
   */
  crashCommand?: string;
  /** Workspace the crash probe writes into and inspects. */
  crashWorkspace?: string;
  /** How long to wait for the launched runtime's handshake (default 10s). */
  crashReadinessMs?: number;
}

export function parseCertifyArgs(argv: string[]): CertifyOptions {
  const options: CertifyOptions = { adapter: '', minLevel: 1 };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      const value = argv[++i];
      if (value === undefined) throw new Error(`missing value for ${arg}`);
      return value;
    };
    switch (arg) {
      case '--adapter':
        options.adapter = next();
        break;
      case '--framework':
        options.framework = next();
        break;
      case '--profile':
        options.profile = next();
        break;
      case '--url':
        options.url = next();
        break;
      case '--ws':
        options.ws = next();
        break;
      case '--stdio':
        options.stdio = next();
        break;
      case '--sse':
        options.sse = next();
        break;
      case '--token':
        options.token = next();
        break;
      case '--auth':
        options.auth = true;
        break;
      case '--browser':
        options.browser = true;
        break;
      case '--policy':
        options.policy = true;
        break;
      case '--timeout-cases':
        options.timeoutCases = true;
        break;
      case '--production':
        options.production = true;
        break;
      case '--production-only':
        options.productionOnly = true;
        break;
      case '--locked-url':
        options.lockedUrl = next();
        break;
      case '--cross-site':
        options.crossSite = true;
        break;
      case '--if-match-lease':
        options.ifMatchLease = true;
        break;
      case '--discovery-workspace':
        options.discoveryWorkspace = next();
        break;
      case '--discovery-home':
        options.discoveryHome = next();
        break;
      case '--crash-command':
        options.crashCommand = next();
        break;
      case '--crash-workspace':
        options.crashWorkspace = next();
        break;
      case '--crash-readiness-ms': {
        const raw = next();
        const readiness = Number(raw);
        if (!/^\d+$/.test(raw) || readiness <= 0) {
          throw new Error(`--crash-readiness-ms must be a positive integer (got ${JSON.stringify(raw)})`);
        }
        options.crashReadinessMs = readiness;
        break;
      }
      case '--fixtures':
        options.fixtures = next();
        break;
      case '--report':
        options.report = next();
        break;
      case '--min-level': {
        const raw = next();
        const level = Number(raw);
        if (!/^\d+$/.test(raw) || level < 0 || level > 3) {
          throw new Error(`--min-level must be 0, 1, 2 or 3 (got ${JSON.stringify(raw)})`);
        }
        options.minLevel = level;
        break;
      }
      case '--timeout': {
        const raw = next();
        const timeoutMs = Number(raw);
        if (!/^\d+$/.test(raw) || timeoutMs <= 0) {
          throw new Error(`--timeout must be a positive integer of milliseconds (got ${JSON.stringify(raw)})`);
        }
        options.timeoutMs = timeoutMs;
        break;
      }
      case '--markers': {
        const raw = next();
        const json = raw.startsWith('@') ? readFileSync(raw.slice(1), 'utf-8') : raw;
        try {
          options.markers = JSON.parse(json);
        } catch (err: any) {
          throw new Error(`--markers must be JSON or @file.json: ${err.message}`);
        }
        break;
      }
      case '--quiet':
        options.quiet = true;
        break;
      case '--help':
      case '-h':
        throw new HelpRequested();
      default:
        throw new Error(`unknown argument ${arg}`);
    }
  }
  if (!options.adapter) throw new Error('--adapter is required');
  if ([options.url, options.ws, options.stdio].filter(Boolean).length !== 1) {
    throw new Error('exactly one of --url, --ws or --stdio is required');
  }
  if (options.sse && !options.url) {
    throw new Error('--sse runs the push cases alongside HTTP requests; it needs --url');
  }
  if ((options.production || options.productionOnly) && !options.lockedUrl) {
    throw new Error('--production/--production-only needs --locked-url <url> (the endpoint without an acknowledgement)');
  }
  if (Boolean(options.crashCommand) !== Boolean(options.crashWorkspace)) {
    throw new Error('--crash-command and --crash-workspace go together');
  }
  if (options.crashCommand && !options.url) {
    throw new Error('--crash-command probes the launched runtime over HTTP; pass --url <endpoint>');
  }
  if (options.lockedUrl && !options.url) {
    throw new Error('--locked-url probes an HTTP endpoint; certify the acknowledged target with --url');
  }
  return options;
}

export class HelpRequested extends Error {}

function resolveFixturesPath(explicit?: string): string {
  if (explicit) {
    const path = resolve(explicit);
    if (!existsSync(path)) throw new Error(`fixtures not found: ${path}`);
    return path;
  }
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth++) {
    const candidate = join(dir, 'fixtures', 'conformance-cases.json');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error('fixtures/conformance-cases.json not found; pass --fixtures <path>');
}

function buildTransport(options: CertifyOptions): RpcTransport {
  const targets = [options.url, options.ws, options.stdio].filter(Boolean);
  if (targets.length !== 1) {
    throw new Error('exactly one of --url, --ws or --stdio is required');
  }
  if (options.url) {
    return httpTransport({ url: options.url, token: options.token, timeoutMs: options.timeoutMs });
  }
  if (options.ws) {
    return wsTransport({ url: options.ws, token: options.token, timeoutMs: options.timeoutMs });
  }
  const [command, ...args] = splitCommand(String(options.stdio));
  if (!command) {
    throw new Error('--stdio requires a non-empty command (got a blank value)');
  }
  return stdioTransport({ command, args, timeoutMs: options.timeoutMs ?? 30_000 });
}

/** Splits the crash launch command into `{command, args}` (same quoting as --stdio). */
function splitCrashCommand(command: string): { command: string; args?: string[] } {
  const [binary, ...args] = splitCommand(command);
  if (!binary) throw new Error('--crash-command requires a non-empty command');
  return { command: binary, ...(args.length ? { args } : {}) };
}

function splitCommand(command: string): string[] {
  // Shell-less split with single/double quote support; keeps `--stdio` portable.
  const parts: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (const char of command.trim()) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (/\s/.test(char)) {
      if (current) {
        parts.push(current);
        current = '';
      }
      continue;
    }
    current += char;
  }
  if (current) parts.push(current);
  return parts;
}

const HELP = `oumv-certify — OUMV conformance certification (spec §10)

Usage:
  oumv-certify --adapter <id> (--url <http> | --ws <url> | --stdio <cmd>) [options]
  oumv-certify --adapter <id> --url <http> --sse <events-url>   # certifies the SSE binding

Options:
  --framework <name>    framework reported in the report (gin, fastapi, react, ...)
  --profile <name>      frontend | backend (recorded in environment)
  --token <token>       X-OUMV-Auth-Token / Bearer token
  --auth                target requires a token: also run the auth refusal cases
  --browser             a live page is attached: also run the browserCases
  --policy              target runs with permissions.query=false: also run the policyCases
  --timeout-cases       target has a slow allowlisted build: also run timeoutCases
  --production          target runs in production: run the productionCases gate
  --production-only     write only the production gate certificate
  --locked-url <url>    production endpoint WITHOUT an acknowledgement (must refuse)
  --cross-site          target enforces the Host/Origin guard: also run the crossSiteCases
  --if-match-lease      target reads the If-Match lease: also run the leaseCases
  --discovery-workspace <dir>  assert the §9.2 registry entry for this workspace
  --discovery-home <dir>       registry home override (default ~/.tokensafe)
  --crash-command <cmd>        launch the runtime for the crashCases (kill-during-write)
  --crash-workspace <dir>      workspace the crash probe mutates and reads back
  --crash-readiness-ms <ms>    how long to wait for the launched runtime (default 10000)
  --sse <url>           SSE events endpoint; push cases run over it, requests stay on --url
  --fixtures <path>     fixture file (default: fixtures/conformance-cases.json)
  --markers <json|@f>   marker overrides: fixtureFile, editTarget, l2Target, ...
  --report <path>       report output (default: certification/<adapter>.json)
  --min-level <n>       required attained level (default: 1)
  --timeout <ms>        per-request timeout
  --quiet               only print the final summary

Exit code 0 only when every case passed, no applicable family is in notRun and
attainedLevel >= --min-level.`;

export async function certify(options: CertifyOptions): Promise<number> {
  const fixturesPath = resolveFixturesPath(options.fixtures);
  const spec = loadFixtures(fixturesPath);
  const markers = defaultMarkers(options.markers);
  const transport = buildTransport(options);
  // `--sse` certifies the SSE binding: requests stay on HTTP, push cases use the
  // event stream. `--ws` uses the same socket for both.
  const push: PushEventSource | undefined = options.sse
    ? sseEventSource({ url: options.sse, token: options.token, timeoutMs: options.timeoutMs })
    : options.ws
      ? (transport as unknown as PushEventSource)
      : undefined;

  try {
    await push?.start?.();
    if (options.productionOnly) {
      const report = await runProductionSuite(transport, spec, {
        adapterName: options.adapter,
        framework: options.framework,
        lockedUrl: String(options.lockedUrl),
        environment: {
          transport: transport.name,
          production: 'gate',
          ...(options.profile ? { profile: options.profile } : {}),
          node: process.version,
        },
      });
      const reportPath = resolve(
        options.report ?? join('certification', `${options.adapter.replace(/[/\\]/g, '-')}.json`)
      );
      mkdirSync(dirname(reportPath), { recursive: true });
      writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf-8');
      console.log(
        `\n${options.adapter}: production gate ${report.passed}/${report.total} passed` +
          (report.failed ? ` · ${report.failed} failed` : '') +
          `\nreport: ${reportPath}`
      );
      if (report.failed > 0) return 1;
      return 0;
    }
    if (!options.quiet) {
      console.log(`▸ ${options.adapter} · ${transport.name} · fixtures v${spec.fixtureVersion} (${fixturesPath})`);
    }

    // Handshake first: capability cases run only for claims the runtime makes,
    // and a claim without evidence is exactly what this tool exists to prevent.
    // §5.2: a handshake without protocolVersion is -32602, so name the version.
    const handshake = await transport.request({
      jsonrpc: '2.0',
      id: 'certify-handshake',
      method: 'oumv/handshake',
      params: { protocolVersion: spec.protocolVersion },
    });
    const handshakeResult = handshake.result as Record<string, unknown> | undefined;
    const capabilities = handshakeResult?.capabilities as Record<string, unknown> | undefined;
    if (handshake.error || !capabilities) {
      console.error(
        `✗ handshake failed: ${
          handshake.error ? `${handshake.error.code} ${handshake.error.message}` : 'no capabilities in result'
        }`
      );
      return 2;
    }

    // Wire 1.11.0: the version probe is a metered call, so it carries the session
    // the handshake just issued — a runtime that requires sessions refuses it otherwise.
    const sessionId = typeof handshakeResult?.sessionId === 'string' ? handshakeResult.sessionId : undefined;
    if (!markers.editVersion) {
      const probe = await transport.request({
        jsonrpc: '2.0',
        id: 'certify-get-source',
        method: 'oumv/getSource',
        params: { path: markers.editTarget, ...(sessionId ? { sessionId } : {}) },
      });
      const version = (probe.result as Record<string, unknown> | undefined)?.version;
      if (probe.error || typeof version !== 'string' || !version.startsWith('sha256:')) {
        console.error(
          `✗ cannot derive ${markers.editTarget} OCC version via oumv/getSource: ${
            probe.error ? `${probe.error.code} ${probe.error.message}` : 'no version in result'
          }`
        );
        return 2;
      }
      markers.editVersion = version;
    }

    const report = await runFixtureSuite(transport, spec, markers, {
      adapterName: options.adapter,
      framework: options.framework,
      negotiatedVersion: String((handshake.result as Record<string, unknown> | undefined)?.protocolVersion ?? ''),
      environment: {
        transport: options.sse ? 'sse' : transport.name,
        ...(options.profile ? { profile: options.profile } : {}),
        ...(options.auth ? { auth: 'required' } : {}),
        ...(options.browser ? { browser: 'attached' } : {}),
        ...(options.policy ? { policy: 'query_disabled' } : {}),
        ...(options.discoveryWorkspace ? { discovery: 'registry' } : {}),
        node: process.version,
      },
      capabilities,
      profile: options.profile,
      auth: options.auth,
      browser: options.browser,
      policy: options.policy,
      timeoutCases: options.timeoutCases,
      ...(options.production && options.lockedUrl ? { production: { lockedUrl: options.lockedUrl } } : {}),
      crossSite: options.crossSite,
      lease: options.ifMatchLease,
      ...(options.discoveryWorkspace
        ? {
            discovery: {
              workspace: options.discoveryWorkspace,
              ...(options.discoveryHome ? { home: options.discoveryHome } : {}),
              ...(options.url ? { baseUrl: options.url } : {}),
              ...(options.ws ? { baseUrl: options.ws } : {}),
            },
          }
        : {}),
      ...(options.crashCommand && options.crashWorkspace && options.url
        ? {
            crash: {
              ...splitCrashCommand(options.crashCommand),
              workspace: options.crashWorkspace,
              url: options.url,
              token: options.token,
              readinessMs: options.crashReadinessMs,
            },
          }
        : {}),
      push,
      pushTimeoutMs: options.timeoutMs,
      onCase: options.quiet
        ? undefined
        : (result) => {
            const mark = result.status === 'passed' ? '✓' : '✗';
            console.log(`  ${mark} L${result.level} ${result.id}${result.error ? ` — ${result.error}` : ''}`);
          },
    });

    const reportPath = resolve(
      options.report ?? join('certification', `${options.adapter.replace(/[/\\]/g, '-')}.json`)
    );
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf-8');

    console.log(
      `\n${options.adapter}: level ${report.attainedLevel} · ${report.passed}/${report.total} passed` +
        (report.failed ? ` · ${report.failed} failed` : '') +
        `\nreport: ${reportPath}`
    );

    if (report.failed > 0) return 1;
    // §10.3: a family that was applicable and never ran makes the report incomplete.
    if (report.notRun && report.notRun.length > 0) {
      for (const entry of report.notRun) console.error(`family ${entry.family} did not run: ${entry.reason}`);
      return 1;
    }
    if (report.attainedLevel < options.minLevel) {
      console.error(`attained level ${report.attainedLevel} is below --min-level ${options.minLevel}`);
      return 1;
    }
    return 0;
  } finally {
    await push?.close?.();
    await transport.close?.();
  }
}

async function main(): Promise<void> {
  try {
    const options = parseCertifyArgs(process.argv.slice(2));
    process.exitCode = await certify(options);
  } catch (err: any) {
    if (err instanceof HelpRequested) {
      console.log(HELP);
      return;
    }
    console.error(`✗ ${err.message}`);
    process.exitCode = 2;
  }
}

/** True when this module is the executed entry point (also through a bin symlink). */
function isMain(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  void main();
}
