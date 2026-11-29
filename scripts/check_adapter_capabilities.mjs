#!/usr/bin/env node
/**
 * CI gate: every capability an adapter manifest advertises must be backed by a
 * fixture case at (or below) the declared conformance level.
 *
 * `adapters/*.json` describe intent; `fixtures/conformance-cases.json` is the
 * evidence. Advertising `observe.traces` at level 3 without the L4 traces case —
 * or with it listed at a lower level — fails the build.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const ADAPTERS_DIR = join(ROOT, 'adapters');
const FIXTURES = join(ROOT, 'fixtures', 'conformance-cases.json');

/** Capability name → the fixture case that proves it. */
const CAPABILITY_CASES = {
  'observe.pulse': 'observe-l0-returns-pulse',
  'observe.surface': 'observe-l1-returns-surface',
  'observe.contract': 'observe-l2-returns-targeted-contract',
  'observe.source': 'observe-l3-returns-source-and-occ-version',
  'observe.traces': 'observe-l4-returns-recorded-traces',
  'understand.impact': 'understand-impact-resolves-target',
  'understand.causality': 'understand-causality-after-execution',
  'mutate.source': 'apply-edit-returns-real-occ-version',
  'mutate.multiFile': 'apply-edit-batch-applies-all',
  'verify.behavior': 'verify-returns-status-timings-and-scope',
  'verify.sandboxRollback': 'verify-sandbox-rolls-back',
  'verify.build': 'build-returns-status-and-diagnostics',
  'sessions.ttlSeconds': 'expired-session-is-rejected',
  'sessions.cancel': 'cancel-unknown-request-id-is-not-an-error',
  'sessions.idempotency': 'apply-edit-idempotency-key-replays',
  // Wire 1.8.0 (§3.2): the per-session limit is negotiated at handshake and the
  // refusal is -32012 with data.retryAfterMs.
  'sessions.rateLimit': 'rate-limited-answers-retry-after',
  'mutate.preview': 'preview-edit-does-not-write',
  // Spec §4.3 (revision v1.15): single-edit applyEdit carries an inline verify probe.
  'mutate.inlineVerify': 'apply-edit-inline-verify',
  'index.symbols': 'index-returns-ranked-matches',
  'observeQuery.readOnly': 'query-read-only-select-answers-columns-rows',
  // Spec §8.5 (revision v1.11): the read-only deployment shape, proven by the
  // capability case that asserts -32601 for the writing methods on such a runtime.
  'deployment.read_only': 'read-only-handshake-declares',
  // Spec §7.4 (revision v1.12): the browser bridge, proven by the gated
  // browserCases family (run only with a page attached).
  'mutate.ephemeralDispatch': 'browser-verify-dispatches-a-dom-action',
  'verify.surfaceDiff': 'browser-verify-dispatches-a-dom-action',
};

/**
 * Manifest identity -> the `adapterName` its certificate carries. A report is
 * evidence only for the adapter it names; the mapping is explicit so a renamed
 * adapter cannot silently borrow another one's certificate.
 */
const REPORT_ADAPTERS = {
  'backend/stdhttp': ['go-stdhttp'],
  'backend/gin': ['go-gin'],
  'backend/chi': ['go-chi'],
  'backend/express': ['node-express'],
  'backend/fastify': ['node-fastify'],
  'backend/next': ['next-app-router', 'next-app-router-browser'],
  'backend/elysia': ['bun-elysia'],
  'backend/aspnetcore': ['dotnet-aspnetcore'],
  'backend/fastapi': ['python-fastapi'],
  'backend/starlette': ['python-starlette'],
  'backend/flask': ['python-flask'],
  'backend/django': ['python-django'],
  'backend/java-spring': ['java-spring'],
  'backend/php-laravel': ['php-laravel'],
  'frontend/react': ['frontend/react'],
  'frontend/vue': ['frontend/vue'],
  'frontend/solid': ['frontend/solid'],
  'frontend/angular': ['frontend/angular'],
};

/** Every *.json under a directory, recursively (top-level + transports/ + browser/). */
function readReports(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...readReports(full));
    } else if (entry.endsWith('.json')) {
      try {
        const report = JSON.parse(readFileSync(full, 'utf-8'));
        if (typeof report.adapterName === 'string' && Array.isArray(report.cases)) out.push(report);
      } catch {
        // not a report
      }
    }
  }
  return out;
}

/**
 * Known-unproven claims: a manifest may claim a capability whose proof case lives
 * in a certificate this repository does not produce yet (a read-only run, a browser
 * run). Each entry names the reason; the gate reports them as debt and fails if a
 * claim is added without evidence or if an entry becomes proven (then drop it).
 */
const BASELINE_PATH = join(ROOT, 'scripts', 'claim-evidence-baseline.json');
const KNOWN_UNPROVEN = new Set(
  JSON.parse(readFileSync(BASELINE_PATH, 'utf-8')).entries.map((e) => `${e.adapter}:${e.capability}`)
);
const unproven = [];

