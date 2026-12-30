# OUMV — Observe · Understand · Mutate · Verify

**An open protocol that gives AI agents a standardized way to observe, understand, mutate, and verify running applications.**

Bring OUMV to the stack you already use — without replacing your framework, language, or application architecture.

[![Release](https://img.shields.io/badge/release-v1.21.3-blue)](CHANGELOG.md)
[![Spec Revision](https://img.shields.io/badge/spec-v1.40--canonical-blue)](spec/SPEC.md)
[![Wire Protocol](https://img.shields.io/badge/wire-1.11.0-brightgreen)](spec/SPEC.md)
[![Fixtures](https://img.shields.io/badge/fixtures-v33-brightgreen)](fixtures/conformance-cases.json)
[![License: Apache-2.0](https://img.shields.io/badge/code-Apache--2.0-blue)](LICENSE)
[![Spec License: CC-BY-4.0](https://img.shields.io/badge/spec-CC--BY--4.0-lightgrey)](spec/LICENSE)

**Contents:** [What OUMV is](#what-oumv-is) · [The problem](#the-problem) · [The protocol at a glance](#the-protocol-at-a-glance) · [How it works](#how-it-works) · [Conformance & certification](#conformance--certification) · [Ecosystem](#ecosystem) · [Adapters](#adapters) · [Quick start](#quick-start) · [Versioning](#versioning--compatibility) · [Security](#security-model) · [Repository layout](#repository-layout) · [Docs](#documentation) · [License & contributing](#license-and-contributing)

---

## What OUMV is

OUMV (the **Universal Agent-Runtime Protocol**) defines the contracts between an AI agent and a **running** application: how the agent observes the application progressively, asks why its state is what it is, edits its source under optimistic concurrency, and verifies what the application actually does.

- **It is a protocol, not a framework.** An *adapter* binds an existing application to the wire — no rewrite, no code generation, no migration. The normative specification is a single document, [`spec/SPEC.md`](spec/SPEC.md) (document revision `v1.40-canonical`), with machine-readable contracts under [`schemas/`](schemas/) and a language-neutral test suite under [`fixtures/`](fixtures/).
- **It is independent of any product.** The specification is CC-BY-4.0, the fixtures are JSON, and the contracts are expressed in JSON-RPC 2.0 and JSON Schema. Nothing in the wire depends on TokenSafe; the reference adapters and the TokenSafe CLI are consumers, not prerequisites.
- **It is not an MCP replacement.** MCP connects agents to tools; OUMV standardizes how an agent interacts with a running application. The two are complementary: an agent host may expose OUMV calls through an MCP bridge (the spec documents the option), but OUMV requires no MCP host, and an MCP server is not required to implement OUMV.
- **It is not a replacement for a framework's own tooling.** OUMV retrofits on top of the framework you already have — React, Vue, Solid, Angular, Go, Node.js, Python, .NET, Java or PHP in the current adapter registry (see [Ecosystem](#ecosystem)).

---

## The problem

AI coding agents are now capable enough to edit real production code, but they interact with applications through fragments:

- **Source is not behaviour.** Reading files does not reveal how a route actually responds, why a button is disabled, or which caller breaks when a handler changes. Agents probe through shell commands, logs and guesswork.
- **Every stack needs its own tooling.** A framework-specific inspector answers one question for one framework; there is no common contract an agent can rely on across a mixed repository.
- **Unsafe edits.** An agent that rewrites files without version checks races other writers, bypasses workspace boundaries, or silently drops a syntax error until the next build.
- **Unverified claims.** "It should work" is not evidence. Without an explicit statement of what was executed, what was not, and which observations were real, a passing status proves nothing.
- **Wasted context.** Raw dumps of endpoints, DOM trees or source are expensive and imprecise; an agent needs progressive levels of detail, not the whole application at once.

OUMV answers these with one wire contract and two profiles (frontend and backend) that share the methodology — **Observe, Understand, Mutate, Verify** — across transports the application already has.

---

## The protocol at a glance

### The four pillars

| Pillar | Method(s) | What the agent gets |
| :--- | :--- | :--- |
| **Observe** | `oumv/observe` | Progressive disclosure at levels `L0`–`L4`: a health pulse, the surface (endpoints or UI elements), the contract (DTOs/props/actions), the source with an OCC version token, and recorded traces or events. Paginated, token-estimated, never a raw dump. |
| **Understand** | `oumv/understand` | Queries `impact`, `causality`, `why_state`, `dependencies` and `signals` — dynamic causality with `observed` provenance rather than a static guess. |
| **Mutate** | `oumv/getSource`, `oumv/applyEdit`, `oumv/previewEdit` | Symbol-, patch-, file- and batch-level source edits under mandatory optimistic concurrency control, a fixed guard order, syntax pre-flight, path jail and backups. |
| **Verify** | `oumv/verify` | In-process or HTTP-loopback execution of a target, multi-step scenarios and a rollback sandbox, with a structured result that states its scope and its evidence. |

### Methods and status

| Method | Role | Status |
| :--- | :--- | :--- |
| `oumv/handshake` | Session start, capability negotiation, wire-version negotiation | Core — mandatory |
| `oumv/disconnect` | Close the session | Core |
| `oumv/observe` | Progressive observation — levels L0–L4, pagination, result versioning | Core |
| `oumv/understand` | Impact, causality, state-dependency queries | Core |
| `oumv/getSource` | Whole-file or windowed/symbol read with the OCC version token | Core |
| `oumv/applyEdit` | OCC mutations: `replace`, `create`, `symbol`, `patch`, `delete`, `rename`, and the atomic multi-file `edits` batch | Core |
| `oumv/previewEdit` | `applyEdit`'s guard order as a dry run, never writing | Capability `mutate.preview` |
| `oumv/verify` | Target verification, multi-step scenarios, rollback sandbox | Core (removed in read-only deployments) |
| `oumv/cancel` | Best-effort cancellation by `requestId` or `target: "last"` | Capability `sessions.cancel` |
| `oumv/index` | Repo-wide symbol search (§14.1) | Optional, informative extension |
| `oumv/query` | Runtime-enforced read-only SQL access (§14.2) | Optional, informative extension, capability `observeQuery.readOnly` |
| `oumv/build` | Run the project-declared build/test command and return diagnostics (§14.3) | Optional, informative extension, capability `verify.build` |
| `oumv/graph` | Cross-stack frontend↔backend graph (§13) | Optional, informative extension |

"Core" is normative in `spec/SPEC.md` §1–§12 and certified by the conformance suite. §13 (`oumv/graph`) and §14 (`oumv/index`, `oumv/query`, `oumv/build`) are **informative optional extensions**: no certification claim is made for them, and a runtime that does not implement one answers `-32601 METHOD_NOT_FOUND` like any unknown method. Capability-gated methods are absent from a runtime that does not advertise the capability (see [Sessions and capability negotiation](#sessions-and-capability-negotiation)).

### Two profiles, one wire contract

`profile` is `"frontend"` or `"backend"`; both speak the same methods over the same transports. A runtime serving both reports the profile of the surface the agent is attached to.

| | **Frontend Profile** | **Backend Profile** |
| :--- | :--- | :--- |
| Unit of observation | Component, route, action, state, effect | Service, endpoint, handler, middleware, DTO, model, operation |
| L1 surface | Elements (`id`, `tag`, `role`, `label`, `action`) | Endpoints (`method`, `path`, `handlerName`, `middlewares`) |
| L2 contract | `propsSchema`, `actions`, `effects`, `contracts` | `method`, `path`, `handlerName`, `requestDTO`, `responseDTO`, `middlewares` |
| L4 evidence | User/state events | Recorded request traces |
| Verify evidence | `diff` for state, `surfaceDiff` for the interactive surface | `statusCode`, `responseBody`, `rolledBack`/`rollbackStatus`, `dbDiff` |

A server-side runtime cannot see client components by itself; the optional **browser bridge** (§7.4) closes that gap through a dev-only, same-origin channel with its own short-lived, per-tab token. While a page is attached it unlocks `mutate.ephemeralDispatch` and `verify.surfaceDiff`; with no page attached, a browser-only target answers `-32008 RUNTIME_UNAVAILABLE` instead of falling back to a guess.

### Conformance levels (cumulative)

| Level | Frontend Profile requires | Backend Profile requires |
| :--- | :--- | :--- |
| **1 — Basic** | Handshake, L0–L1 observe, action verification | Handshake, L0–L1 observe (routes/health), in-memory verify |
| **2 — Standard** | L2–L3 observe (contracts, source + OCC token), impact analysis, OCC mutations, surface diffs | L2–L3 observe (declared contract/DTOs, source + OCC token), impact analysis, OCC mutations with mandatory `expectedVersion` |
| **3 — Full** | L4 events, dynamic signals graph, runtime causality (`why_state`) | L4 request traces, runtime causality from real traces |

---

## How it works

### Transport

OUMV is JSON-RPC 2.0 over transports the application already has.

| Binding | Spec | Requirement |
| :--- | :--- | :--- |
| HTTP `POST <base>/__oumv/rpc` | §2.2 | **MUST for every adapter.** Single request or batch array; `Content-Type: application/json` (else HTTP 415 with `-32600`); HTTP 200 for every well-formed JSON-RPC call including protocol errors (4xx is reserved for transport failures: 401/403 auth, 405, 413 above `maxBodyBytes`, default 8 MiB). |
| SSE `GET <base>/__oumv/events` | §2.3 | Optional, MUST be advertised. Events `trace`, `state`, `diagnostic`, `heartbeat`; `Last-Event-ID` replay; bounded per-client buffer. |
| WebSocket upgrade on `<base>/__oumv/rpc` | §2.4 | Optional, MUST be advertised. One JSON-RPC message per frame; server notifications `notifications/oumv.<trace\|state\|diagnostic>`. |
| stdio (newline-delimited JSON-RPC) | §2.5 | Optional, for headless adapters and CLI/MCP bridges. |

The transports a runtime actually mounts are listed in the handshake's `capabilities.transports`. The `Host`/`Origin` guard of §2.2 applies to the SSE stream and the WebSocket upgrade as well as to POST — a browser sends those cross-origin without a CORS preflight.

### Sessions and capability negotiation

A session starts with `oumv/handshake` and ends with `oumv/disconnect` or TTL expiry.

```json
{ "jsonrpc": "2.0", "id": 1, "method": "oumv/handshake",
  "params": { "protocolVersion": "1.11.0", "clientInfo": { "name": "my-agent", "version": "1.0" } } }
```

The result carries `protocolVersion`, `negotiatedVersion`, `profile`, `sessionId`, `ttlSeconds`, `runtimeInfo { name, version, workspaceRoot }` and the runtime's `capabilities`. Normative rules (§3.1):

- A runtime **MUST NOT advertise a capability, level or method it cannot serve**. Over-claiming is a conformance failure.
- **A capability that is not advertised is not registered.** A call to a method whose capability is off answers `-32601 METHOD_NOT_FOUND`, exactly like an unknown method.
- A request that carries a parameter whose capability is not advertised — for example `sandbox` without `verify.sandboxRollback`, or `verify` without `mutate.inlineVerify` — answers `-32006 UNSUPPORTED_CAPABILITY` with `data.reason = "capability_not_advertised"`. It is never silently executed without the guarantee the caller asked for.
- `requestedCapabilities` is advisory; a client MUST treat absent keys as unsupported.

Sessions are the unit of metering:

| Capability | Behaviour |
| :--- | :--- |
| `sessions.ttlSeconds` | Client may request `sessionTtlSeconds` (1..86400); the granted `ttlSeconds` is what it may rely on. Expired/unknown session → `-32011`, `data.reason = "session_expired"`. |
| `sessions.rateLimit` | Per-session budget; a client may only tighten it (`rateLimitRequests`). Exhausted → `-32012 RATE_LIMITED` with `data.retryAfterMs` before dispatch. Where advertised, `sessionId` is mandatory on every metered call (`-32011`, `session_required`). |
| `sessions.idempotency` | `idempotencyKey` on `applyEdit`/`previewEdit` replays the first result for the same request; the same key with different parameters is `-32001`, `idempotency_key_reused`. |
| `sessions.cancel` | `oumv/cancel` is cooperative and best-effort: an unknown `requestId` answers `{ "cancelled": false }`, never an error. |

A session is bound to the SHA-256 fingerprint of the credential presented in the handshake: a later call with the same `sessionId` but a different token is `session_expired`, so a leaked session id alone is useless.

### Mutation safety

Every mutation of an existing file carries `expectedVersion` — the SHA-256 of the file's **raw bytes** (BOM included; the whole file even when a read returned a slice). `applyEdit` has one fixed guard order; the first failure wins:

| # | Guard | Failure |
| :--- | :--- | :--- |
| 0 | Workspace policy allows mutation of this path (§8) — runs **first**, so a denied write leaks no existence, syntax or version information | `-32007 PERMISSION_DENIED` |
| 1 | Workspace boundary / sensitive path (source and `renameTo`); credential files refused even inside the workspace | `-32003 SECURITY_VIOLATION` |
| 2 | Resource exists, or must not exist for `create`/`rename` | `-32009` / `-32001` (`file_exists` / `target_exists`) |
| 3 | Syntax pre-flight of the resulting file (`skipped` where a language cannot be checked) | `-32002 SYNTAX_ERROR` |
| 4 | `expectedVersion` rules, forbidden/required fields per mode | `-32011 VALIDATION_FAILED` |
| 5 | `expectedVersion` matches the current bytes | `-32001 CONFLICT_DETECTED` |
| 7 | Inline `verify` dispatch — runs **after** the write and never rolls the edit back | surfaced as `verifyError`, not as an `applyEdit` error |

Modes are part of the contract, because an agent that cannot express create/delete/rename falls back to shell redirects and bypasses every guard:

| Mode | Effect |
| :--- | :--- |
| `replace` | Rewrite an existing file (`replacement` + `expectedVersion` mandatory). |
| `create` | Write a file that must not exist; `expectedVersion` MUST be absent; an existing file is a conflict, never an overwrite. |
| `symbol` | Replace only the source range of a named function/method/class; the rest of the file is preserved byte for byte. |
| `patch` | Splice `hunks` (`{target, replacement, startLine?, endLine?, replaceAll?}`) in order; literal match, exactly one unless scoped; the first failing hunk aborts with no bytes written. A miss carries `data.nearest` / `data.suggestedWindow` hints. |
| `delete` / `rename` | Remove or move a file under the same jail and OCC rules (`renameTo` jail-checked, target must not exist). |
| `edits` batch | 1..16 items (`replace`/`create`/`patch`) validated, OCC-checked and syntax-checked **before the first byte**; a write failure restores files already written (`-32603`, `data.rolledBack: true`). |

`symbol`, `hunks` or `renameTo` without an explicit `mode` is `-32602`: a scoped edit never degrades silently into a whole-file replace.

Additional guarantees:

- **Atomic writes.** A runtime killed mid-write leaves the previous bytes or the complete new bytes — never a mix (write a sibling temp file and rename). The `crashCases` family certifies this from the host side.
- **Optional `If-Match` lease.** A single edit MAY carry its `expectedVersion` in `If-Match: sha256:…`; it passes through the same guard order and never bypasses OCC. Honouring the header is a MAY — certified only by the opt-in `leaseCases` family.
- **Read-only deployments are a shape, not a check.** In read-only mode the mutating methods are absent from the registry (`-32601`) and the handshake advertises `capabilities.readOnly: true`, which is authoritative for clients. The advertised capability set and the registered method set MUST be equal in both directions.
- **Production is fail-closed.** A production runtime that was not explicitly enabled and authenticated runs read-only: the mutating methods are absent, not merely refused.
- **Workspace policy.** `.tokensafe/oumv.json` may set `permissions.mutate: false` (read-only shape) or `permissions.query: false` (a registered `oumv/query` answers `-32007`, `reason = "query_disabled"`).

### Verification and evidence

`oumv/verify` executes the application's own handler — in-process, over loopback HTTP or, with a browser bridge, in the live page — and returns a result that states its own limits:

```json
{ "status": "passed", "target": "POST /api/orders", "statusCode": 201,
  "steps": [ … ], "diff": { … }, "surfaceDiff": [ … ],
  "timings": { "t_total_ms": 0.3 }, "durationMs": 0.3,
  "scope": { "dispatch": "in-process", "checked": ["in-memory dispatch"],
             "notExecuted": ["real network", "persistent database state"],
             "notSupported": ["browser DOM"] },
  "rolledBack": true, "rollbackStatus": "verified",
  "dbDiff": { "rollback": true, "queries": 4, "driver": "sqlalchemy" } }
```

- `scope` is **mandatory**: a verifier MUST state what it did not execute.
- `rolledBack` MUST only be `true` when a rollback was actually observed; otherwise `rollbackStatus` says `unverified` or `not_applicable`.
- `sandbox: { "mode": "rollback" }` runs the whole verify — every step — inside one transaction and rolls it back; it requires the advertised `verify.sandboxRollback` capability.
- `steps` runs an ordered scenario against one application instance, so state from an earlier step is visible to a later one.
- Every piece of discovered evidence carries `provenance` (`static` · `runtime` · `contract` · `inferred` · `external`) and `confidence` (`confirmed` · `probable` · `unknown`). Adapters **MUST NOT fabricate evidence**: an unobserved relationship, rollback or causality edge is reported as unverified/not executed, never as a success.
- `VerifyResult` carries optional `browserTelemetry` (bounded error and network-error lists, layout-shift and aria summaries) since release 1.20.0 — additive and optional.
- Since 1.21.0–1.21.1, `oumv/verify` also supports additive, backwards-compatible extensions:
  - `sandbox: { "mode": "ephemeral" }` (`verify.sandboxEphemeral`) for real commits inside a disposable database/schema clone alongside `mode: "rollback"`.
  - Declarative `expect` assertions (`statusCode`, `fields`, `predicates`, `state`, `sqlInvariants`) separating `transportStatus` from `assertionStatus` and returning `assertionMismatches[]`.
  - Structured PII-free `dbDiff` (`tableDiffs`, `constraintViolation`, `deferredChecked`, `foreignKeysEnabled`, `savepointUsed`) plus `faultOrigin` (`application` · `oumv_adapter` · `sandbox`) and `adapterWarnings[]`.
  - Outbound side-effect policy (`sideEffects`: `fail_closed` · `record_stub` · `allow`, `allowHosts`) returning `sideEffectsCaptured[]`, plus `sandboxSession`, `traceparent`, and `distributedChain` for cross-service verify chains.

### Error model

Every failure is a typed JSON-RPC error. The canonical registry is [`schemas/errors.json`](schemas/errors.json) (registry version 5); the normative table is [spec §5.1](spec/SPEC.md), the reason registry in §5.1.1 is generated from it, and the TypeScript, Go, Python, .NET, Java and PHP error enums are generated from the same file.

| Code | Name | Emitted when |
| :--- | :--- | :--- |
| **-32700** | `PARSE_ERROR` | Body is not valid JSON. |
| **-32600** | `INVALID_REQUEST` | Not a valid JSON-RPC 2.0 request (including an object/array `id`). |
| **-32601** | `METHOD_NOT_FOUND` | Unknown method, or a method whose capability is off. |
| **-32602** | `INVALID_PARAMS` | Params missing or of the wrong type. |
| **-32001** | `CONFLICT_DETECTED` | `expectedVersion` does not match, a target already exists, an idempotency key was reused with different parameters. |
| **-32002** | `SYNTAX_ERROR` | Replacement failed the syntax pre-flight. |
| **-32003** | `SECURITY_VIOLATION` | Path escapes the workspace, a credential file is targeted, a non-read-only query, a disallowed build command. |
| **-32004** | `TARGET_NOT_FOUND` | Endpoint/component/symbol target does not exist in the runtime. |
| **-32005** | `ACTION_NOT_FOUND` | Named action/effect is not defined on the target. |
| **-32006** | `UNSUPPORTED_CAPABILITY` | Method, level, query or parameter not supported / not advertised — never a silent no-op. |
| **-32007** | `PERMISSION_DENIED` | Transport auth, workspace policy, `Host`/`Origin` refusal. |
| **-32008** | `RUNTIME_UNAVAILABLE` | Runtime, sandbox or browser page unreachable; also `timeout` and `cancelled`. |
| **-32009** | `RESOURCE_NOT_FOUND` | File, resource, symbol or patch target does not exist. |
| **-32010** | `STALE_RESOURCE_VERSION` | A version token no longer matches the versioned resource; refetch before retrying. |
| **-32011** | `VALIDATION_FAILED` | Payload violated a contract (missing `expectedVersion`, expired session, non-unique patch target, …). |
| **-32012** | `RATE_LIMITED` | Per-session budget exhausted (`data.retryAfterMs`). |
| **-32603** | `INTERNAL_ERROR` | Unexpected adapter failure (e.g. a rolled-back batch). |

`-32013` is reserved. `error.data.reason` is a snake_case machine-readable cause; the full enumerated list lives in spec §5.1.1 and `schemas/errors.json`. A runtime MUST NOT emit a code absent from the registry.

### Discovery

A dev-server adapter writes a zero-footprint, per-workspace registry file at `~/.tokensafe/runtimes/<sha256(realpath(workspace))[:16]>.json` (mode `0600`, never inside the repository). It is keyed by profile — `{workspaceRoot, pid, updatedAt, frontend?, backend?}` — so a frontend and a backend in one workspace share one file; a writer preserves the sibling profile and replaces the file atomically. Readers handshake the advertised URL before adopting it. The registry is loopback-only and MUST NOT be used for non-loopback bindings.

---

## Conformance & certification

Conformance is **per adapter and per profile**, and a level claim is only valid with a report artifact.

- **Language-neutral fixtures.** [`fixtures/conformance-cases.json`](fixtures/conformance-cases.json) (`fixtureVersion` 33) declares the wire version (`1.11.0`), **47 ordered cases** tagged with the level they certify, and **14 gated families**: `pushCases`, `capabilityCases`, `authCases`, `browserCases`, `sessionCases`, `policyCases`, `crossSiteCases`, `absenceCases`, `discoveryCases`, `wireCases`, `leaseCases`, `timeoutCases`, `productionCases` and `crashCases`. A family runs only when its precondition holds — a live page, an authenticated target, a host-side crash probe, and so on — and an unrun applicable family is not a pass.
- **Declarative expectations.** Cases assert `expectResultFields`, `expectValues`, `expectError.code`/`expectError.data`, `expectLevelEquals`, `expectSha256Field`, `expectArrayField`, `expectEvidence`, `expectVersionMatchesContent`. Any case may gate on `requiresCapability` or `minWireVersion`; a gated-out case is dropped from the report, never counted as passed.
- **Skipped or dropped is never a pass.** `oumv-certify` exits non-zero when a case fails or an applicable family lands in `notRun`, and a certificate's `specVersion` is the wire version the runtime **negotiated**, not the fixture ceiling.
- **Report artifact.** [`schemas/conformance-report.json`](schemas/conformance-report.json) defines the certificate: `adapterName`, `framework`, `specVersion`, `fixtureVersion`, `total`, `passed`, `failed`, `attainedLevel`, `levels`, `familyCoverage`, `notRun`, `cases`, `generatedAt`, `environment`.
- **One executable reference for path/origin decisions.** [`fixtures/path-origin-vectors.json`](fixtures/path-origin-vectors.json) pins every allow/deny decision of the workspace jail and the `Host`/`Origin` policy to the conformance case that proves it; `packages/conformance/src/path-origin.ts` is the executable reference, and a test fails on drift between the two.
- **Adapter manifests.** [`adapters/*.json`](adapters/) declare identity, technology, profiles, modes and a capability list with a conformance level each. Two repository gates keep them honest:
  - `scripts/check_adapter_capabilities.mjs` — every claimed capability maps to a fixture case at or below the declared level; with `--reports` it also requires a PASSED case in that adapter's own certificate.
  - `scripts/check_profile_completeness.mjs` — every capability a profile *can* serve is either claimed or waived with a written reason (`scripts/profile-waivers.json`); currently 380 claimed + 26 waived across 18 manifests, 0 unaccounted.

Run the suite, the CLIs and the gates yourself:

```bash
pnpm install && pnpm build
pnpm test                                    # vitest: schema parity, fixtures, runner, conformance
node packages/conformance/dist/cli/certify.js --help
node packages/conformance/dist/cli/lint-adapter.js adapters/go-gin.json
node scripts/gen-errors.mjs --check
node scripts/gen-errors-spec.mjs --check
node scripts/gen-compat.mjs --check
node scripts/check_adapter_capabilities.mjs
node scripts/check_profile_completeness.mjs
```

The two CLIs are also the `bin` entries of the published npm package `tokensafe-oumv` (`npx -p tokensafe-oumv oumv-certify …`, `npx -p tokensafe-oumv oumv-lint-adapter …`). Certify an adapter against your runtime:

```bash
oumv-certify --adapter backend/my-adapter --url http://127.0.0.1:8080/__oumv/rpc \
  --framework myframework --profile backend \
  --report certification/my-adapter.json
```

Opt-in families are enabled explicitly: `--auth`, `--browser`, `--policy`, `--cross-site`, `--if-match-lease`, `--timeout-cases`, `--production`, `--discovery-workspace <dir>`, `--crash-command <cmd> --crash-workspace <dir>`.

---

## Ecosystem

OUMV is the protocol. Everything else is an implementation, a registry, or a consumer.

| Component | Repository | Role | Relationship to OUMV |
| :--- | :--- | :--- | :--- |
| **OUMV** | `tokensafe-dev/oumv` (this repository) | Specification, JSON Schemas, fixtures, TypeScript contracts/validators, conformance runner, adapter manifest registry | The protocol itself. No product dependency. |
| **tokensafe-ui** | [`tokensafe-dev/tokensafe-ui`](https://github.com/tokensafe-dev/tokensafe-ui) | **Frontend Profile adapters** — React, Vue, Solid and Angular through a zero-footprint Vite dev-server bridge (`tokensafe-ui/vite`), plus the Angular CLI builder; committed browser certificates live in its `certification/` directory | Implements OUMV; certified against the fixtures in this repository |
| **tokensafe-backend** | [`tokensafe-dev/tokensafe-backend`](https://github.com/tokensafe-dev/tokensafe-backend) | **Backend Profile adapters** — Go (Gin, Chi, net/http), Node.js (Express, Fastify, Next.js App Router, Elysia on Bun), Python (FastAPI, Starlette, Flask, Django), ASP.NET Core, Spring Boot and Laravel/Symfony sidecars; committed certificates live in its `certification/` directory | Implements OUMV; certified against the fixtures in this repository |
| **TokenSafe** | [`tokensafe-dev/tokensafe`](https://github.com/tokensafe-dev/tokensafe) | AI coding agent infrastructure built around OUMV — CLI (`tokensafe integrate`, `tokensafe inject`), MCP gateway, context tooling, review gatekeeper | A **consumer** of OUMV. Implementing OUMV does not require TokenSafe, and OUMV does not depend on it. |
| **MCP** | external | Connects agents to tools and external capabilities | Complementary, not competing. An agent host may reach OUMV through an MCP bridge; OUMV itself is JSON-RPC 2.0 and requires no MCP host. |

### What an independent implementer needs

Only this repository: `spec/SPEC.md`, `schemas/`, `fixtures/conformance-cases.json` and `fixtures/path-origin-vectors.json`. The conformance fixtures are language-neutral JSON and the reference runners exist in TypeScript (`@oumv/conformance`), Go and Python (in `tokensafe-backend`). Nothing in the wire contract, the schemas or the fixtures depends on TypeScript, on Node.js, or on TokenSafe.

---

## Adapters

[`adapters/`](adapters/) is the implementation registry: **18 manifests** (4 frontend, 14 backend), each declaring adapter identity, package/install path, profile, supported modes (`read-write`, `read-only`), and every capability with the conformance level that certifies it. Capability claims are validated against the fixtures in CI and against the adapter's own certificate by the adapter repositories' CI.

| Profile | Stack | Adapter id | Install / run |
| :--- | :--- | :--- | :--- |
| Frontend | React 18/19 + Vite | `frontend/react` | `npm install -D tokensafe-ui @tokensafe-ui/vite` |
| Frontend | Vue 3 + Vite | `frontend/vue` | `npm install -D tokensafe-ui @tokensafe-ui/vite` |
| Frontend | Solid + Vite | `frontend/solid` | `npm install -D tokensafe-ui @tokensafe-ui/vite` |
| Frontend | Angular 20+ (standalone) + Vite | `frontend/angular` | `npm install -D tokensafe-ui` + Vite plugin (also an Angular CLI builder path) |
| Backend | Go — Gin, Chi, net/http | `backend/gin`, `backend/chi`, `backend/stdhttp` | `go get github.com/tokensafe-dev/tokensafe-backend/go@v0.19.1` |
| Backend | Node — Express, Fastify | `backend/express`, `backend/fastify` | `npm install tokensafe-backend-node` |
| Backend | Next.js App Router | `backend/next` | `npm install --save-dev tokensafe-backend-node` |
| Backend | Bun — Elysia | `backend/elysia` | `bun add tokensafe-backend-node` (`tokensafe-backend-node/elysia`) |
| Backend | Python — FastAPI, Starlette, Flask, Django | `backend/fastapi`, `backend/starlette`, `backend/flask`, `backend/django` | `pip install tokensafe-backend-python` (`mount_tokensafe`) |
| Backend | ASP.NET Core (minimal APIs, MVC, EF Core) | `backend/aspnetcore` | `dotnet add package TokenSafe.Oumv.AspNetCore` |
| Backend | Spring Boot (JDK-only sidecar) | `backend/java-spring` | `java OumvSpring.java --root . --port 7331` |
| Backend | Laravel / Symfony (PHP sidecar) | `backend/php-laravel` | `php bin/oumv-php --root <project> --stdio` |

A manifest is intent; the proof is the certificate. As of release `v1.20.0`, the committed reports in `tokensafe-backend/certification/` and `tokensafe-ui/certification/` certify every listed stack at **Level 3** on fixtures `v33` / wire `1.11.0`, including a read-only certificate for each adapter. Exact case counts are deliberately not repeated here — they live in the certificates themselves, and the adapter repositories regenerate and diff them in CI. Recipes for each stack are in [`docs/ADAPTERS.md`](docs/ADAPTERS.md).

---

## Quick start

### Adopt OUMV in an application

Install the adapter for your stack (table above) and mount it — one call in the app factory or one line in the entry point; the adapter exposes `/__oumv/rpc` and writes the discovery descriptor outside the repository. Per-stack mounting code: [`docs/ADAPTERS.md`](docs/ADAPTERS.md).

```bash
# Frontend — React, Vue, Solid, Angular (Vite)
npm install -D tokensafe-ui @tokensafe-ui/vite

# Node backend — Express, Fastify, Next.js App Router, Elysia (Bun)
npm install tokensafe-backend-node

# Python backend — FastAPI, Starlette, Flask, Django
pip install tokensafe-backend-python

# Go backend — Gin, Chi, net/http
go get github.com/tokensafe-dev/tokensafe-backend/go@v0.19.1

# .NET backend — ASP.NET Core
dotnet add package TokenSafe.Oumv.AspNetCore
```

If you use the TokenSafe CLI, `tokensafe integrate` detects the stack and writes `.tokensafe/oumv.json` without touching framework code; `tokensafe inject` mounts the detected adapters reversibly. Both are optional conveniences — the adapter package alone is sufficient.

### Write your own adapter

1. Read [`spec/SPEC.md`](spec/SPEC.md) — §2 (transports), §3 (session and capability negotiation), §4 (the four pillars, payloads and guard order), §5 (errors), §7 (profiles), §10 (conformance), §11 (versioning), §12 (security) — and [`docs/ADAPTERS.md`](docs/ADAPTERS.md).
2. Implement the HTTP binding and the methods your profile requires. Everything else is capability-gated.
3. Certify with `oumv-certify` against the language-neutral fixtures and commit the report.
4. Declare your adapter manifest (schema: [`schemas/adapter.json`](schemas/adapter.json)) and validate it with `oumv-lint-adapter`.

```bash
git clone https://github.com/tokensafe-dev/oumv && cd oumv
pnpm install && pnpm build && pnpm test
node packages/conformance/dist/cli/certify.js --adapter backend/my-adapter \
  --url http://127.0.0.1:8080/__oumv/rpc --framework myframework --profile backend
```

### A minimal exchange

```jsonc
// → POST /__oumv/rpc
{ "jsonrpc": "2.0", "id": 1, "method": "oumv/handshake",
  "params": { "protocolVersion": "1.11.0", "clientInfo": { "name": "my-agent", "version": "1.0" } } }
// ← result (abridged)
{ "protocolVersion": "1.11.0", "negotiatedVersion": "1.11.0", "profile": "backend",
  "sessionId": "sess-…", "ttlSeconds": 3600,
  "runtimeInfo": { "name": "my-service", "version": "1.0.0", "workspaceRoot": "/repo" },
  "capabilities": { "observe": { "levels": ["L0","L1","L2","L3","L4"], "formats": ["json"] },
                    "mutate": { "occ": true }, "transports": ["http", "sse"] } }

// → observe level L3 for one endpoint
{ "jsonrpc": "2.0", "id": 2, "method": "oumv/observe",
  "params": { "level": "L3", "target": "POST /api/orders", "sessionId": "sess-…" } }

// → OCC edit with verification in the same call (capability mutate.inlineVerify)
{ "jsonrpc": "2.0", "id": 3, "method": "oumv/applyEdit",
  "params": { "path": "src/api/orders.py", "mode": "symbol", "symbol": "create_order",
              "replacement": "…", "expectedVersion": "sha256:…",
              "verify": { "target": "POST /api/orders", "payload": { "items": [] } } } }
```

Captured request/response pairs from the reference adapters are in [`examples/wire/`](examples/wire/) (backend, frontend, transport auth); a runnable two-tier demo is in [`examples/fullstack-demo/`](examples/fullstack-demo/).

---

## Versioning & compatibility

Four independent numbers describe a release; the generated [`compatibility.json`](compatibility.json) maps every release to its wire version, document revision, fixture set and package versions, and CI checks it against the versions on disk.

| Axis | Current | Meaning |
| :--- | :--- | :--- |
| Standard release | `v1.21.3` (2026-12-30) | npm `tokensafe-oumv` 1.21.3 — security hardening, compat matrix, and optimizations |
| Specification revision | `v1.40-canonical` | The revision of `spec/SPEC.md`; it carries its own changelog |
| Wire `protocolVersion` | `1.11.0` | Sent in `oumv/handshake`; a runtime MUST echo the version it actually serves |
| Fixture set | `fixtureVersion 33` | 47 ordered cases + 14 gated families; a report is only comparable within one fixture version |
| Workspace packages | `@oumv/protocol` 0.4.0 · `@oumv/schema` 0.4.0 · `@oumv/conformance` 0.4.0 · `@oumv/runtime-core` 0.1.0 | Published together through `tokensafe-oumv` subpath exports |
| Error registry | version 5 | `schemas/errors.json`; generates the spec §5.1.1 table and six language error enums |

Rules (spec §11):

- The wire protocol follows semver: **MAJOR** = breaking payload/error changes, **MINOR** = additive fields or methods, **PATCH** = clarifications only. A runtime MUST serve its own version and every earlier MINOR of the same MAJOR; a client sending a higher MINOR MUST tolerate additive fields it does not know.
- A client MAY send `minVersion`; a runtime that cannot serve it MUST refuse with `-32006` `reason = "unsupported_version"`. `negotiatedVersion` in the handshake answer names the version both sides will speak.
- Deprecated aliases (`observe.payload`, `filePath`, `source`, `success`/`version`) are accepted for one MINOR and removed at the next MAJOR. A runtime SHOULD mark a deprecated-but-accepted call with `data.deprecated: true`.
- A conformance claim is per `specVersion`; re-certifying is required on MAJOR and recommended on MINOR.
- Release history for the protocol and the tooling is in [`CHANGELOG.md`](CHANGELOG.md); the document revision history is in the changelog of [`spec/SPEC.md`](spec/SPEC.md).

---

## Security model

The runtime is an attack surface: it reads and writes source and executes requests. Baseline rules (spec §12):

- **Authentication.** The RPC endpoint accepts `X-OUMV-Auth-Token` (canonical since wire 1.11.0; `X-OUMV-Session-Token` is a legacy alias) or `Authorization: Bearer <token>`. Loopback development MAY run without a token; a **non-loopback binding MUST require one** and answer HTTP 401/403 with the `-32007` envelope before dispatch. A non-loopback runtime MUST also use TLS or a private tunnel, discover by explicit URL, and treat §14 extensions as read-only.
- **DNS rebinding.** A tokenless loopback runtime MUST enforce the `Host` and `Origin` allow-list on the RPC endpoint, the SSE stream and the WebSocket upgrade before dispatch. A runtime that requires a credential on every request MAY rely on that credential instead of the `Host` check; the `Origin` check still applies whenever `Origin` is present.
- **Path jail.** Every path is resolved (symlinks included) and must stay inside the workspace root; credential files (`.env*`, keys, `.npmrc`, `.pypirc`, `credentials.json`, `secrets.yaml`, VCS internals) are refused with `-32003` even inside the workspace. `renameTo` is jail-checked like `path`.
- **Secrets.** The discovery descriptor may carry the auth token (`0600`, outside the repository) and MUST NOT carry credentials, connection strings or environment dumps. Tool results are redacted by the client, not trusted from the runtime.
- **Production is fail-closed.** Without explicit enablement and acknowledgement a production runtime serves no RPC endpoint (certified by the opt-in `productionCases` family).
- **No execution beyond scope.** `verify` runs the application's own handler; it MUST NOT spawn shells, reach the network outside the handler, or persist state it did not create — and `scope.notExecuted` states the boundary.
- **Rate limits.** An optional per-session budget protects a runtime from a runaway client; it is advisory for local development and MUST NOT be the only protection for a non-loopback binding.

---

## Repository layout

```text
spec/SPEC.md                 normative specification (CC-BY-4.0), revision v1.40-canonical
schemas/                     JSON Schemas: envelope, handshake, observe, understand, mutate,
                             preview, verify, index, query, build, cancel, descriptor, resources,
                             errors, adapter manifest, conformance report, fixtures
fixtures/                    conformance-cases.json (v33) and path-origin-vectors.json
packages/protocol/           @oumv/protocol — zero-dependency TypeScript contracts
packages/schema/             @oumv/schema — Zod validators and JSON Schema declarations
packages/conformance/        @oumv/conformance — conformance runner, oumv-certify, oumv-lint-adapter
packages/runtime-core/       @oumv/runtime-core — Node primitives (atomic fs, file lock, OCC diffs,
                             path jail, request guard, sessions, descriptor, batch edit)
packages/oumv/               tokensafe-oumv — published npm artifact bundling the four packages as
                             . /protocol /schema /conformance /runtime-core, plus both CLIs
adapters/                    18 adapter manifests — the implementation registry
scripts/                     generators and gates (errors registry, compat matrix, six-language
                             error enums, capability evidence, profile completeness, fixtures)
examples/wire/               captured request/response pairs (backend, frontend, transport auth)
examples/fullstack-demo/     minimal frontend + FastAPI demo
docs/ADAPTERS.md             how to write an OUMV adapter, with per-stack recipes
docs/BENCHMARKS.md           where conformance evidence and performance numbers live
skills/oumv-protocol/        agent skill describing the protocol in workflow order
CHANGELOG.md                 release and revision history
```

`@oumv/*` are workspace package names in this monorepo. The published npm artifact of this repository is **`tokensafe-oumv`**, which re-exports all four (`tokensafe-oumv/protocol`, `/schema`, `/conformance`, `/runtime-core`) and installs the `oumv-certify` and `oumv-lint-adapter` binaries.

---

## Documentation

| Document | Covers |
| :--- | :--- |
| [`spec/SPEC.md`](spec/SPEC.md) | The normative specification — transports, session & capability negotiation, the four pillars, error model, resource model, profiles, mutation policy, discovery, conformance & certification, versioning, security, informative extensions |
| [`docs/ADAPTERS.md`](docs/ADAPTERS.md) | Adapter authoring guide and per-stack mounting recipes (Go, Python, Node, Bun, .NET, Java, PHP, frontend frameworks) |
| [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md) | Where conformance evidence lives, and why performance benchmarks are versioned in the product repositories instead of here |
| [`schemas/`](schemas/) | Machine-readable contracts for every envelope, payload, error registry, adapter manifest and certification report |
| [`fixtures/`](fixtures/) | The conformance suite and the path/origin reference vectors |
| [`adapters/`](adapters/) | One manifest per adapter — identity, install path, profiles, modes, capability claims and their conformance levels |
| [`examples/`](examples/) | Captured wire exchanges and a runnable full-stack demo |
| [`CHANGELOG.md`](CHANGELOG.md) | Release and revision history |

---

## License and contributing

| Artifact | License |
| :--- | :--- |
| Implementations (`packages/`, `schemas/`, `examples/`, `scripts/`) | [Apache-2.0](LICENSE) — includes an express patent grant and terminates it for anyone who sues over the software; trademark rights excluded (§6) |
| Specification text (`spec/SPEC.md`) and conformance fixtures (`fixtures/`) | [CC-BY-4.0](spec/LICENSE) — anyone may quote, translate and implement the spec with attribution; implementing the protocol neither requires nor grants the code license |

The name **"OUMV Certified"** and certification reports signed by the maintainers are marks and are not licensed by either grant; usage rules, including certification and fork/package-naming boundaries, are in [`TRADEMARK.md`](TRADEMARK.md).

Contributions use the **Developer Certificate of Origin 1.1** — sign every commit (`git commit -s`); there is no separate CLA. Before a pull request: `pnpm install && pnpm build && pnpm test`. A wire or schema change updates the spec, `schemas/`, `fixtures/conformance-cases.json`, the TypeScript/Go/Python runners and bumps `fixtureVersion` when cases change; a capability or transport claim needs a fixture case and a committed report. Details: [`CONTRIBUTING.md`](CONTRIBUTING.md).
