# OUMV: The Universal Agent-Runtime Protocol (UARP)
### Observe · Understand · Mutate · Verify

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://github.com/tokensafe-dev/oumv/blob/main/LICENSE)
[![Spec License: CC-BY-4.0](https://img.shields.io/badge/spec-CC--BY--4.0-lightgrey.svg)](https://github.com/tokensafe-dev/oumv/blob/main/spec/LICENSE)
[![Protocol Version](https://img.shields.io/badge/OUMV-v1.17.17-blue)](https://github.com/tokensafe-dev/oumv/blob/main/spec/SPEC.md)
[![Status: Stable](https://img.shields.io/badge/status-stable%20%2F%20wire%201.11.0-brightgreen)](https://github.com/tokensafe-dev/oumv/blob/main/spec/SPEC.md)
[![Specification](https://img.shields.io/badge/docs-RFC%20Specification-blue)](https://github.com/tokensafe-dev/oumv/blob/main/spec/SPEC.md)

> **OUMV (Observe, Understand, Mutate, Verify) is the open, transport-agnostic standard that enables autonomous AI coding agents to inspect, reason about, safely edit, and verify software systems (user interfaces, backend services, APIs) with zero context waste.**
>
> With the **OUMV Retrofit Architecture**, any existing application (React, Vue, Solid, Angular, Node.js/Express/Fastify, Go, Python/FastAPI, Spring Boot, Laravel/Symfony) can adopt OUMV progressively without rewriting its framework.

---

## What is OUMV?

Much like **LSP (Language Server Protocol)** standardizes code intelligence across IDEs and **MCP (Model Context Protocol)** standardizes tool execution for LLMs:

**OUMV (The Universal Agent-Runtime Protocol)** standardizes how AI agents interface with running software systems:
1. **Observe**: Progressive context disclosure (L0 Pulse, L1 Surface, L2 Contract, L3 Source, L4 Traces) without wasting tokens on raw dumps.
2. **Understand**: Live dynamic causality and runtime dependency analysis (*"Why is this request failing / why is this button disabled?"*).
3. **Mutate**: Symbol-level source editing with Optimistic Concurrency Control (OCC) and pre-flight compiler/syntax guards.
4. **Verify**: Low-millisecond synchronous action verification with structured state, API diffs, and accessibility diffs.

---

## Protocol Architecture & Profiles

OUMV Core defines the transport-neutral JSON-RPC 2.0 handshake, OCC mutation lifecycle, session management, and universal resource models:

```text
       AI Coding Agent (Claude Code / Codex / Antigravity)
                             │
                             ▼
               [ OUMV Core Protocol (JSON-RPC) ]
       (Handshake · Sessions · OCC · Error Model · Evidence)
                             │
             ┌───────────────┴───────────────┐
             ▼                               ▼
    [ Frontend Profile ]            [ Backend Profile ]
  (Components · Props · Surface)   (Endpoints · DTOs · Sandboxes)
             │                               │
             ▼                               ▼
       tokensafe-ui                  tokensafe-backend
 (React, Vue, Vite)               (Go: Gin/Chi/net-http · Python: FastAPI)
```

### Supported stacks (adapters, not frameworks of our own)

OUMV ships adapters for stacks users already have; there is no requirement to adopt a
TokenSafe runtime. Certified rows have a committed report or a CI test asserting the level;
uncertified rows are advertised capability, not a claim — a skipped case caps the claim
instead of inflating it (spec §10.1).

| Profile | Stack | Adapter entry point | Certification |
| :--- | :--- | :--- | :--- |
| Frontend | React 18/19 + Vite | `tokensafe-ui/vite` (zero-footprint bridge) | Level 3 (real browser tab) |
| Frontend | Vue 3 + Vite | `tokensafe-ui/vite` (Vue bridge, same plugin line) | Level 3 (real browser tab) |
| Frontend | Solid + Vite | `tokensafe-ui/vite` (framework mode `solid`, owner-tree discovery) | Level 3 (real browser tab) |
| Frontend | Angular 20/21/22 + Vite (Analog) | `tokensafe-ui/vite` (framework mode `angular`, `window.ng` discovery) | Level 3 (real browser tab) |
| Backend | Go (Gin / Chi / net/http) | `tokensafe-backend/go/pkg/adapters/*` | Level 3 (all cases) |
| Backend | Python / FastAPI | `tokensafe-backend-python` (`mount_tokensafe`) | Level 3 (all cases) |
| Backend | Python / Starlette | the same `mount_tokensafe` (duck-typed ASGI host) | Level 3 (all cases) |
| Backend | Python / Flask | `tokensafe-backend-python` (`mount_tokensafe`, WSGI middleware) | Level 3 (all cases) |
| Backend | Python / Django | `tokensafe-backend-python` (`mount_tokensafe`, WSGI middleware) | Level 3 (all cases) |
| Backend | Node.js / Express, Fastify | `tokensafe-backend/node` | Level 3 (all cases) |
| Backend | Next.js App Router (Route Handlers + browser bridge) | `tokensafe-backend/node` (`createNextRouteHandlers`, `createNextBridgeHandlers`, `installNextBridge`) | Level 3 (51/51 with a page; 51/51 in real Chrome) |
| Backend | Elysia (Bun) | `tokensafe-backend-node/elysia` (`oumv()`) | Level 3 (51/51: HTTP+SSE+WS) |
| Backend | ASP.NET Core (minimal APIs + MVC, EF Core) | `tokensafe-backend/dotnet` (`TokenSafe.Oumv.AspNetCore`) | Level 3 (all cases) |
| Backend | Spring Boot (JDK-only sidecar) | `tokensafe-backend/java` (`OumvSpring.java`, `--app-url`) | Level 3 (45/45: verify dispatches to the running app) |
| Backend | Laravel / Symfony (PHP sidecar) | `tokensafe-backend/php` (`oumv-php`, `--app-url`) | Level 3 (45/45: verify dispatches to the running app) |

The native SolidJS runtime in `tokensafe-ui` and the `tokensafe.New()` Go framework remain
in the trees as reference implementations for tests; they are not the recommended path.

### Core Concepts

- **Resource Reference (`ResourceReference`)**: Unified descriptor with stable resource ID, URI, source location, and available operations.
- **Evidence Metadata (`EvidenceMetadata`)**: Every discovered relationship carries provenance (`static`, `runtime`, `contract`, `inferred`) and confidence (`confirmed`, `probable`, `unknown`).
- **Standardized Error Model**: one typed JSON-RPC code per failure mode, never a silent no-op — full table in [Error model](#error-model) below.

---

## Error model

Every failure is a typed JSON-RPC error. The canonical registry is
[`schemas/errors.json`](schemas/errors.json) — the normative table is
[spec §5.1](spec/SPEC.md), this copy and the generated
`packages/protocol/src/errors.ts` render the same set.

| Code | Name | Emitted when |
| :--- | :--- | :--- |
| **-32700** | `PARSE_ERROR` | Body is not valid JSON. |
| **-32600** | `INVALID_REQUEST` | Not a valid JSON-RPC 2.0 request. |
| **-32601** | `METHOD_NOT_FOUND` | Unknown `oumv/*` method. |
| **-32602** | `INVALID_PARAMS` | Params missing or of the wrong type. |
| **-32001** | `CONFLICT_DETECTED` | `expectedVersion` does not match the current bytes. |
| **-32002** | `SYNTAX_ERROR` | Replacement failed the syntax pre-flight. |
| **-32003** | `SECURITY_VIOLATION` | Path escapes the workspace or targets a sensitive file. |
| **-32004** | `TARGET_NOT_FOUND` | Endpoint/component/symbol target does not exist in the runtime. |
| **-32005** | `ACTION_NOT_FOUND` | Named action/effect is not defined on the target. |
| **-32006** | `UNSUPPORTED_CAPABILITY` | Method/level/query not implemented (never a silent no-op). |
| **-32007** | `PERMISSION_DENIED` | Policy forbids the operation. |
| **-32008** | `RUNTIME_UNAVAILABLE` | Runtime or its sandbox is unreachable. |
| **-32009** | `RESOURCE_NOT_FOUND` | File/resource does not exist. |
| **-32010** | `STALE_RESOURCE_VERSION` | A version token no longer matches the versioned resource; refetch before retrying. |
| **-32011** | `VALIDATION_FAILED` | Payload violated a contract (missing `expectedVersion`, expired session). |
| **-32012** | `RATE_LIMITED` | Per-session request limit exhausted (`data.retryAfterMs`). |
| **-32603** | `INTERNAL_ERROR` | Unexpected adapter failure. |

`applyEdit` has a fixed guard order: workspace boundary → resource exists → syntax pre-flight → `expectedVersion` present → OCC match → policy (spec §4.3).

---

## Monorepo Packages

| Package | Description | Status |
| :--- | :--- | :--- |
| [`@oumv/protocol`](packages/protocol) | Zero-dependency TypeScript contracts: Core, Frontend Profile, Backend Profile, and Resource models. | Ready |
| [`@oumv/schema`](packages/schema) | Zod runtime validators and JSON Schema declarations for all protocol envelopes. | Ready |
| [`@oumv/conformance`](packages/conformance) | Standardized compliance test suite to certify frontend and backend runtime adapters. | Ready |

---

## Reference Implementations

- [**tokensafe-ui**](https://github.com/tokensafe-dev/tokensafe-ui) — Frontend Profile accumulator: React adapter (`tokensafe-ui/react` — Zustand, Redux, Context, useReducer), Vue adapter (`tokensafe-ui/vue`), and the zero-footprint Vite bridge (`tokensafe-ui/vite`) that also serves Solid and Angular. The native SolidJS runtime remains in the package as a legacy reference implementation, not the recommended path.
- [**tokensafe-backend**](https://github.com/tokensafe-dev/tokensafe-backend) — Backend Profile accumulator: Go adapters (`go/` — Gin, Chi, net/http), the Node adapters (`node/` — Express, Fastify, Next.js App Router, Elysia on Bun), the Python runtime (`python/` — FastAPI, Starlette, Flask, Django, SQLAlchemy rollback sandbox), the ASP.NET Core adapter (`dotnet/`), and the JDK/PHP single-file sidecars (`java/`, `php/`, wire 1.8.0 with `--app-url`). All fourteen backend adapters are certified Level 3 and every one has a read-only certificate; exact case counts and fixture revisions are generated from the committed reports in [`tokensafe-backend/certification/`](https://github.com/tokensafe-dev/tokensafe-backend/tree/main/certification), so this page cannot drift from them.
- [**tokensafe**](https://github.com/tokensafe-dev/tokensafe) — Main engine containing the Retrofit CLI (`tokensafe integrate`), out-of-the-box stack detection, and the MCP OUMV Gateway with Level 1 static fallback.

---

## Versioning

Three independent numbers, often mistaken for a mismatch. The generated
[`compatibility.json`](compatibility.json) is the one-table answer to "which release
ships which wire version and fixture set" — when in doubt, trust it over this summary.

| Axis | Current | Meaning |
| :--- | :--- | :--- |
| Standard release | `v1.18.3` (2026-12-15) | **Schema strictness, descriptor/handshake parity, and spec alignment.** Tightened JSON Schema & Zod contracts across `descriptor`, `resources`, `handshake`, `build`, `cancel`, `index`, `preview`, and `query`; aligned `pid`/`authToken`/`wss://`, `unsupported_version`, `spec/SPEC.md`, and `fixtureVersion` 33 adapter manifests. Wire 1.11.0 unchanged. |
| Previous release | `v1.18.2` (2026-12-14) | **IPv6 Host normalization, §14.3 opt-in trust boundary, and dependency/CI hardening.** `path-origin.ts` normalizes bracketed `[::1]` hosts via `originHost()` (`loopback-ipv6-control`), `spec/SPEC.md` §14.3 requires explicit host/user opt-in (`TOKENSAFE_OUMV_ALLOW_REPO_BUILD=1` or `~/.tokensafe/oumv.json`) and argv execution for `oumv/build`, `zod`/`vitest`/`esbuild`/`vite` are updated to patched releases with `--frozen-lockfile` and SHA-pinned GitHub Actions. `fixtureVersion` 33, wire 1.11.0 unchanged. |
| Previous release | `v1.18.1` (2026-12-13) | **A cancel is certified on hosts that cannot serve two frames at once.** `cancel-active-build-is-cancelled` now repeats its attempt a bounded five times with a fresh `requestId`: PHP's built-in server can hand the cancel to the same worker that is blocked in the build, which made the `php -S` wire probe red about one run in three through no fault of the adapter. A cancel that never works still fails and the report names every attempt's answer. No fixture, schema or case id changed; `fixtureVersion` 33, wire 1.11.0 unchanged. Inherits v1.18.0: two write claims are certifiable (`crashCases` kill-during-write, opt-in `If-Match` lease) and one guard is corrected (a credential MAY skip the loopback `Host` check). |
| Previous release | `v1.18.0` (2026-12-12) | **Two write claims are certifiable and one guard is corrected.** The `crashCases` family proves kill-during-write from the host side — `oumv-certify --crash-command` launches the runtime, kills it mid-write and reads the file back — and the per-path `If-Match` lease lets a single edit carry its `expectedVersion` in the header under the same guard order (`-32001` stale, `-32602` when it disagrees with the parameter). `fixtureVersion` 33, wire 1.11.0 unchanged. |
| Previous release | `v1.17.17` (2026-12-03) | **The contract packages agree on `understand`.** `ImpactResult`/`CausalityResult` have one shape across `@oumv/protocol`, `@oumv/schema` and the conformance reference runtime, and `ContractParity` now covers the result pair, so drift becomes a `tsc` error. The certifier help names the wire-1.11 `X-OUMV-Auth-Token` header, the SSE client joins multi-line `data:` per spec, `preview` rejects `edits` mixed with single-edit fields, and the cancel case waits for an observable in-flight build instead of racing a fixed timer. Inherits v1.17.16: **The path/origin decisions have one reference.**
| Previous release | `v1.17.16` (2026-12-03) | **The path/origin decisions have one reference.** §12.1 and `fixtures/path-origin-vectors.json` pin every allow/deny vector to the conformance case that proves it; `packages/conformance/src/path-origin.ts` is the executable reference. Inherits v1.17.15: wire 1.11.0 makes sessions mandatory where metered, binds them to the auth token and renames the credential header to `X-OUMV-Auth-Token`. |
| Previous release | `v1.17.15` (2026-12-02) | **Sessions are metered and bound to the auth token.** Wire 1.11.0 makes a `sessionId` mandatory wherever the runtime advertises `sessions.rateLimit`/`idempotency` (`-32011 session_required`), binds each session to the SHA-256 of the handshake credential, renames the credential header to `X-OUMV-Auth-Token` and the §9.2 descriptor field to `authToken`; `fixtureVersion` 30 adds `apply-edit-batch-stale-lease-refused`. |
| Previous release | `v1.17.14` (2026-12-02) | **The reason registry is part of the document.** §5.1.1 is generated from `schemas/errors.json` and `errors-spec.test.ts` cross-checks every code and reason on CI. Inherits v1.17.13: wire 1.10.0 makes `runtimeInfo.workspaceRoot` and `scope.dispatch` required; `fixtureVersion` 29. |
| Previous release | `v1.17.12` (2026-12-02) | **The wire names the MUSTs it already enforced.** Wire 1.9.0 covers policy-first guard order, mandatory `mode`, `negotiatedVersion`, rate-limit budgets, `-32008` reasons and the credential boundary; `fixtureVersion` 28. |
| Earlier | `v1.17.6` (2026-12-02) | **Idempotent replay and rename conflicts are certifiable.** `idempotency-key-replays` creates a file twice with one key and requires the cached result; `rename-over-existing-rejected` requires `-32001`. |
| Earlier registry release | `v1.17.3` (2026-12-01) | **The error registry names the reasons runtimes already send.** Registry v3 adds `idempotency_key_reused`, `origin_not_allowed`, `host_not_allowed`, `token_required_non_loopback`, `timeout`, `cancelled` and `request_id_required`. |
| Earlier | `v1.17.2` (2026-12-01) | **The Host/Origin guard is certifiable.** The opt-in `crossSiteCases` family proves that a foreign or `null` `Origin` is refused, a DNS-rebinding `Host` is refused unless allowlisted, and a loopback request with neither header still answers; `oumv-certify --cross-site` runs it. |
| Document revision | `v1.40-canonical` | The revision of `spec/SPEC.md`; see the changelog in that file. v1.40 adds kill-during-write, the per-path `If-Match` lease and the credential-implies-no-`Host`-check rule (§2.2/§12), names `multi_step_unsupported` and declares `componentId`; v1.38 pins the idempotencyKey conflict and the handshake semver rules. |
| Wire `protocolVersion` | `1.11.0` | Sent in `oumv/handshake`. A runtime MUST echo the version it actually serves; clients accept a matching MAJOR. |
| Fixtures | `fixtureVersion 33` (49 ordered + 2 push + 30 capability + 4 session + 3 auth + 3 browser + 2 policy + 1 absence + 2 discovery + 13 wire + 5 cross-site + 2 timeout + 2 production + 2 lease + 1 crash case) |

These axes move independently by design: the current tree ships document revision v1.37-canonical,
wire version 1.11.0 and fixture set v33. A v1.0 adapter stays valid for the capabilities it
declares — new methods answer `-32601` where unimplemented. Implementations negotiate the
**wire** version, never the document revision.

---

## Protocol Specification

Read the complete RFC specification in [spec/SPEC.md](https://github.com/tokensafe-dev/oumv/blob/main/spec/SPEC.md).

---

## License

| Artifact | License |
| :--- | :--- |
| Implementations (`packages/`, `schemas/`, `examples/`) | [Apache-2.0](LICENSE) |
| Specification text (`spec/SPEC.md`) and conformance fixtures (`fixtures/`) | [CC-BY-4.0](spec/LICENSE) |

Apache-2.0 adds an express patent grant (§3), terminates that grant for anyone who sues over
the software, and explicitly excludes trademark rights (§6) — so the code stays open while
the name does not. CC-BY-4.0 lets anyone quote, translate, and implement the spec with
attribution; implementing the protocol neither requires nor grants the code license.

The name "OUMV Certified" and certification reports signed by the maintainers are marks and
are not licensed by either grant. Usage rules, including the certification program and the
fork/package-naming boundaries: [TRADEMARK.md](TRADEMARK.md).