const fixtures = JSON.parse(readFileSync(FIXTURES, 'utf-8'));
const casesById = new Map(
  [
    ...fixtures.cases,
    ...(fixtures.capabilityCases ?? []),
    ...(fixtures.sessionCases ?? []),
    ...(fixtures.browserCases ?? []),
  ].map((c) => [c.id, c])
);

const problems = [];
let checked = 0;

for (const file of readdirSync(ADAPTERS_DIR).filter((f) => f.endsWith('.json')).sort()) {
  const manifest = JSON.parse(readFileSync(join(ADAPTERS_DIR, file), 'utf-8'));
  for (const capability of manifest.capabilities ?? []) {
    const caseId = CAPABILITY_CASES[capability.name];
    if (!caseId) {
      problems.push(`${file}: capability ${capability.name} has no fixture mapping (extend CAPABILITY_CASES)`);
      continue;
    }
    const testCase = casesById.get(caseId);
    if (!testCase) {
      problems.push(`${file}: capability ${capability.name} maps to missing case ${caseId}`);
      continue;
    }
    const declared = capability.conformanceLevel;
    // A conservative claim (declared below the case level) is allowed; claiming
    // more than the case proves is the failure this gate exists for.
    if (typeof declared === 'number' && declared > testCase.level) {
      problems.push(
        `${file}: capability ${capability.name} claims level ${declared} but its case ${caseId} is level ${testCase.level}`
      );
      continue;
    }
    checked++;
  }
}

// Optional evidence cross-check: with `--reports <dir>` every claim must also
// show up as a PASSED case in that adapter's own certificate. The fixture gate
// above only proves the case exists; a manifest can be level-correct and still
// claim something its runtime never passed (that is how deployment.read_only
// lived without a read-only run). Adapters with no report in the directory are
// listed as skipped — a browser certificate cannot be produced here.
// `--reports` may be repeated: the fresh run is the authority for everything it
// reproduces, and a second directory (the committed certificates) supplies the
// reports this job cannot produce — a browser certificate needs Chrome.
const reportDirs = [];
for (let i = 0; i < process.argv.length; i++) {
  if (process.argv[i] === '--reports') {
    const dir = process.argv[i + 1];
    if (!dir) {
      console.error('--reports needs a directory');
      process.exit(2);
    }
    reportDirs.push(dir);
  }
}
let reportChecks = 0;
const skipped = [];
if (reportDirs.length) {
  const reports = reportDirs.flatMap((dir) => readReports(dir));
  const passedByAdapter = new Map();
  for (const report of reports) {
    const passed = passedByAdapter.get(report.adapterName) ?? new Set();
    for (const testCase of report.cases) {
      if (testCase.status === 'passed') passed.add(testCase.id);
    }
    passedByAdapter.set(report.adapterName, passed);
  }

  for (const file of readdirSync(ADAPTERS_DIR).filter((f) => f.endsWith('.json')).sort()) {
    const manifest = JSON.parse(readFileSync(join(ADAPTERS_DIR, file), 'utf-8'));
    const adapterId = manifest.identity?.id;
    const reportNames = REPORT_ADAPTERS[adapterId];
    if (!reportNames) {
      problems.push(`${file}: identity ${adapterId} has no report mapping (extend REPORT_ADAPTERS)`);
      continue;
    }
    const passed = new Set();
    let found = 0;
    for (const reportName of reportNames) {
      const one = passedByAdapter.get(reportName);
      if (one) {
        found++;
        for (const id of one) passed.add(id);
      }
    }
    if (!found) {
      skipped.push(`${adapterId} (no ${reportNames.join('/')} report in ${reportDirs.join(', ')})`);
      continue;
    }
    for (const capability of manifest.capabilities ?? []) {
      const caseId = CAPABILITY_CASES[capability.name];
      if (!caseId) continue;
      const key = `${adapterId}:${capability.name}`;
      if (!passed.has(caseId)) {
        const known = KNOWN_UNPROVEN.has(key);
        const line = `${file}: capability ${capability.name} claims evidence ${caseId}, but ${reportNames.join('/')} has no PASSED ${caseId}`;
        if (known) unproven.push(line); else problems.push(line);
        continue;
      }
      if (KNOWN_UNPROVEN.has(key)) {
        problems.push(`${file}: capability ${capability.name} is listed as unproven but the report now proves it — drop the baseline entry`);
        continue;
      }
      reportChecks++;
    }
  }
}

if (problems.length) {
  console.error('Adapter capability over-claim detected:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
if (reportDirs.length) {
  console.log(`Capability claims backed by a PASSED case in the adapter's own report: ${reportChecks}`);
  if (unproven.length) {
    console.log(`Known-unproven claims (${unproven.length}, recorded in scripts/claim-evidence-baseline.json):`);
    for (const line of unproven) console.log(`  ! ${line}`);
  }
  if (skipped.length) console.log(`Skipped (no report here): ${skipped.join('; ')}`);
}

console.log(`Adapter capabilities backed by fixtures: ${checked} claim(s) across ${readdirSync(ADAPTERS_DIR).length} manifest(s)`);
