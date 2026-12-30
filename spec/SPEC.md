# The OUMV Protocol Specification (v1.40-canonical)
**The Universal Agent-Runtime Protocol (UARP)**

- **Date**: 2026-11-22 (v1.0 draft) · 2026-11-26 (v1.0.0 frozen; document revision v1.4-canonical) · 2026-11-26 (v1.1.0; revision v1.5-canonical, wire `protocolVersion` 1.2.0) · 2026-11-27 (v1.2.0; revision v1.6-canonical, wire `protocolVersion` 1.3.0) · 2026-11-27 (v1.3.0; revision v1.7-canonical, wire `protocolVersion` 1.4.0) · 2026-11-27 (v1.4.0; revision v1.8-canonical, wire `protocolVersion` 1.5.0) · 2026-11-27 (v1.5.0; revision v1.9-canonical, wire `protocolVersion` 1.6.0) · 2026-11-28 (revision v1.10-canonical: transport auth contract codified, wire `protocolVersion` 1.6.0 unchanged) · 2026-11-28 (revision v1.11-canonical: read-only deployments drop mutating methods from the registry instead of refusing them, wire `protocolVersion` 1.6.0 unchanged) · 2026-11-28 (revision v1.12-canonical: the browser bridge — `mutate.ephemeralDispatch` and `verify.surfaceDiff` for server runtimes with a live page attached, wire `protocolVersion` 1.6.0 unchanged) · 2026-11-28 (revision v1.13-canonical: the workspace-policy refusal is codified — `permissions.query: false` keeps `oumv/query` registered and answers `-32007` with `data.reason="query_disabled"`, proven by the opt-in `policyCases` family, wire `protocolVersion` 1.6.0 unchanged) · 2026-11-28 (revision v1.14-canonical: `occ-conflict-rejected` sends the adapter's own `${EDIT_CONTENT}` — under the normative guard order a stale version answers `-32001` only when the replacement compiles, so the fixture no longer encodes OCC-before-syntax; `fixtureVersion` 17, wire `protocolVersion` 1.6.0 unchanged) · 2026-11-28 (revision v1.15-canonical: single-edit `oumv/applyEdit` takes an optional `verify` — the runtime dispatches that `oumv/verify` request after the write and answers `verify` or `verifyError` without ever rolling the edit back; `mutate.inlineVerify` capability; a `-32009` patch-hunk miss adds `data.nearest`/`data.suggestedWindow`; wire `protocolVersion` 1.7.0, `fixtureVersion` 18) · 2026-11-29 (revision v1.16-canonical: `-32012 RATE_LIMITED` is no longer reserved — a runtime that advertises `capabilities.sessions.rateLimit` enforces a per-session request budget negotiated at handshake (`rateLimitRequests` → `rateLimit {requests, windowSeconds}`, tighter never looser) and refuses the exceeding call before it takes effect; `fixtureVersion` 19, wire `protocolVersion` 1.8.0) · 2026-11-29 (revision v1.17-canonical: erratum — §10.2 names `fixtureVersion` 19, the §10.3 example reports wire 1.8.0 on fixtures 19, and §1 lists the adapters that actually ship; wire `protocolVersion` 1.8.0 and `fixtureVersion` 19 unchanged) · 2026-11-30 (revision v1.18-canonical: the negative contract is codified — a request that needs an unadvertised capability is refused with `-32006` and `data.reason="capability_not_advertised"`, never silently executed; proven by the new opt-in `absenceCases` family and `fixtureVersion` 20; wire `protocolVersion` 1.8.0 unchanged) · 2026-11-30 (revision v1.19-canonical: the §9.2 discovery registry and the §2.2 transport edge cases become conformance families — `discoveryCases` prove the per-workspace descriptor (profile entry, URL, mode 0600, preserved sibling) and `wireCases` prove malformed JSON, invalid request, batches, notifications, Content-Type 415 and `maxBodyBytes` 413; §2.3 bounds the SSE per-client buffer; `fixtureVersion` 21, wire `protocolVersion` 1.8.0 unchanged) · 2026-11-30 (revision v1.20-canonical: the JSON-RPC envelope is pinned — an object or array id is an invalid request (-32600) and the error replies with id null, a null id is a valid request whose response echoes null, and params when present must be an object (null or an array is -32602); fixtureVersion 22, wire protocolVersion 1.8.0 unchanged) · 2026-12-01 (revision v1.21-canonical: conformance and security hardening — a read-write runtime must advertise `mutate.occ` to certify Level 2, a certificate with a `notRun` family or a dropped gated case is not a pass, loopback runtimes check `Host`/`Origin` against DNS rebinding, an `idempotencyKey` is bound to its request, the policy guard runs first, and the published JSON Schemas accept the common request fields, a `null` id and notifications; wire `protocolVersion` 1.8.0 and `fixtureVersion` 22 unchanged) · 2026-12-01 (revision v1.23-canonical: the unknown-fields contradiction is resolved in favour of the published schemas — request and response objects are closed, an undeclared field is not part of the contract and a runtime MAY answer `-32602`; wire `protocolVersion` 1.8.0 and `fixtureVersion` 23 unchanged) · 2026-12-01 (revision v1.22-canonical: `mode` is mandatory when `symbol`, `hunks` or `renameTo` is present — a request carrying one of them without `mode` (or with `mode="replace"`) answers `-32602` with `data.reason="mode_required_with_symbol"`/`"mode_required_with_hunks"`/`"mode_required_with_rename_to"` instead of ignoring the field and overwriting the whole file; the preview shares the rule; `fixtureVersion` 23, wire `protocolVersion` 1.8.0 unchanged) · 2026-12-01 (revision v1.24-canonical: the §12 `Host`/`Origin` guard becomes certifiable — the opt-in `crossSiteCases` family proves the refusal of a foreign or `null` `Origin` and of a DNS-rebinding `Host` unless allowlisted, plus the loopback control that still answers; wire `protocolVersion` 1.8.0 and `fixtureVersion` 23 unchanged) · 2026-12-01 (revision v1.25-canonical: the error-code registry is completed — registry version 3 names `idempotency_key_reused`, `origin_not_allowed`, `host_not_allowed`, `token_required_non_loopback`, `timeout`, `cancelled` and `request_id_required`; wire `protocolVersion` 1.8.0 and `fixtureVersion` 23 unchanged) · 2026-12-01 (revision v1.26-canonical: `oumv/handshake` answers `negotiatedVersion` — the client's requested MINOR when the runtime serves it, else `protocolVersion` — so both sides agree on the version they will speak; wire `protocolVersion` 1.8.0 and `fixtureVersion` 23 unchanged) · 2026-12-02 (revision v1.27-canonical: the OCC race is certifiable — `fixtureVersion` 24 adds `occ-parallel-single-winner`, which fires four identical edits at once and requires one success and three -32001 answers, plus a runner `parallel` primitive (and `idempotencyReplay`); wire `protocolVersion` 1.8.0 unchanged) · 2026-12-02 (revision v1.28-canonical: idempotent replay and rename conflicts are certifiable — `fixtureVersion` 25 adds `idempotency-key-replays` (one key, cached result) and `rename-over-existing-rejected` (`-32001`); wire `protocolVersion` 1.8.0 unchanged) · 2026-12-02 (revision v1.29-canonical: the opt-in `timeoutCases` family proves `timeoutMs` — a build whose budget is smaller than the command's runtime must answer `-32008` with `data.reason="timeout"`; run only with `oumv-certify --timeout-cases`; wire `protocolVersion` 1.8.0 and `fixtureVersion` 25 unchanged)   · 2026-12-02 (revision v1.30-canonical: the §12 credential boundary becomes certifiable — `fixtureVersion` 26 adds `get-source-refuses-credential-file` and `apply-edit-refuses-credential-file`: `.env` (and the sibling credential names) answer `-32003` instead of being read or written, on read-write and read-only deployments alike; wire `protocolVersion` 1.8.0 unchanged) · 2026-12-02 (revision v1.31-canonical: the remaining session and patch gaps are certified — `fixtureVersion` 27 adds `disconnected-session-is-rejected` (after `oumv/disconnect` the next call answers `-32011` with `data.reason="session_expired"`), `apply-edit-batch-over-16-rejected` (17 edits are refused with `-32011`) and `apply-edit-patch-target-not-unique` (a hunk target that occurs twice answers `-32011` instead of editing one arbitrary occurrence); wire `protocolVersion` 1.8.0 unchanged) · 2026-12-02 (revision v1.32-canonical: the production gate becomes certifiable — `fixtureVersion` 28 adds the opt-in `productionCases` family; a runtime started with `APP_ENV=production` and no explicit acknowledgement must not serve `/__oumv/rpc`, while the same runtime with the session token acknowledged serves the handshake. Run with `oumv-certify --production --locked-url <url>` or write only the gate certificate with `--production-only`; wire `protocolVersion` 1.8.0 unchanged) · 2026-12-02 (revision v1.33-canonical: the wire version moves to `protocolVersion` **1.9.0** — the MUSTs added since 1.8.0 (policy-first guard order, mandatory `mode` with symbol/hunks/renameTo, `negotiatedVersion`, rate-limit budgets, the `-32008` `timeout`/`cancelled` reasons and the §12 credential boundary) are now covered by a minor bump; `fixtureVersion` 28 and the conformance families are unchanged, and the error registry already names `idempotency_key_reused`, `timeout`, `cancelled`, `host_not_allowed` and `origin_not_allowed`) · 2026-12-02 (v1.17.13; revision v1.34-canonical, wire `protocolVersion` 1.10.0 — `runtimeInfo.workspaceRoot` and `scope.dispatch` are now required) · 2026-12-02 (v1.17.14; revision v1.35-canonical — §5.1.1 is generated from `schemas/errors.json` and CI cross-checks the two) · 2026-12-02 (v1.17.15; revision v1.36-canonical, wire `protocolVersion` 1.11.0 — sessions are mandatory wherever the runtime advertises a rate limit or idempotency, a session is bound to the auth token presented in the handshake, and `X-OUMV-Auth-Token` becomes the canonical credential header with `X-OUMV-Session-Token` as a legacy alias) · 2026-12-03 (v1.17.16; revision v1.37-canonical — §12.1 and `fixtures/path-origin-vectors.json` pin the path/origin decisions with a reference algorithm and case mapping; `-32013` stays reserved) · 2026-12-03 (revision v1.38-canonical: an idempotencyKey reused with different params answers `-32001` consistently in prose, registry and the generated table; the handshake schemas pin semver and accept an optional `minVersion`; `fixtureVersion` 31 adds the differing-params conflict and an opt-in active-cancel case) · 2026-12-12 (v1.18.0; revision v1.40-canonical — a runtime that requires a credential on every request MAY skip the `Host` check (§2.2/§12) because a rebinding page cannot attach the header, `multi_step_unsupported` enters the reason registry, `componentId` is declared in the `observe`/`understand` request schemas, and `fixtureVersion` 33 adds kill-during-write, the token-protected `Host` case and the optional per-path `If-Match` lease; wire `protocolVersion` 1.11.0 unchanged)
- **Status**: Stable — v1.21.3 (document revision v1.40-canonical, wire `protocolVersion` 1.11.0, `fixtureVersion` 33)  
- **Author**: Oleg Savelev  
- **Repository**: [github.com/tokensafe-dev/oumv](https://github.com/tokensafe-dev/oumv)

---

## 1. Abstract

The **OUMV Protocol** (Observe, Understand, Mutate, Verify) defines an open, transport-agnostic standard for autonomous AI coding agents to inspect, reason about, modify, and verify running software systems (user interfaces, backend services, APIs) in real time.

Much like the **Language Server Protocol (LSP)** decouples code intelligence from editor implementations, and the **Model Context Protocol (MCP)** standardizes tool calling for LLMs, **OUMV (The Universal Agent-Runtime Protocol)** decouples agent runtime interaction from technology stacks (tokensafe-ui, React, Vue, Solid, Angular; tokensafe-backend, Go, Node, Python, .NET, Spring, PHP, Next.js, Elysia). React, Vue, Solid, Angular, ASP.NET Core, Spring, PHP, Next.js, Elysia (Bun), Flask and Django adapters ship today alongside the Go, Node and Python backends; the protocol is not UI-only and both profiles share one wire contract.

```text
       AI Coding Agent (Claude Code / Codex / Antigravity)
                             │
                             ▼
               [ OUMV Protocol Specification ]
        (Observe · Understand · Mutate · Verify Interfaces)
                             │
            ┌────────────────┴────────────────┐
            ▼                                 ▼
   [ OUMV Frontend Adapters ]        [ OUMV Backend Adapters ]
 (tokensafe-ui, React, Vue,          (tokensafe-backend, Go, Node,
  Solid, Angular)                     Python, .NET, Spring, PHP)
```

---

## 2. Transports & Wire Framing

OUMV is strictly decoupled from transport. An adapter MAY expose:
1. **In-Memory JavaScript/TypeScript Function Calls** (zero serialization overhead for co-located test runners).
2. **JSON-RPC 2.0 over HTTP POST / Server-Sent Events (SSE)** (ideal for local DevServers, e.g. `/__oumv/rpc`).
3. **JSON-RPC 2.0 over WebSocket** (real-time bi-directional event streaming).
4. **Model Context Protocol (MCP) Tools Bridge** (mapping OUMV tools to LLM function declarations).

### 2.1 Protocol Envelope

Every JSON-RPC message conforms to the standard envelope:

```json
{
  "jsonrpc": "2.0",
  "id": "req-101",
  "method": "oumv/observe",
  "params": { ... }
}
```

* **Request correlation (v1.5.0, wire 1.6.0).** A client MAY send
  `params.requestId` (opaque string) on any method. A runtime that accepts it MUST
  echo the value back in the response/error object as `requestId` (top level, next to
  `result`/`error`), so an agent can correlate a late reply with the request it
  cancelled or retried. Runtimes MUST NOT reject an unknown `requestId`.
* **Common request fields (revision v1.21).** `sessionId` (§3), `requestId` (above),
  `timeoutMs` (§3) and `idempotencyKey` (§3) MAY appear in the params of every method.
  They are defined once, as `schemas/oumv-envelope.json#/$defs/CommonParams`, and every
  method schema merges them, so a strict request schema never rejects them.
  `idempotencyKey` is honoured only by `oumv/applyEdit` and `oumv/previewEdit`; other
  methods ignore it.

Success Response:
```json
{
  "jsonrpc": "2.0",
  "id": "req-101",
  "requestId": "op-42",
  "result": { ... }
}
```

Error Response:
```json
{
  "jsonrpc": "2.0",
  "id": "req-101",
  "error": {
    "code": -32001,
    "message": "CONFLICT_DETECTED",
    "data": { ... }
  }
}
```

### 2.2 HTTP binding (MUST for every adapter)

* Endpoint: `POST <base>/__oumv/rpc` (other paths allowed, discovery advertises them).
* Body: one JSON-RPC object **or** an array (batch). Batch responses are arrays in any
  order; notifications (no `id`) get no entry.
* `Content-Type: application/json` required; anything else → `-32600` with HTTP 415.
* HTTP status is **200 for every well-formed request**, including JSON-RPC errors
  (`error` field carries the code). 4xx is reserved for transport failures:
  401/403 auth, 405 wrong method, 413 body too large.
* Auth: `X-OUMV-Auth-Token` or `Authorization: Bearer <token>` (revision v1.36 renamed
  the canonical header; `X-OUMV-Session-Token` remains accepted as a legacy alias until
  the next MAJOR). Loopback development MAY leave it empty; a non-loopback bind MUST
  require it. A refused request is answered
  **before dispatch** with HTTP 401 (missing, invalid, or wrong-scheme credential) or
  HTTP 403 (a non-loopback bind that has no token configured), and the body carries the
  §5.1 registry envelope `{"jsonrpc":"2.0","id":null,"error":{"code":-32007,…}}`; no
  JSON-RPC method runs for it. The refusal semantics are certified by the `authCases`
  family (§10.2).
* Bodies above `maxBodyBytes` (default 8 MiB) → HTTP 413.
* **Host and Origin (revision v1.21, normative).** A runtime bound to loopback MUST
  reject, before dispatch, any request whose `Host` header names something other than a
  loopback literal (`localhost`, `127.0.0.1`, `[::1]`, optionally with the bound port)
  or a hostname the operator configured explicitly, and any request carrying an
  `Origin` header that is not a loopback origin or an explicitly allowed one. The
  refusal is HTTP 403 with the §5.1 envelope (`-32007`, `data.reason="host_not_allowed"`
  or `"origin_not_allowed"`). The same check applies to the SSE `GET` (§2.3) and to the
  WebSocket upgrade request (§2.4), which a browser sends cross-origin without any CORS
  preflight. Without it, a page on any site can rebind its DNS name to `127.0.0.1` and
  drive an unauthenticated loopback runtime — including `oumv/applyEdit` — from the
  victim's browser (§12). A runtime that requires a credential on every request
  (revision v1.40) MAY omit the `Host` check when that credential is present: a
  rebinding page cannot attach the header, so the request is refused by the §2.2
  credential check instead. The `Origin` check still applies to every request that
  carries `Origin`, credential or not. A runtime that leaves the credential optional
  on loopback — the development default — MUST keep the `Host` check.

### 2.3 SSE binding (optional, MUST be advertised)

* Endpoint: `GET <base>/__oumv/events` with `Accept: text/event-stream`.
* Events: `trace` (`oumv/observe` L4 entries), `state` (resource changed),
  `diagnostic` (build/test/tool diagnostics, §2.6), `heartbeat` (every 15 s). Each
  event has an `id:`; reconnecting with `Last-Event-ID` replays from that id. Server
  MAY filter by `?target=` / `?types=`.
* A per-client buffer is **bounded**: when a client stops reading, the server MUST
  close the stream rather than buffer without bound, and the client replays what it
  missed from `Last-Event-ID`. Events MUST NOT be silently reordered or dropped
  while the stream stays open — loss is only ever an explicit disconnect.
* SSE is one-way: requests still go over HTTP (§2.2).

### 2.4 WebSocket binding (optional, MUST be advertised)

* Upgrade on `<base>/__oumv/rpc`; frames are JSON-RPC 2.0 objects (text frames), one
  message per frame; batch arrays allowed. The upgrade request is subject to the §2.2
  `Host`/`Origin` check, and a server MAY fragment a message (RFC 6455 §5.4): clients
  reassemble continuation frames and verify `Sec-WebSocket-Accept`.
* Server-initiated notifications use `"method": "notifications/oumv.trace"` /
  `"notifications/oumv.state"` / `"notifications/oumv.diagnostic"` with
  `params.sessionId`.
* After `oumv/handshake` the connection is bound to that `sessionId`; closing the socket
  ends the session.

### 2.5 stdio binding (headless adapters/tools)

Newline-delimited JSON-RPC, one object per line, stdout only for responses, diagnostics
to stderr. Used by CLI/MCP bridges; no batching requirement.

### 2.6 Diagnostics events (v1.5.0, wire 1.6.0)

A runtime that compiles, transforms or hot-reloads code SHOULD publish structured
diagnostics on the push transports (§2.3 event type `diagnostic`, §2.4 notification
`notifications/oumv.diagnostic`) instead of leaving the agent to re-run a blind
edit → run → parse loop. A `diagnostic` event payload is:

```json
{
  "severity": "error" | "warning" | "info",
  "source": "build" | "test" | "hmr" | "tool",
  "file": "src/App.tsx",
  "line": 12,
  "message": "Cannot find name 'orders'.",
  "tool": "vite",
  "ts": 1764249600000
}
```

* `file`/`line`/`tool` are optional; `severity`, `source` and `message` are required.
* Advertising `capabilities.events.diagnostic: true` commits a runtime to forwarding
  build/HMR failures it already observes; it does NOT require running a compiler.
* Diagnostics are observations, not verification: they never substitute `oumv/verify`.

---

## 3. Session Lifecycle & Capability Negotiation

A session begins with `oumv/handshake` and ends with `oumv/disconnect` or a TTL expiry.

* The runtime issues `sessionId` (opaque string, unique per workspace) in the handshake
  result together with `ttlSeconds` (default 3600). The agent sends it back as
  `params.sessionId` on every call; a runtime MAY accept calls without it (stateless
  mode) but MUST then treat capabilities as re-negotiated per call.
* **Sessions are mandatory where the runtime meters them (revision v1.36, wire 1.11.0).**
  A runtime that advertises `capabilities.sessions.rateLimit` MUST require
  `params.sessionId` on every method except `oumv/handshake` and `oumv/disconnect`; a
  call without one answers `-32011 VALIDATION_FAILED` with
  `data.reason="session_required"`. A runtime that advertises
  `capabilities.sessions.idempotency` MUST apply the same rule to any request carrying
  `idempotencyKey`. A stateless caller is only allowed by a runtime that advertises
  neither capability.
* **The session is bound to the auth token (revision v1.36, wire 1.11.0).** The runtime
  records a SHA-256 fingerprint of the credential presented in the handshake (the empty
  string for a tokenless loopback handshake) and MUST answer `-32011` with
  `data.reason="session_expired"` when a later call presents that `sessionId` with a
  different credential — the same answer as an unknown id, so a leaked id alone is
  useless and a token rotation ends its sessions. A runtime with one configured token
  satisfies this by comparing the configured token's fingerprint.
* Concurrent sessions per workspace are allowed; mutations are serialised by OCC, not by
  session locks. Two writers that present the same `expectedVersion` are serialised by the
  atomic write and the version compare: exactly one wins, the other answers `-32001` and
  MUST NOT leave partial bytes. A process death during an `applyEdit` MUST leave either the
  previous file or the complete new file, never a mix.
* `notifications/oumv.trace` and other server-initiated messages are only sent on
  transports that support them (SSE, WebSocket); see §2.1.
* An expired or unknown `sessionId` MUST return `-32011 VALIDATION_FAILED` with
  `data.reason = "session_expired"` — the agent re-handshakes.
* A batch is one request: the session is validated once, before any entry. An expired
  session therefore answers one `-32011` envelope for the whole batch, and no entry runs.
* **TTL negotiation (v1.4.0, wire 1.5.0).** A client MAY send `sessionTtlSeconds`
  (integer 1..86400) in the handshake. A runtime that advertises
  `capabilities.sessions.ttlSeconds` MUST clamp the request to that range, issue the
  session with the granted lifetime and answer the granted value as `ttlSeconds`; a
  runtime that does not advertise it ignores the field and serves its own default. The
  granted `ttlSeconds` is what a client may rely on, not the requested value: a client
  that needs a short session MUST verify the echo (the `expired-session-is-rejected`
  case does exactly that before waiting).
* **Request correlation & timeouts (v1.5.0, wire 1.6.0).** `params.requestId` (§2.1)
  correlates replies with requests. Any method MAY carry `params.timeoutMs` (integer
  > 0); a runtime that cannot finish within the budget MUST answer
  `-32008 RUNTIME_UNAVAILABLE` with `data.reason = "timeout"` (and echo `requestId`)
  rather than leave the request open indefinitely — a partial write MUST be rolled
  back per §4.3 before answering. Without `timeoutMs` the runtime applies its own
  default; no transport may block a batch beyond `maxBodyBytes`-scale processing time.
* **Cancellation (v1.5.0, wire 1.6.0).** A runtime that advertises
  `capabilities.sessions.cancel` accepts `oumv/cancel`:

  Request: `{ "requestId": string }` (or `{ "target": "last" }` for the most recent
  in-flight request on this session) →
  ```json
  { "cancelled": true, "requestId": "op-42" }
  ```
  A request that already finished answers `{ "cancelled": false, "finished": true }`.
  Cancellation is cooperative: a mutating request cancelled mid-write still honours
  the §4.3 atomicity rules (rollback what was written, then answer the original
  request with `-32008` `reason="cancelled"`). An unknown `requestId` is
  `{ "cancelled": false }` — cancellation is best-effort by design, never an error.
  `requestId` is an input correlator for `oumv/cancel`; a runtime MAY echo it, but the
  contract does not require the echo on either the cancel answer or the cancelled request.
* **Idempotency (v1.5.0, wire 1.6.0).** `oumv/applyEdit` and `oumv/previewEdit` MAY
  carry `params.idempotencyKey` (opaque string). A runtime that accepts it keeps a
  per-session map key → final result: a retry with the same key returns the FIRST
  result verbatim (same `status`, same `newVersion`) instead of re-applying the edit
  or answering `-32001` because the bytes already changed. Keys MUST be scoped to the
  session and MAY be pruned after the TTL; advertising the behaviour is
  `capabilities.sessions.idempotency`. Without a key, retries keep the plain OCC
  semantics.
  **A key is bound to its request (revision v1.21).** The runtime stores, next to the
  first result, a hash of the request it answered: the method plus its params with the
  common fields (`sessionId`, `requestId`, `timeoutMs`, `idempotencyKey`) removed,
  serialised canonically (object keys sorted, no insignificant whitespace). A retry whose
  hash matches replays the first result; the same key with a different hash — another
  path, other bytes, another `expectedVersion`, or `previewEdit` versus `applyEdit` — is
  refused with `-32001` and `data.reason="idempotency_key_reused"`, and nothing runs.
  Replaying the first result for a different edit would report a write that never
  happened.
* **Per-session request limit (revision v1.16, wire 1.8.0).** A runtime that advertises
  `capabilities.sessions.rateLimit` enforces a request budget per session: at most
  `requests` calls per rolling `windowSeconds`. The default is the runtime's own; a
  client MAY send `rateLimitRequests` (integer 1..10000) in the handshake to ask for a
  **stricter** budget than the default, and the runtime MUST clamp it to that range and
  answer the granted budget as `rateLimit: {requests, windowSeconds}`. The granted
  value is what the client may rely on, never the requested one — a budget can only
  tighten, never loosen, because the limit exists to protect the runtime from the
  client.
  Once the budget is exhausted the runtime MUST answer `-32012 RATE_LIMITED` with
  `data.reason = "rate_limited"` and `data.retryAfterMs` (milliseconds until the
  current window ends) **before** dispatching the method; the call MUST NOT take
  effect. Expiry is answered first: an expired session is `-32011` (§3) even when its
  budget is also exhausted. `oumv/handshake` never consumes the new session's budget.
  A runtime that enforces no limit omits `capabilities.sessions.rateLimit`, ignores
  `rateLimitRequests`, omits `rateLimit` and never emits `-32012`. The
  `rate-limited-answers-retry-after` fixture proves the whole chain: handshake with
  `rateLimitRequests: 3`, three allowed calls, the fourth refused with
  `-32012`/`rate_limited`.

### 3.1 Handshake (`oumv/handshake`)

Upon establishing a connection, the agent and runtime exchange capabilities:

**Client Request:**
```json
{
  "protocolVersion": "1.7.0",
  "clientInfo": { "name": "Antigravity", "version": "2.0.0" },
  "supportedTransports": ["http", "memory"],
  "sessionTtlSeconds": 900,
  "rateLimitRequests": 120,
  "requestedCapabilities": {
    "observe": { "levels": ["L0", "L1", "L2", "L3", "L4"], "formats": ["yaml", "json"] },
    "understand": { "causality": true, "signalsGraph": true },
    "mutate": { "occ": true, "syntaxGuard": true, "multiFile": true, "preview": true, "ephemeralDispatch": true, "inlineVerify": true },
    "verify": { "multiMetric": true, "surfaceDiff": true, "build": true },
    "index": { "symbols": true },
    "observeQuery": { "readOnly": true }
  }
}
```

**Server Response:**
```json
{
  "protocolVersion": "1.8.0",
  "profile": "frontend",
  "sessionId": "sess-4f2a…",
  "ttlSeconds": 900,
  "rateLimit": { "requests": 120, "windowSeconds": 60 },
  "runtimeInfo": { "name": "tokensafe-ui", "version": "0.1.28", "workspaceRoot": "/Users/me/app" },
  "capabilities": {
    "observe": { "levels": ["L0", "L1", "L2", "L3", "L4"], "formats": ["yaml", "json"] },
    "understand": { "causality": true, "signalsGraph": true },
    "mutate": { "occ": true, "syntaxGuard": true, "multiFile": true, "preview": true, "ephemeralDispatch": true, "inlineVerify": true },
    "verify": { "multiMetric": true, "surfaceDiff": true, "build": true },
    "index": { "symbols": true },
    "observeQuery": { "readOnly": true },
    "events": { "diagnostic": true },
    "sessions": { "ttlSeconds": true, "cancel": true, "rateLimit": true },
    "transports": ["http", "sse", "ws"]
  }
}
```

**Negotiation rules (normative).**

1. `protocolVersion` is the version the runtime actually implements; a runtime MUST NOT echo a version it does not serve.
2. `profile` MUST be `"frontend"` or `"backend"` (spec §7). A runtime serving both reports the profile of the surface the agent is attached to.
3. A runtime MUST either honour `requestedCapabilities` (returning only the requested capabilities it implements) or return the full implemented set and omit the rest. It MUST NOT advertise a level, method or capability it cannot serve: over-claiming is a conformance failure (§10).
4. `requestedCapabilities` is advisory. Runtimes that cannot negotiate (older adapters) return their static capability set, and the agent MUST treat absent keys as unsupported.
5. **A capability that is not advertised is not registered.** When a runtime runs without a capability (`capabilities.mutate`, `verify`, `observe` or `understand` absent or empty), the methods that capability covers MUST NOT be in its dispatch table, and a call to one of them MUST answer `-32601 METHOD_NOT_FOUND` like any unknown method. Refusing a registered method with `-32007` is reserved for transport auth (§12) and for workspace policy on a method the runtime does register (`permissions.query: false`, §14.2); gating absence behind `-32007` is a conformance failure. A read-only deployment (§8.5) MUST also advertise `capabilities.readOnly: true`, so a client never mistakes absence for an older adapter that merely lacks the method.
6. **`mutate.inlineVerify` (v1.6, wire 1.7.0).** A runtime advertises `capabilities.mutate.inlineVerify: true` only when it registers `oumv/applyEdit` AND accepts the optional `verify` object on the six single-edit variants (§4.3). A read-only deployment never advertises it, because it never registers `applyEdit` (§8.5). Since revision v1.18 a runtime that recognises the `verify` field but does not advertise `mutate.inlineVerify` MUST refuse the request with `-32006` and `data.reason="capability_not_advertised"` before any guard runs — the negative contract of rule 5: a parameter whose capability is not advertised is never silently ignored, because the edit would then be written without the verification the client asked for. Only a runtime that predates the field (wire < 1.7.0) ignores it as an unknown field (§4 preamble); a client therefore MUST still gate post-write verification on the advertised capability.

---

## 4. The Four Pillars

All payloads below are **normative**. Field names are exact and objects are **closed**:
the published JSON Schemas set `unevaluatedProperties: false`, so a field that is not
declared for the method (or for the selected `mode` variant) is not part of the
contract. A client MUST NOT send an undeclared field; a runtime MAY answer it with
`-32602` and MUST NOT depend on one. A runtime MUST NOT emit the deprecated aliases
listed in §4.7.

### 4.1 OBSERVE (`oumv/observe`)

Request: `{ "level": "L0"|"L1"|"L2"|"L3"|"L4", "format": "json" (default), "target": string?, "componentId": string?, "limit": integer?, "cursor": string? }`

`target` and `componentId` are both optional and complementary: a caller that already
has the mounted component's id (a browser bridge or a framework hook) sends
`componentId` instead of wrapping it as `target: "component:<id>"` (§4.6). A runtime that
accepts one MUST accept the other for the same component, and MUST NOT refuse a request
that carries both when they name the same component.

Response envelope (all levels):
```json
{ "level": "L2", "format": "json", "data": { ... }, "tokenEstimate": 80, "evidence": { "provenance": "runtime", "sourceAdapter": "go-gin", "confidence": "confirmed" } }
```

`data` per level and profile:

| Level | Backend profile | Frontend profile |
| :--- | :--- | :--- |
| L0 | `{status: "HEALTHY"\|"DEGRADED"\|"ERROR", uptimeSeconds, goroutines?, memoryAllocMB?, activeRoutes, errorCount1m}` | `{route, mountedRoots[], errorCount, loading}` |
| L1 | `{endpoints: [{method, path, handlerName, middlewares?}], hasMore?, nextCursor?}` | `{elements: [{id, tag, role?, label?, action?}], hasMore?, nextCursor?}` |
| L2 | `{target, method?, path?, handlerName?, requestDTO?, responseDTO?, middlewares?, note?}` | `{target, componentId, propsSchema?, actions[], effects[], contracts[]}` |
| L3 | `{path, symbol?, source, version: "sha256:…", startLine, endLine}` | same, `path` = component file |
| L4 | `{target?, traces: [{method, path, route?, handler?, statusCode, durationMs, timestamp}], traceCount, note?, hasMore?, nextCursor?}` | `{target?, events: [{type, signal?, value?, timestamp}], count, hasMore?, nextCursor?}` |

Rules: `target` is required for L2/L3; a target that cannot be resolved is `-32009`.
`limit` and `cursor` page L1/L4 collections: `limit` is the maximum number of items
returned (the adapter may cap it), `cursor` is the opaque `nextCursor` from a previous
response. When a page is truncated the response MUST carry `hasMore: true` and a
`nextCursor` string; the last page carries `hasMore: false` and no cursor. Adapters that
return a collection in one response MAY omit both fields (that means "complete").
`tokenEstimate` is the number of tokens in the returned `payload`/`data` under the
adapter's documented tokenizer — never an estimate of the whole conversation. It is
advisory (agents use it to budget an observation before making it) and MUST be omitted
rather than guessed when the adapter has no calibrated tokenizer.
`format` is a rendering hint: an adapter MAY return an additional `payload` string when
`format` is `"yaml"` — the same information as `data`, rendered for token efficiency.
`data` stays structured in every format, so an agent never has to parse YAML to act.
`version` at L3 MUST be `"sha256:" + sha256(bytes of the whole file)`, independent of the
returned slice: it is the OCC token, so a windowed or symbol-scoped read still guards a
whole-file mutation. `startLine`/`endLine` describe the bytes actually returned. An empty
collection MUST be returned as `[]` with a `note`, never as an error.

* **Result versioning (wire 1.6.0).** Every observe answer carries
  `workspaceVersion` — a digest over the workspace inventory. A caller MAY send
  `params.ifVersion`: on match the runtime answers the short envelope
  `{level, format, unchanged: true, workspaceVersion}` (the cached copy is still
  fresh); on mismatch `-32010 STALE_RESOURCE_VERSION` with
  `data.reason = "stale_version"` and `data.current` — the caller refetches
  without `ifVersion`. `understand` honours the same handshake (§4.2).

### 4.2 UNDERSTAND (`oumv/understand`)

Request: `{ "query": "impact"|"causality"|"why_state"|"dependencies"|"signals", "target": string?, "componentId": string? }`

`componentId` is the observe alias of §7.4: a `target` and a `componentId` that name the
same component are interchangeable, and a request must carry at least one of them.

Impact:
```json
{ "query": "impact", "target": "GET /api/orders",
  "impact": { "target": "GET /api/orders", "affectedSymbols": ["handler.CreateOrder"], "breakingRisk": "LOW"|"MEDIUM"|"HIGH"|"UNKNOWN",
              "summary": "…", "observed": false, "evidence": { "provenance": "static", "sourceAdapter": "go-gin", "confidence": "probable" } } }
```
Causality / why_state:
```json
{ "query": "causality", "target": "GET /api/orders",
  "causality": { "target": "GET /api/orders", "observed": true, "traceCount": 3, "traceChain": ["GET /api/orders", "handler.CreateOrder"],
                 "statusCode": 500, "latencyMs": 12.4, "rootCause": "…", "note": "…", "evidence": { "provenance": "runtime", "sourceAdapter": "go-gin", "confidence": "confirmed" } } }
```
`observed=false` MUST come with `note` explaining what evidence is missing; a runtime that
never observed an execution MUST NOT return a root cause.

### 4.3 MUTATE — source (`oumv/getSource`, `oumv/applyEdit`)

`getSource`: request `{path, symbol?, startLine?, endLine?, ifVersion?}` →
`{path, symbol?, source?, unchanged?, version, startLine, endLine}`.
`startLine`/`endLine` return a 1-based inclusive window (an `endLine` past EOF is clamped);
the `version` is still the sha256 of the whole file, so OCC never depends on the window.
`ifVersion` is the dedup pointer: when the file still has that version the adapter MUST
answer `{path, version, unchanged: true}` with **no** `source`, instead of resending bytes
the agent already has. A `symbol` that does not exist in the file is `-32009`; it is never
answered with the whole file under a symbol label.

`applyEdit`: request `{path, symbol?, replacement?, expectedVersion?, mode?: "replace"|"create"|"symbol"|"delete"|"rename"|"patch", renameTo?, hunks?, verify?}` — or the batch envelope `{edits: [{path, mode?, expectedVersion?, replacement?, hunks?}]}` documented below — → 
```json
{ "status": "APPLIED"|"CURRENT", "path": "src/api/orders.go", "symbol": "CreateOrder",
  "newPath": "src/api/orders_v2.go", "newVersion": "sha256:…", "created": true, "deleted": true,
  "hunksApplied": 1,
  "syntaxCheck": { "status": "passed"|"skipped"|"failed", "tool": "go/parser", "error": "…" },
  "backupPath": "/…/.tokensafe/backups/…", "rollbackHint": "…",
  "verify": { "status": "passed", "…": "the oumv/verify response result" },
  "verifyError": { "code": -32601, "message": "METHOD_NOT_FOUND: oumv/verify" } }
```

`mode` selects the mutation (default `"replace"` for a whole-file rewrite). Every
mode keeps OCC and the workspace jail. **`mode` is mandatory whenever `symbol`,
`hunks` or `renameTo` is present**: a request carrying any of them with `mode`
absent or `"replace"` is refused with `-32602` (`data.reason` is
`mode_required_with_symbol`, `mode_required_with_hunks` or
`mode_required_with_rename_to`), because a silent `replace` would ignore the
field and overwrite the file with `replacement`:

* **`replace`** — rewrite an existing file. `replacement` and `expectedVersion` are mandatory.
* **`create`** — write a file that must not exist yet. `expectedVersion` MUST be absent
  (a caller that sends it is asking to replace, not create) and `created: true` is
  returned. Creating a file that already exists is a conflict, never a silent overwrite.
* **`symbol`** — replace only the source range of `symbol` (a function, method or class)
  with `replacement`; the rest of the file is preserved byte for byte. `symbol` and
  `expectedVersion` are mandatory; an unknown symbol is `-32009`. The syntax pre-flight
  runs on the resulting file, not on the fragment alone. This is the mode an agent uses to
  avoid re-emitting a whole file for a one-line change.
* **`patch`** — splice exact snippets into an existing file. `hunks` is an array of
  `{target, replacement, startLine?, endLine?, replaceAll?}`, applied **in order to the
  evolving text** so a later hunk matches what the earlier ones produced. `target` is
  matched literally (not as a regex); it MUST occur exactly once in the search range
  unless `replaceAll: true` or `startLine`/`endLine` narrow it to one occurrence. A
  `target` that occurs zero times is `-32009` (`data.reason="target_not_found"`); the
  error carries location hints as additive fields: `data.nearest` — up to 5 best matches
  for the target's first non-empty trimmed line, matched by substring or fuzzy similarity
  as `[{line, text}]` — and `data.suggestedWindow` — `{startLine, endLine}` around the
  best match, so an agent can retry with a real anchor instead of re-reading the file;
  more
  than once is `-32011` (`data.reason="target_not_unique"` with `data.count` and
  `data.lines`). The first failing hunk aborts the whole request with **no bytes
  written** — a patch is atomic per file. `expectedVersion` is mandatory and the syntax
  pre-flight runs on the resulting file. This is the mode for a local fix: the agent
  sends the changed lines, not the file it already observed.
* **`delete`** — remove an existing file. `replacement` MUST be absent
  (`-32011`, `data.reason="replacement_forbidden"`), `expectedVersion` is mandatory, and
  the result carries `deleted: true`. The syntax check is `skipped`; the backup is optional.
* **`rename`** — move `path` to `renameTo`. `renameTo` is mandatory and MUST stay inside
  the workspace (both paths are jail-checked); the target MUST NOT exist (`-32001`,
  `data.reason="target_exists"`); `replacement` MUST be absent; `expectedVersion` is
  mandatory on the source. The result carries `newPath`; a rename never rewrites bytes, so
  the syntax check is `skipped`.

Why `create`/`delete`/`rename` are modes and not separate methods: an agent that cannot
express them through the protocol falls back to shell redirects or `mv`, which bypasses
the workspace jail, the syntax pre-flight and the mutation policy — the four pillars would
have a hole exactly where files enter, leave or move in the repository.

**Multi-file atomic mutation (v1.4.0, wire 1.5.0).** A request whose parameters carry
`edits` instead of top-level `path` is a batch:

```json
{ "edits": [
    { "path": "src/api/orders.go", "mode": "create", "replacement": "…" },
    { "path": "src/api/routes.go", "expectedVersion": "sha256:…", "replacement": "…" },
    { "path": "src/api/util.go", "mode": "patch", "expectedVersion": "sha256:…",
      "hunks": [{ "target": "old()", "replacement": "new()" }] } ] }
```
→
```json
{ "status": "APPLIED",
  "edits": [ { "path": "src/api/orders.go", "newVersion": "sha256:…", "created": true },
             { "path": "src/api/routes.go", "newVersion": "sha256:…" },
             { "path": "src/api/util.go", "newVersion": "sha256:…", "hunksApplied": 1 } ] }
```

`edits` holds 1..16 items; an item's `mode` is `replace` (default), `create` or `patch`
— the single-file modes `symbol`/`delete`/`rename` are `-32006` inside a batch with
`data.editIndex`, because a rename that a later item's path depends on cannot be
staged without ordering assumptions the spec refuses to make. A path may appear only
once (`-32011`, `data.reason="duplicate_path"`).

A batch is **all or nothing**. The runtime MUST validate every item — jail, existence,
`expectedVersion` rules, OCC match, hunk resolution — and syntax-check every staged
result **before writing the first byte**. A failure in item *i* answers with the error
that item alone would produce, plus `data.editIndex: i` and `data.path`; nothing is
written. Only after every item staged cleanly are the files written, in order; if a
write fails after some files were already written, the runtime MUST restore the
already-written files to their previous bytes (and delete created ones) and answer
`-32603 INTERNAL_ERROR` with `data.rolledBack: true` and `data.editIndex`. The result
carries one entry per item, in request order. `mutate.multiFile` advertises the
capability; a runtime that does not advertise it answers `-32006`.

Batch semantics are proven by two cases: `apply-edit-batch-applies-all` (two creates,
both present in the result) and `apply-edit-batch-is-atomic` (second item invalid →
`-32002` with `data.editIndex=1`, and the first path still answers `-32009`).

**Per-path `If-Match` lease (v1.18.0, wire 1.11.0 unchanged).** A mutation MAY carry the
per-path optimistic lease in the transport header instead of the parameter:
`If-Match: sha256:<64 hex>` is read as that path's `expectedVersion` when the request
carries no `expectedVersion` (single edits only — a batch names one version per item and
MUST NOT read the header). The header is a *lease, not a bypass*: it passes through the
same guard order (§4.3) and the same `-32001`/`data.reason="version_mismatch"` answer as
the parameter, so a stale lease never writes. When both are present they MUST agree — a
disagreeing pair is `-32602` (`data.reason="if_match_conflicts_with_expected_version"`),
never a silent preference for one. `create` ignores the header (there is no previous
version to lease), and `delete`/`rename` honour it on their source path. A runtime that
does not read the header simply requires `expectedVersion` as before; the two cases
`apply-edit-if-match-lease-applies` and `apply-edit-if-match-lease-stale-rejected` prove
the read: the first writes with a matching lease, the second must answer `-32001` for a
lease that cannot match. Because honouring the header is a MAY, the pair is an opt-in
family of its own (`leaseCases`, `oumv-certify --if-match-lease`): a runtime that ignores
`If-Match` certifies at its usual level without asking for it, and a report produced
without the flag shows the family as `n/a` rather than pretending to have proven the read.
Because the body alone cannot prove the lease is absent, the
published `ApplyEditReplaceRequest` (and the symbol/delete/rename/patch variants) does not
require `expectedVersion`; a runtime that does not read `If-Match` still refuses a
version-less single edit with `-32011` and `data.reason="expected_version_required"`, and
the fixture keeps sending the parameter everywhere the header is not the subject.

**Kill-during-write (v1.18.0).** The atomicity claim of this section is about the file on
disk, not about the process surviving: a runtime killed between the first and the last
byte of a write MUST leave the *previous* bytes or the *complete new* bytes, never a mix,
and never a truncated file that a later read would accept as source. The runtime achieves
that by writing a sibling temp file and `rename`-ing it over the target (the same
mechanism §9.2 requires for the descriptor); a direct write in place is non-conforming
even when the process usually finishes. The `crashCases` family certifies it from the
host side: the certifier launches the runtime, sends a mutation, kills the process
mid-write (`SIGKILL`, no chance to clean up), and then reads the target from disk. The
launch is opt-in and belongs to the operator, not to the runtime: `oumv-certify
--crash-command <cmd> --crash-workspace <dir>` starts the process (the runtime answers the
`--url` endpoint passed to the same run) and `--crash-readiness-ms` bounds the wait for its
handshake. A run without the flag reports the family as `n/a`, not `notRun`: the probe
never applied, so an incomplete report is not implied — but no certificate claims
kill-during-write atomicity without it.

**Inline verify (v1.6.0, wire 1.7.0).** The six single-edit variants (`replace`, `create`,
`symbol`, `delete`, `rename`, `patch`) MAY carry `verify`, an object with exactly the
`oumv/verify` request params (`target` or `steps`, plus `method?`, `action?`, `payload?`,
`headers?`, `sandbox?`). After the edit is written and its syntax pre-flight has passed,
the runtime dispatches that verify request in the same process and returns its result
alongside the edit:

* `result.verify` is the successful `oumv/verify` response object (§4.5).
* `result.verifyError` is the JSON-RPC error object `{code, message, data?}` when the
  verify dispatch itself failed — for example `-32601` when `oumv/verify` is not
  registered, `-32005` for an unknown action, or `-32008` for an unavailable sandbox.
* Exactly one of the two is present when the request carried `verify`, and neither is
  present when it did not.

The file edit is **NEVER** rolled back because verify failed or errored. The mutation
already succeeded; verification is a separate observation and its verdict travels in
`verify`/`verifyError`, never as the `applyEdit` error. `verify` is not accepted inside
the batch `edits` envelope: a runtime that sees it there MUST answer `-32011`
(`data.reason="verify_not_batchable"`), because a batch is all-or-nothing per file and a
post-write probe has no single file to attach to. The guard order is policy →
boundary → existence → syntax → `expectedVersion` rules → OCC → write → verify, so verify
is guard 7, after the bytes are persisted. `capabilities.mutate.inlineVerify` advertises
the feature (§3.1 rule 6); a runtime that does not advertise it refuses the field with
`-32006` (`capability_not_advertised`).

Normative guards, in this order (first failure wins):

| # | Guard | Error |
| :--- | :--- | :--- |
| 0 | policy allows mutation of this path (workspace `permissions`, §8) | `-32007 PERMISSION_DENIED` |
| 1 | workspace boundary / sensitive path (source and `renameTo`) | `-32003 SECURITY_VIOLATION` |
| 2 | resource exists (`-32009`), or target must not exist for `create`/`rename` (`-32001`, `data.reason="file_exists"` / `"target_exists"`) | `-32009` / `-32001` |
| 3 | syntax pre-flight of the resulting file (`replace`/`create`/`symbol`/`patch`; `skipped` for `delete`/`rename`) | `-32002 SYNTAX_ERROR` |
| 4 | `expectedVersion` rules: present for `replace`/`symbol`/`delete`/`rename`/`patch`, absent for `create`; forbidden `replacement`/`renameTo` fields; `symbol`/`renameTo`/`hunks` required by their mode | `-32011 VALIDATION_FAILED` |
| 5 | `expectedVersion` matches current bytes | `-32001 CONFLICT_DETECTED` |
| 7 | inline verify dispatch (only when the request carried `verify`; runs after the write and never rolls the edit back) | surfaced as `verifyError`, not as an `applyEdit` error |

A request carrying `symbol`, `hunks` or `renameTo` with `mode` absent or
`"replace"` is `-32602 INVALID_PARAMS` with `data.reason="mode_required_with_symbol"`,
`"mode_required_with_hunks"` or `"mode_required_with_rename_to"`. This is a
request-shape check, not a mutation guard: it runs before the guards above and
touches no file, so a `symbol` edit can never silently degrade into a whole-file
`replace` that truncates every other declaration.

The policy guard runs **first** (revision v1.21; it was guard 6 before). A refused
mutation must not tell the caller whether the path exists, whether its replacement
compiles or what version the file has: answered later, guards 1–5 turn a denied write
into an existence, syntax and version oracle for a caller the policy does not trust.
Numbering is kept, so guard 7 is still the post-write verify.

`expectedVersion` is **mandatory** for every mutation of an existing file; a write without
it is never accepted. Backups are the previous bytes; the path is reported in `backupPath`
when the runtime keeps one (`create` has no previous bytes, so no backup). A `symbol` edit
without `symbol` is `-32011` (`data.reason="symbol_required"`); a `rename` without
`renameTo` is `-32011` (`data.reason="rename_to_required"`); a `patch` without `hunks` is
`-32011` (`data.reason="hunks_required"`). A hunk whose `endLine` is past EOF is clamped,
not rejected, and a hunk that changes nothing is reported in `hunksApplied` all the same.

Content is **bytes**: `replacement`, `hunks` and `create` are written verbatim, so a UTF-8
BOM and CRLF line endings outside the patched range survive an edit. OCC versions are the
SHA-256 of the raw bytes (BOM included), never of a normalised string.

### 4.4 Preview (`oumv/previewEdit`) — v1.5.0, wire 1.6.0

A dry-run of `applyEdit`: identical params (single edit or the batch `edits` envelope,
plus the optional `idempotencyKey`/`timeoutMs`), identical guard order — policy →
boundary → existence → syntax pre-flight → `expectedVersion` rules → OCC match — but
**no bytes are written**. The `mode`-required check of §4.3 applies here too: a
preview that carries `symbol`, `hunks` or `renameTo` without `mode` is `-32602`,
never a whole-file diff of a scoped edit. The response is what `applyEdit` WOULD
answer:

```json
{
  "status": "PREVIEW",
  "previews": [
    { "path": "src/a.py", "mode": "replace", "unchanged": false,
      "currentVersion": "sha256:…", "newVersion": "sha256:…",
      "diff": "--- a/src/a.py\n+++ b/src/a.py\n@@ -1 +1 @@\n-old\n+new",
      "syntaxCheck": { "status": "passed", "tool": "python-ast" },
      "wouldApply": true }
  ],
  "applied": false
}
```

* `newVersion` is the sha256 of the would-be bytes; `diff` is a unified diff per file
  (omitted when `unchanged` is true). `wouldApply: false` is a valid, honest result for
  a no-op edit — the guard verdict travelled, nothing else.
* A preview MUST NOT consume the batch's `expectedVersion` protection: it neither
  mutates the workspace nor invalidates another agent's OCC token.
* A runtime that does not implement the method answers `-32601` like any unknown
  method; a runtime that advertises `capabilities.mutate.preview` MUST implement the
  full guard order, not a diff guess. Offline gateways MAY preview whole-file
  replacements locally but MUST label such results with their own provenance (e.g.
  `mode: "OFFLINE_FULL_FILE_PREVIEW"`) rather than implying the runtime verified them.

### 4.5 VERIFY (`oumv/verify`)

Request: `{target, method?, action?, payload?, headers?, steps?, sandbox?}` → 
```json
{ "status": "passed"|"failed", "target": "POST /api/orders", "statusCode": 409,
  "steps": [{ "target": "POST /api/orders", "statusCode": 201, "status": "passed", "responseBody": "…" },
            { "target": "POST /api/orders", "statusCode": 409, "status": "failed", "responseBody": "…" }],
  "diff": { "…": { "before": …, "after": … } }, "surfaceDiff": [{ "op": "attr"|"text"|"visibility", "target": "…", "before": "…", "after": "…" }],
  "timings": { "t_action_ms": 0.1, "t_schema_ms": 0, "t_propagation_ms": 0.2, "t_dom_ms": 0, "t_total_ms": 0.3 },
  "durationMs": 0.3,
  "scope": { "dispatch": "in-process", "checked": ["in-memory dispatch"], "notExecuted": ["real network"], "notSupported": ["browser DOM"] },
  "rolledBack": true, "rollbackStatus": "verified"|"unverified"|"not_applicable",
  "dbDiff": { "rollback": true, "queries": 4, "driver": "sqlalchemy" } }
```
`status` is `passed` iff the dispatched action satisfied the request (HTTP status < 400 for
request targets). `surfaceDiff` is emitted by frontend runtimes and by a backend runtime
with a live browser attached (§7.4); it is never synthesized from static analysis. `rolledBack` MUST only be `true` when a
rollback was observed; otherwise `rollbackStatus` says `unverified` or `not_applicable`.
An adapter must not emit `rolledBack: false` to imply a rollback happened and was verified.

**Transactional sandbox (v1.3.0, wire 1.4.0).** `sandbox: {mode: "rollback"}` asks the
runtime to execute the whole verify — every `step` of a multi-step request — inside one
transaction and roll it back before answering. It is advertised as
`capabilities.verify.sandboxRollback`; a runtime that does not advertise it MUST answer
`-32006` with `data.reason="capability_not_advertised"` and clients MUST NOT send the
parameter. A runtime MUST NOT run an unsandboxed verify in response to the parameter:
the refusal is the only honest answer when the capability is absent. Evidence rules: `rollbackStatus` is
`verified` only when the runtime observed the rollback (Python/Node also report
`dbDiff.queries`, the number of statements executed — never SQL text or parameters);
`unverified` when an engine exists but no rollback was observed; `not_applicable` when
the runtime has no database layer wired. `scope.notExecuted` MUST omit
`"persistent database state"` only when the status is `verified`.

`scope` is mandatory: a verifier MUST state what it did not execute.

**Inline verify (v1.6.0, wire 1.7.0).** The same request object may ride on a single-edit
`oumv/applyEdit` as its optional `verify` field (§4.3). The runtime dispatches it after
the write and reports the result as the edit's `verify`, or the dispatch error as
`verifyError`; either way the edit stands. A runtime that advertises
`capabilities.mutate.inlineVerify` implements both.

**Multi-step verify.** `steps` is an ordered array of request targets
(`{target, action?, payload?, headers?}`) executed in order **against one application
instance**, so state created by an earlier step is visible to later ones. This is how an
agent reproduces a bug that needs two calls (create, then repeat the idempotency key). When
`steps` is present the top-level `target`/`action`/`payload` describe the scenario, not an
extra dispatch. The response carries one `steps[]` entry per request with its own
`statusCode`, `status` and `responseBody`; the top-level `status` is `passed` when every
step was dispatched (a `4xx` inside a scenario is an observation, not a protocol failure).
A runtime that cannot share state across steps MUST reject `steps` with `-32006`
(`data.reason="multi_step_unsupported"`) instead of silently running them isolated.

**Extended verification & fault attribution (optional, backwards-compatible).**
`oumv/verify` accepts optional `expect` (`statusCode`, `fields`, `predicates`, `state`,
`sqlInvariants`), `sandbox.mode: "ephemeral"` (isolated disposable DB/schema permitting
real commits, gated by `capabilities.verify.sandboxEphemeral`), `bypassSandbox`, and
`contractSchema`. Runtimes MAY return `transportStatus` separated from `assertionStatus`
(`passed | failed | not_checked`) and `assertionMismatches[]`, `contractValidation`,
PII-free `dbDiff.tableDiffs` / `dbDiff.constraintViolation` / `deferredChecked` /
`foreignKeysEnabled` / `savepointUsed`, and `faultOrigin` (`application | oumv_adapter |
sandbox`) with fail-open `adapterWarnings[]`.

**Browser telemetry (v1.20.0, optional).** Frontend runtimes and live-browser backends
MAY return `browserTelemetry` on `VerifyResult` with bounded `errors[]` (max 10 items:
`{message?, timestamp?}`), `networkErrors[]` (max 20 items: `{url?, method?, status?}`),
`layoutShift` (`{count?, totalValue?, maxValue?}`), and `aria` (`{landmarks?, liveRegions?,
invalidFields?, unlabeledInteractive?}`). All counters are non-negative numbers/integers.

**Outbound side effects & distributed verify (v1.21.1, optional).** Requests MAY carry
`sideEffects` (`{mode?: "fail_closed" | "record_stub" | "allow", allowHosts?: string[]}`),
`sandboxSession` (distributed sandbox session id propagated via `X-OUMV-Sandbox-Session`),
and `traceparent` (W3C trace context for cross-service correlation). Responses MAY echo
`sandboxSession` and report `sideEffectsCaptured[]` (`{kind: "http" | "broker" | "email" |
"file" | "external", target, method?, topic?, action: "blocked" | "stubbed" | "allowed",
summary?}`) plus `distributedChain[]` (`{service, target, status: "passed" | "failed" |
"unsupported", statusCode?, faultOrigin?: "application" | "oumv_adapter" | "sandbox" |
"unknown", dbDiff?, sideEffectsCaptured?}`).

### 4.6 Target grammar

`target` strings use exactly one of:
* `"METHOD /path"` — backend endpoint (e.g. `"POST /api/orders"`);
* `"/path"` — backend endpoint, method unspecified;
* `"path#symbol"` — source + symbol (`"src/orders.go#CreateOrder"`);
* `"component:<id>"` — frontend component (`"component:CheckoutButton"`).

`componentId` is an accepted alias for `component:<id>`; runtimes MUST NOT require both.

### 4.7 Deprecated aliases (accepted on input, never emitted)

| Canonical | Deprecated alias |
| :--- | :--- |
| `observe.data` | `observe.payload` (string form) |
| `applyEdit.path` | `filePath` |
| `applyEdit.replacement` | `source` |
| `applyEdit` result `status`/`newVersion` | `success`/`version` |
| `verify` result `status` | `success` (boolean) |

Aliases are accepted for one minor version after v1.0 and then removed.

---

## 5. Standard Error Codes

### 5.1 Code table

The canonical registry is [`schemas/errors.json`](../schemas/errors.json) — this
table and the README copy render the same set, and
`packages/protocol/src/errors.ts` is generated from it. Runtimes MUST NOT emit a
code that is absent from the registry.

| Code | Name | Meaning |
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
| **-32010** | `STALE_RESOURCE_VERSION` | A version token carried by the caller no longer matches the versioned resource (static result or OCC token); refetch before retrying. |
| **-32011** | `VALIDATION_FAILED` | Payload violated a contract (incl. missing `expectedVersion`, expired session). |
| **-32012** | `RATE_LIMITED` | Per-session request limit exhausted (`data.reason = "rate_limited"` and `data.retryAfterMs` say when to retry; HTTP 429 may precede dispatch). Activated by revision v1.16 (wire 1.8.0): a runtime that advertises `capabilities.sessions.rateLimit` enforces the budget negotiated at handshake (`rateLimitRequests` → `rateLimit {requests, windowSeconds}`) and refuses the call that would exceed it **before** it takes effect (§3.2). |
| **-32603** | `INTERNAL_ERROR` | Unexpected adapter failure. |

`-32601 METHOD_NOT_FOUND` is the answer for a method the runtime does not register,
including a method whose capability is switched off (§3.1 rule 5). `-32007
PERMISSION_DENIED` is reserved for transport auth (§12) and for a workspace policy
that denies a method the runtime does register (`permissions.query: false`, §8.5,
§14.2).

`error.data.reason` values per code are enumerated in the registry below;
runtimes MAY add more but MUST keep the code's documented meaning.

`-32013` stays unallocated (reserved). Revision v1.37 keeps cancellation on
`-32008 RUNTIME_UNAVAILABLE` with `data.reason="cancelled"` (and `"timeout"` for a
deadline), because a separate `REQUEST_CANCELLED` code would not carry information
the reason does not already have while duplicating `-32008`'s retry semantics; a
future revision may allocate it and would have to move cancellation with a wire
minor bump.

<!-- errors-registry:begin -->
### 5.1.1 Reason registry (generated from `schemas/errors.json`)

Registry version **5**. Every `error.data.reason` a runtime
emits MUST appear below under its code; the CI check (`gen-errors-spec.mjs --check`)
fails when this block and the registry disagree.

| Code | Name | Reasons |
| :--- | :--- | :--- |
| **-32001** | `CONFLICT_DETECTED` | `version_mismatch`, `file_exists`, `target_exists`, `idempotency_key_reused` |
| **-32002** | `SYNTAX_ERROR` | `syntax_error` |
| **-32003** | `SECURITY_VIOLATION` | `path_traversal`, `sensitive_path`, `query_forbidden`, `build_command_not_allowed` |
| **-32004** | `TARGET_NOT_FOUND` | `target_not_found` |
| **-32005** | `ACTION_NOT_FOUND` | `unknown_action` |
| **-32006** | `UNSUPPORTED_CAPABILITY` | `unsupported_level`, `unsupported_query`, `unsupported_mode`, `capability_not_advertised`, `unsupported_protocol_version`, `unsupported_version`, `multi_step_unsupported` |
| **-32007** | `PERMISSION_DENIED` | `mutate_disabled`, `query_disabled`, `policy_denied`, `origin_not_allowed`, `host_not_allowed`, `token_required_non_loopback` |
| **-32008** | `RUNTIME_UNAVAILABLE` | `sandbox_unavailable`, `timeout`, `cancelled` |
| **-32009** | `RESOURCE_NOT_FOUND` | `resource_not_found`, `file_not_found`, `target_not_found`, `patch_target_not_found` |
| **-32010** | `STALE_RESOURCE_VERSION` | `stale_version` |
| **-32011** | `VALIDATION_FAILED` | `expected_version_required`, `session_required`, `session_expired`, `target_not_unique`, `symbol_required`, `rename_to_required`, `hunks_required`, `duplicate_path`, `invalid_batch`, `replacement_forbidden`, `verify_not_batchable`, `request_id_required` |
| **-32012** | `RATE_LIMITED` | `rate_limited` |
| **-32600** | `INVALID_REQUEST` | `invalid_envelope` |
| **-32601** | `METHOD_NOT_FOUND` | `unknown_method` |
| **-32602** | `INVALID_PARAMS` | `missing_target`, `invalid_level`, `invalid_params`, `mode_required_with_symbol`, `mode_required_with_hunks`, `mode_required_with_rename_to`, `if_match_conflicts_with_expected_version` |
| **-32603** | `INTERNAL_ERROR` | `store_failure` |
| **-32700** | `PARSE_ERROR` | `malformed_json` |
<!-- errors-registry:end -->

### 5.2 Method → code mapping

| Method | Conditions |
| :--- | :--- |
| `handshake` | invalid params `-32602`; unsupported protocol version `-32006` |
| `observe` | unknown level `-32006`; unresolvable target `-32009`; missing target for L2/L3 `-32602` |
| `getSource` | boundary `-32003`; missing file or unknown `symbol` `-32009`; policy `-32007` |
| `applyEdit` | §4.3 guard order; a `patch` hunk matching 0 times `-32009` (`target_not_found` with `data.nearest`/`data.suggestedWindow`), more than once `-32011` (`target_not_unique`); `verify` inside a batch `-32011` (`verify_not_batchable`) |
| `previewEdit` | §4.4 guard order, no write; never `-32001` from its own run (no bytes changed) |
| `verify` | missing target `-32602`; sandbox unavailable `-32008`; unknown action `-32005` |
| `build` | command failed to start or timed out `-32008` (`reason="timeout"`); refusal outside declared scope `-32003` |
| `index` | empty/missing `query` `-32602` |
| `query` | non-read-only statement `-32003` (`reason="query_forbidden"`); no DB layer wired `-32006` |
| `cancel` | best-effort — an unknown `requestId` answers `{cancelled: false}`, never an error |
| `understand` | unknown query `-32006`; an unresolvable target returns an empty result with `observed: false` and a `note` (§4.2), because route/model registration is adapter-dependent and "no evidence yet" is a legitimate answer |
| any | malformed body `-32700`; unknown method `-32601`; store failure `-32603` |

### 5.3 `error.data`

Error objects MAY carry `data`; when present it is an object with:
`{ "reason": snake_case_string, ...details }`. `reason` is the machine-readable cause
(`"path_traversal"`, `"expected_version_required"`, `"session_expired"`,
`"unsupported_level"`, `"syntax_error"`, `"target_not_found"`, `"target_not_unique"`,
`"hunks_required"`, `"verify_not_batchable"`, …). Human-readable details belong in
`message`, never in `reason`. A `-32009` patch-hunk miss additionally carries the
`data.nearest` / `data.suggestedWindow` hints described in §4.3.

---

## 6. Resource Model & Evidence Metadata

Every adapter MUST expose resources through the canonical `ResourceReference` model
(JSON Schema: `schemas/resources.schema.json`; TypeScript types: `packages/protocol/src/resources.ts`).
Required fields are `id`, `type`, `name`; the rest are optional and `evidence` is required
whenever the resource was not read from a contract file:

```json
{
  "id": "backend.endpoint:POST:/api/orders",
  "type": "backend.endpoint",
  "name": "POST /api/orders",
  "sourceLocation": { "filePath": "src/api/orders.py", "lineStart": 12, "lineEnd": 40 },
  "versionToken": "sha256:...",
  "evidence": {
    "provenance": "static",
    "sourceAdapter": "tokensafe-graph-engine",
    "confidence": "probable"
  },
  "availableOperations": ["observe", "verify", "applyEdit"]
}
```

### 6.1 Resource Type Namespace

`type` is `"<profile>.<kind>"` (plus project-level `project.*` resource types listed below).
Identifiers are stable across runs: `backend.endpoint:GET:/api/orders`,
`frontend.component:CheckoutButton`. `id` MUST NOT contain version or hash information.


| Domain | Types |
| :--- | :--- |
| Frontend | `frontend.component`, `frontend.route`, `frontend.action`, `frontend.state`, `frontend.effect` |
| Backend | `backend.service`, `backend.endpoint`, `backend.handler`, `backend.middleware`, `backend.dto`, `backend.model`, `backend.operation` |
| Project | `project.dependency`, `project.module`, `project.contract` |

Identifiers MUST be stable within their documented scope. Raw memory addresses, temporary runtime object IDs, or source line numbers MUST NOT be used as globally stable identifiers.

### 6.2 Evidence Metadata

Every discovered relationship or semantic assertion MUST carry provenance:

- `provenance`: `static` · `runtime` · `contract` · `inferred` · `external`
- `confidence`: `confirmed` · `probable` · `unknown`

An `inferred` relationship MUST NOT be presented as a confirmed fact. Adapters MUST NOT fabricate evidence — a rollback, causality edge, or verification that was not actually observed MUST be reported as `unverified` / `notExecuted`, never as successful.

---

## 7. Profiles

A profile fixes the meaning of the shared payloads (§4) for one kind of runtime. Both
profiles implement the same six methods; only the `data` shapes differ (§4.1).

### 7.1 Frontend Profile

Contract of a component (L2): 
```json
{ "target": "component:CheckoutButton", "componentId": "CheckoutButton",
  "propsSchema": { "type": "object", "properties": { "disabled": { "type": "boolean" } } },
  "actions": [{ "name": "submit", "params": { "type": "object" } }],
  "effects": [{ "name": "saveCart", "managed": true }],
  "contracts": [{ "id": "checkout.submit", "constraints": ["disabled when total=0"] }] }
```
L3 `source` is the component file (or symbol slice) with the OCC version of those bytes.
L4 `events` are recorded user/state events with `type`, optional `signal`, `value`, `timestamp`.

`verify` returns `surfaceDiff` for accessibility-relevant changes and `diff` for state.
`rolledBack` applies to optimistic UI updates.

### 7.2 Backend Profile

Contract of an endpoint (L2):
```json
{ "target": "POST /api/orders", "method": "POST", "path": "/api/orders", "handlerName": "handler.CreateOrder",
  "requestDTO": { "type": "object", "properties": { "items": { "type": "array" } } },
  "responseDTO": { "type": "object", "properties": { "id": { "type": "string" } } },
  "middlewares": ["auth", "rateLimit"],
  "note": "DTOs are not reflectable from a mounted router — use L3 for the handler source" }
```
`requestDTO`/`responseDTO` are optional and MUST be omitted when the runtime cannot
reflect them (the `note` then says why). L4 `traces` are recorded executions.
`verify` for a request target returns `statusCode`, `responseBody` in `diff`, and
`rolledBack`/`rollbackStatus` for sandboxed database work (`verified` only with evidence).

### 7.3 Level requirements per profile

| Level | Frontend requires | Backend requires |
| :--- | :--- | :--- |
| 1 | handshake, L0–L1, verify | handshake, L0–L1 (routes/health), verify |
| 2 | L2 contracts, L3 source+OCC, impact, OCC edits, surfaceDiff | L2 endpoint contract, L3 source+OCC, impact, OCC edits |
| 3 | L4 events, signals graph, causality | L4 traces, causality from real traces |

### 7.4 Browser bridge (revision v1.12)

A runtime whose code runs on a server (Node/Next.js, and any backend profile) cannot see
client components by itself. A **browser bridge** closes that gap: a dev-only, same-origin
channel through which a live page registers with the runtime, publishes snapshots and
traces, and accepts commands.

The page registers for a **short-lived bridge session** — an identifier plus a token that
is scoped to that page and expires on its own. The bridge token is never the runtime's
transport token (§12), and the endpoint MUST answer `404` outside development. The
transport direction is: page → runtime for snapshots, traces and results; runtime → page
for `observe`/`verify` commands. Commands are addressed to one bridge session (per tab),
never broadcast to every page that happens to be open.

Two capabilities describe what a bridge unlocks. Both are **optional**, both are advertised
only while the bridge is enabled, and a runtime that has no attached page keeps answering
exactly as it did before:

* `capabilities.mutate.ephemeralDispatch: true` — `oumv/verify` may dispatch an action into
  the live page: a synthetic DOM event (`click`, `input`, `submit`, `focus`) or a
  registered store/component action. *Ephemeral* is the contract: dispatching writes no
  files, consumes no OCC token, and cannot be used as a mutation path — it is an execution
  of the running UI, not an edit of its source.
* `capabilities.verify.surfaceDiff: true` — a `verify` that ran against the page reports
  `surfaceDiff` (§4.5), computed from the interactive surface before and after the action:
  elements that appeared or disappeared, and label/`disabled` changes.

**Normative rules.**

1. A runtime MUST NOT advertise either capability without an enabled bridge. Advertising
   them and then failing a browser target is over-claiming (§10.3).
2. With the bridge enabled but no page attached, a browser-only target (a DOM selector, a
   `component:<id>` reference, an element id) MUST answer `-32008 RUNTIME_UNAVAILABLE`; it
   MUST NOT fall back to a static guess.
3. L0/L1/L2/L4 responses MAY include page data (`browserConnected`, `route`, `elements`,
   `mountedComponents`, `traces`) **only** when a page is attached, and that data MUST be
   marked with `provenance: "runtime"` — page data is evidence, never inference.
4. A bridge session is untrusted input: the runtime MUST validate its token on every
   message, MUST cap stored traces per session, and MUST expire idle sessions.
5. `ephemeralDispatch` never implies file mutation. A runtime that also serves `mutate`
   still owes every §8 guardrail on the file path; a read-only deployment (§8.5) MAY
   advertise `ephemeralDispatch` — reading and exercising the running UI is observation.

---

## 8. Mutation Policy

OUMV follows an **enabled-by-default with mandatory guardrails** policy for development workspaces:

1. **Out of the box**: on a newly integrated project, Observe and Mutate are immediately usable with zero configuration. Zero-config adoption is a core product requirement — safety comes from guardrails, not from opt-in settings.
2. **Mandatory guardrails** (applied automatically by every runtime):
   - Optimistic Concurrency Control (`expectedVersion`; `-32001 CONFLICT_DETECTED` on
     byte mismatch; `-32010 STALE_RESOURCE_VERSION` when a versioned-resource token —
     e.g. a static analysis result — no longer matches and the caller must refetch);
   - workspace path boundary (`SECURITY_VIOLATION` on traversal);
   - syntax pre-flight before persistence (`SYNTAX_ERROR` on failure; if a language cannot be checked, the result MUST state `syntaxCheck: "skipped"` rather than imply success);
   - automatic backup of previous file content before direct edits;
   - secret-leak redaction before any data reaches the agent-facing interface.
3. **Production runtimes are fail-closed**: mutation and unrestricted observation MUST NOT be exposed in production unless explicitly enabled and authenticated. A production runtime that was not given an explicit mutation switch runs read-only in the sense of §8.5: the mutating methods are absent, not merely refused.
4. **Opt-out**: a workspace MAY set `permissions.mutate: false` in `.tokensafe/oumv.json` to force read-only mode, and an adapter MAY expose a read-only deployment switch. Both are implemented as method absence (§8.5), not as a per-handler refusal.

Runtimes MUST NOT advertise mutation capabilities they cannot guard.

### 8.5 Read-only deployments

A read-only deployment is a **shape of the runtime, not a check inside it**. The
registry is closed: the dispatch table is built once at boot from the advertised
capability set, and a method that is not in the table cannot be reached, whatever a
handler might decide later.

In read-only mode these methods MUST NOT be registered and MUST answer `-32601`:

| Absent method | Why it writes |
| :--- | :--- |
| `oumv/mutate`, `oumv/applyEdit` | writes source bytes |
| `oumv/previewEdit` | carries the mutation surface (`mutate.preview`); kept absent so a client cannot mistake the profile for a writable one |
| `oumv/verify` | executes the application, and the tests it runs may write to disk or the database outside any rollback sandbox |
| `oumv/build` | executes a client-supplied command |
| `mutation.apply`, `mutation.simulate` | TokenSafe extensions that dispatch live in-process requests |

Everything that only reads stays registered: `oumv/handshake`, `oumv/disconnect`,
`oumv/observe`, `oumv/understand`, `oumv/getSource`, `oumv/index`, `oumv/cancel`,
`oumv/query` (subject to `permissions.query`, §14.2), `state.read`, `state.diff`,
`causality.*` and `verification.assert`.

A read-only runtime MUST advertise `capabilities.readOnly: true` and MUST NOT
advertise `mutate` or `verify`. A client MUST treat `readOnly: true` as authoritative:
it must not perform the edit through its own tools, because that would silently
restore the write path the deployment removed. Logging the refusal is expected; the
edit itself is out of scope for that workspace.

The advertised capability set and the registered method set MUST be equal in both
directions: nothing advertised may be unregistered, and nothing registered may be
unadvertised. Conformance asserts this on the handshake answer.

---

## 9. Reference Implementations & Repository Landscape

The ecosystem consolidates technology knowledge into **two accumulator libraries** rather than one repository per technology:

| Repository | Role |
| :--- | :--- |
| [tokensafe-backend](https://github.com/tokensafe-dev/tokensafe-backend) | Backend Profile accumulator: Go runtime (native typed router, Gin, Chi, net/http) **and** Python/FastAPI runtime (package `tokensafe-backend-python` in the `python/` subdirectory — not on PyPI by decision). |
| [tokensafe-ui](https://github.com/tokensafe-dev/tokensafe-ui) | Frontend Profile accumulator: native SolidJS runtime, React adapter (Zustand/Redux/Context/useReducer), Vue adapter, Vite dev-server bridge. |
| [tokensafe](https://github.com/tokensafe-dev/tokensafe) | Orchestration: Retrofit CLI (`tokensafe integrate`), OUMV Gateway MCP tools, static Level-1 fallback, cross-stack graph. |

### 9.1 Agent Entry Points

The **TokenSafe MCP Gateway is the primary agent entry point** for full installations: its `oumv_*` tools route to live frontend/backend runtimes, fall back to static AST analysis, and merge cross-stack intelligence. The tokensafe-ui standalone MCP server (12 `tokensafe_*` tools) remains available for consumers of the npm package without the full TokenSafe install. Adapters MUST NOT be required to know which entry point an agent uses — both speak the same OUMV methods over the same transports.

### 9.2 Runtime Discovery & Agent Guidance

An OUMV runtime is only useful if the agent can find it and knows what it is for. Three requirements make that automatic:

1. **Zero-footprint discovery registry.** A dev-server sidecar writes a per-workspace registry to `~/.tokensafe/runtimes/<sha256(realpath(workspace))[:16]>.json` (mode 0600) — never into the repository. The registry is keyed by profile, so a React frontend and a Go/FastAPI backend in one workspace share it: `{workspaceRoot, pid, updatedAt, frontend?, backend?}`, where each profile value carries `type` (`frontend` | `backend`), `name`, `version`, `url` (JSON-RPC endpoint), optional `authToken` (legacy `sessionToken` accepted as an alias), and `capabilities.observeLevels` + `capabilities.transports` (`http` | `sse` | `ws` | `stdio`). A writer MUST preserve the other profile's entry (read-modify-write, atomic rename) and MUST delete only its own entry on shutdown. Readers MUST prefer this file over port scanning and MUST treat an entry without a live handshake as stale. A second runtime for the same profile MAY replace that profile's entry (last writer wins); it MUST preserve the sibling profile and MUST write through an atomic rename. A reader MUST handshake the advertised URL before adopting it, so a dead process or a moved port never pins a client to the wrong endpoint.
2. **Activation on first contact.** The host integration (CLI / hooks / MCP server) MUST, on the first prompt in a workspace, (a) detect the stack, (b) ensure the adapter is present or state the exact install command, and (c) inject a routing brief that names, per profile, whether the agent works through OUMV or through the host's own tools. The brief MUST be delivered out-of-band (hook context or MCP `instructions`) and MUST NOT require committing files to the repository.
3. **No-trace preference.** Where a runtime can be launched by a wrapper (Vite dev server, ASGI/uvicorn), adapters SHOULD be loadable without editing tracked files: an inline dev-server config, a global `sitecustomize` hook, or a command wrapper. In-process edits (e.g. one `AutoMount` line in Go `main`) MUST be marker-delimited, backed up outside the repository, validated by a build, and revertible byte-for-byte.

---

## 10. Conformance & Certification

Conformance is **per adapter and per profile**, and it is a claim that MUST be backed by a report artifact (see §10.3). Levels are cumulative: a runtime attains Level N only when every case at level ≤ N passes. A skipped case is never a pass — it caps the claim.

### 10.1 Level definitions

| Level | Frontend Profile requires | Backend Profile requires |
| :--- | :--- | :--- |
| **1 (Basic)** | Handshake, L0–L1 observe, action verification | Handshake, L0–L1 observe (routes/health), in-memory verify |
| **2 (Standard)** | L2–L3 observe (contracts, source + OCC token), impact analysis, OCC mutations, surface diffs | L2–L3 observe (declared contract / DTOs, source + OCC token), impact analysis, OCC mutations with mandatory `expectedVersion` |
| **3 (Full)** | L4 traces, dynamic signals graph, runtime causality (`why_state`) | L4 request traces, runtime causality (`observed` from real traces, never fabricated) |

### 10.2 Language-neutral fixtures

Cases live in `fixtures/conformance-cases.json` (`fixtureVersion` 33). Every case declares the `level` it certifies and may declare `preconditions` such as `verify` (which establishes the runtime evidence that L4/causality cases assert on). Each runtime executes the same file with its native toolchain — no TypeScript required for Go or Python certification.

Besides the ordered `cases`, the file carries ten gated families: `pushCases` (run only by the SSE/WS certificate whose `transport` matches), `capabilityCases` (run only when the runtime's handshake advertises `requiresCapability`, and dropped from the report otherwise, so no claim is ever certified by a skipped case), `sessionCases` (handshake with `sessionTtlSeconds: ttlSeconds`, wait the granted lifetime, then assert `-32011` + `data.reason="session_expired"`), `authCases` (spec §12: the same ordinary request with a deliberately defective credential — `auth: "missing" | "invalid" | "wrong-scheme"` — must be refused with the declared `expectHttpStatus` and `expectError.code` before dispatch; run only by an HTTP certifier whose target was started with auth enabled, since a stdio binding has no transport auth and a tokenless loopback target has nothing to refuse), `browserCases` (spec §7.4: observe/verify calls the runtime can only answer while a live page is attached through its browser bridge — an L1 surface listing, a DOM dispatch with `surfaceDiff`, and L4 traces from the page. They drive `${BROWSER_TARGET}` with `${BROWSER_ACTION}` and run only with `oumv-certify --browser`, which records `environment.browser: "attached"`; a certificate produced without a page neither claims nor denies them), `policyCases` (spec §3.1 rule 5/§14.2: a runtime started with `permissions.query: false` keeps `oumv/query` registered and answers `-32007` with `data.reason="query_disabled"`; run only with `oumv-certify --policy`), `crossSiteCases` (§12: a foreign or `null` `Origin` is refused with `-32007` and `data.reason="origin_not_allowed"`, a DNS-rebinding `Host` is refused with `data.reason="host_not_allowed"` unless allowlisted, and a loopback request carrying neither header still answers; they run only with `oumv-certify --cross-site`, and a certificate produced without the flag records the family as not run) and `absenceCases` (the negative contract of §3.1 rule 5/§4.5: the request carries a parameter whose capability the handshake does NOT advertise, and the runtime must answer the declared `-32006`/`data.reason="capability_not_advertised"`; they run only for a read-write target of a declared `profiles` entry). The two v1.19 families are host-side: `discoveryCases` assert the §9.2 registry file the runtime wrote at boot — the profile entry's fields, its `url` matching the certified endpoint, `workspaceRoot`, mode `0600` and the sibling entry a read-modify-write must preserve — and run only when the certifier supplies `--discovery-workspace`; `wireCases` carry frames the ordinary request model cannot express (`rawBody`/`rawBodyBytes`, a batch array, a notification, a wrong `Content-Type`) and run only on the transports a case names. The v1.20 wire cases pin the JSON-RPC envelope: an object or array `id` is `-32600` and the error replies with `id: null`, a `null` id is a valid request whose response echoes `null`, and `null` params is `-32602`. A capability case may name `cleanup` paths removed before it runs and a `followUp` call whose expectations it also asserts — the second half of an atomicity proof. Any case may also declare `minWireVersion`: it is skipped, and dropped from the report, when the runtime negotiates an older wire version — that is how the §4.1 result-versioning cases stay Level-2 assertions for wire 1.7.0 runtimes without penalizing runtimes frozen on 1.6.0 or 1.5.0. `requiresCapability` is not limited to `capabilityCases`: any case may declare it, and a mutating or verifying case that declares it is dropped from the report of a runtime that does not advertise that capability. That is how a read-only deployment (§8.5) certifies the surface it actually serves instead of failing on methods it never registered — a dropped case is never a pass either.

A case declares its expectations declaratively: `expectResultFields`, `expectValues` (JSON-path equality on the result), `expectError.code` (with optional `expectError.data`), `expectLevelEquals`, `expectSha256Field`, `expectArrayField`, `expectEvidence`, `expectVersionMatchesContent`. A case may also declare `headers`, merged into that single request after the transport's own auth headers. The reference runners are the Go/Python packages in `tokensafe-backend` and `@oumv/conformance` (CLI `oumv-certify`); a certification claim is reproduced in CI by re-running one of them.

**OCC is mandatory.** Exactly one non-create case (`apply-edit-without-version-rejected`) omits `expectedVersion`, and it asserts `-32011 VALIDATION_FAILED`. A runtime that accepts an unversioned edit of an existing file cannot pass Level 2.

**A read-write runtime cannot skip OCC (revision v1.21).** The OCC cases are gated on `mutate.occ` so that a read-only deployment can certify the surface it serves — but a runtime that does not advertise `readOnly: true` MUST advertise `mutate.occ` to attain Level 2: the runner records its Level-2+ OCC cases as **failed** (`capability mutate.occ is not advertised`), not dropped. Otherwise a runtime would reach Level 2 by not advertising the guarantee Level 2 certifies. A read-only deployment stays exempt: its `readOnly` cases assert that `oumv/applyEdit` answers `-32601` (§8.5), which is the advertised-versus-registered check in the other direction. The one Level-1 OCC-gated case (`missing-resource-rejected`) is still dropped, since Level 1 does not certify mutations.

**A skipped claim is never a pass (revision v1.21).** When the runner has to probe capabilities itself and that handshake fails, every gated case is recorded as failed with the probe error rather than silently dropped. A certificate whose `notRun` is non-empty is incomplete: `oumv-certify` exits non-zero for it exactly as for a failed case. The report's `specVersion` is the wire version the runtime **negotiated** in its handshake, not the fixture file's ceiling, so a wire 1.6.0 runtime never carries a 1.8.0 claim. A rate-limit session case measures the budget the runtime **granted**, which may be stricter than requested. `oumv-certify` handshakes with `protocolVersion` (a handshake without it is `-32602`, §5.2).

### 10.3 Certification report

A level claim MUST be accompanied by a report (schema: `schemas/conformance-report.json`) produced by a reproducible run:

```json
{
  "adapterName": "go-gin",
  "framework": "gin",
  "specVersion": "1.8.0",
  "fixtureVersion": 22,
  "total": 50, "passed": 50, "failed": 0,
  "attainedLevel": 3,
  "levels": { "1": "passed", "2": "passed", "3": "passed" },
  "cases": [{ "id": "handshake-negotiates-capabilities", "level": 1, "status": "passed" }],
  "generatedAt": "2026-11-26T09:20:37Z"
}
```

Reports are committed per adapter (e.g. `tokensafe-backend/certification/*.json`) and regenerated in CI, so a claim that stops passing is visible as a failing build rather than stale prose. An adapter MUST NOT advertise capabilities or observe levels it does not implement: over-claiming is a conformance failure in its own right.

---

## 11. Versioning & Compatibility

* The protocol follows semver (`MAJOR.MINOR.PATCH`): MAJOR = breaking payload/error changes,
  MINOR = additive fields/methods, PATCH = clarifications only.
* `protocolVersion` in the handshake is the version the runtime serves. A runtime MUST
  accept a client whose MAJOR matches and MAY reject others with `-32006`.
* A client MAY send `minVersion` (semver) in the handshake; a runtime that cannot serve
  that MINOR or later MUST refuse the handshake with `-32006`
  `data.reason="unsupported_version"` instead of negotiating below the client's floor.
* **Minimum supported version.** A runtime MUST serve its own version and every earlier
  MINOR of the same MAJOR; a client sending a higher MINOR MUST tolerate additive
  fields it does not know. Dropping support for a MINOR is a MAJOR change.
* Deprecated fields (§4.7) remain accepted for one MINOR after their replacement ships,
  are announced in the CHANGELOG, and are removed at the next MAJOR.
* `fixtures/conformance-cases.json` carries `fixtureVersion`; a certification report is
  only comparable with the same `fixtureVersion`.
* Conformance claims are per `specVersion`; a runtime re-certifies when MAJOR changes and
  SHOULD re-certify on MINOR.
* **v1.1 (wire 1.2.0)** adds the `applyEdit` modes `symbol`/`delete`/`rename`, `verify.steps`
  and observe `limit`/`cursor` pagination. All are additive: a v1.0 adapter stays valid for
  the capabilities it declares, and an adapter that does not implement a mode MUST answer
  `-32006` for it — never silently fall back to `replace`.
* **v1.2 (wire 1.3.0)** adds the `applyEdit` mode `patch` (hunks spliced under OCC) and the
  `getSource` window/dedup parameters `startLine`/`endLine`/`ifVersion`. Both are additive:
  a v1.1 adapter stays valid for its declared capabilities and answers `-32006` for
  `mode=patch`. This release also states the OCC rule the runtimes already implemented —
  `version` is the hash of the whole file even when the read returned a slice.
* **v1.6 (wire 1.7.0).** Additive, hence a MINOR: single-edit `applyEdit` accepts an
  optional `verify` object (the `oumv/verify` request params) and answers `verify` or
  `verifyError` after the write without ever rolling the edit back; the handshake gains
  `mutate.inlineVerify`; a `-32009` patch-hunk miss adds `data.nearest` and
  `data.suggestedWindow`. No existing field changes meaning and no method is removed:
  the new request field is optional, so a client that does not know it never sends it (§4),
  the response fields are additive, and the error-data hints are additive. A wire 1.6.0
  runtime stays valid for its declared capabilities; a client that needs post-write
  verification MUST gate on the advertised `mutate.inlineVerify` (a 1.6.0 runtime
  ignores `verify` and still applies the edit), which is exactly the MINOR contract.
* **Compatibility matrix (v1.6, wire 1.7.0).** [`compatibility.json`](../compatibility.json)
  is the generated one-table answer to "which spec revision, wire version, fixture set and
  adapter release work together": it pins, per released revision, the document revision,
  wire `protocolVersion`, `fixtureVersion`, the published package versions that shipped it
  and the certification reports that prove it. The generator script writes it at release
  time and CI checks that the checked-in file matches the repo's current versions. When
  this spec, the fixtures and a runtime disagree, `compatibility.json` is the arbiter of
  what an adopter can rely on. `current` always names the last **tagged** release; the
  `fixtureVersionOnDisk`/`protocolVersionOnDisk` fields record the suite on `main` between
  releases, so a pre-release fixture bump is visible (and cannot be mistaken for a shipped
  one) without rewriting released history.
* **Deprecation notice (v1.5.0, wire 1.6.0).** A runtime that receives a request using a
  field or method listed as deprecated SHOULD include `data.deprecated: true` (plus
  `data.since`/`data.useInstead` when known) in its successful response — the answer stays
  correct, the agent learns the deadline. Runtimes MUST NOT fail a deprecated-but-accepted
  call.
* **Transport auth contract (revision v1.10, wire 1.6.0 unchanged, fixtures v13).** The
  §2.2/§12 refusal is now normative and certified: a defective credential answers HTTP
  401 before dispatch, a non-loopback bind with no token answers HTTP 403, and both bodies
  carry the registry envelope with `-32007`. This codifies what every shipped runtime
  already did — it adds no field, method or wire version — so a wire 1.6.0 adapter stays
  valid. Fixtures gain the gated `authCases` family plus per-case `headers`; a certificate
  produced with `oumv-certify --auth` records `environment.auth: "required"`, and one
  produced without it simply has no auth cases (nothing is claimed that was not run).

---

## 12. Security & Rate Limits

The runtime is an attack surface: it reads and writes source and dispatches requests. The
baseline rules:

* **Authentication.** The RPC endpoint accepts `X-OUMV-Auth-Token` (canonical, wire 1.11.0; `X-OUMV-Session-Token` accepted as a legacy alias) or
  `Authorization: Bearer <token>` (§2.2). Loopback development MAY run without a token;
  every non-loopback binding MUST require one and answer `401`/`403` before dispatch. The
  refusal is HTTP 401 with the §5.1 envelope `{"jsonrpc":"2.0","id":null,"error":
  {"code":-32007,"message":"PERMISSION_DENIED: …"}}` for a missing, invalid or wrong-scheme
  credential, and HTTP 403 with `-32007` (`data.reason="token_required_non_loopback"`) when
  a non-loopback bind has no token configured — never a JSON-RPC *method* error, because no
  method runs. Optional transports follow the same rule: an SSE/WS endpoint served by an
  authenticated binding MUST refuse an unauthenticated connection too.
  Adapters MUST fail closed in production: disabled unless explicitly enabled, no
  descriptor, no source reads, no mutations.
* **DNS rebinding (revision v1.21).** Loopback is not an authentication boundary for a
  browser: a page on any origin can resolve its own hostname to `127.0.0.1` and reach a
  tokenless loopback runtime with simple requests and a WebSocket upgrade, neither of
  which triggers CORS. Every loopback runtime that accepts an unauthenticated request
  MUST therefore enforce the §2.2 `Host` and `Origin` allow-list on the RPC endpoint,
  the SSE stream and the WebSocket upgrade, before dispatch. A runtime without the check
  is a remote code-edit surface the moment a developer opens a hostile page, whatever
  its bind address. A runtime that requires a credential on every request MAY rely on
  that credential instead of the `Host` check (revision v1.40): a rebinding page cannot
  attach the header, so the unauthenticated request never reaches dispatch.
* **Path jail.** Every path is resolved (symlinks included) and must stay inside the
  workspace root; credential files (`.env*`, keys, `credentials.json`, VCS internals) are
  refused with `-32003` even inside the workspace. `renameTo` is jail-checked like `path`.
* **Secrets.** The descriptor may carry the auth token (`0600`, outside the repo) and
  MUST NOT carry credentials, connection strings or environment dumps. Tool results are
  redacted by the client, not trusted from the runtime.
* **Rate limits.** An adapter MAY enforce a per-session request limit. When it does, a
  throttled call answers `-32012 RATE_LIMITED` (or HTTP `429` before dispatch) with a
  `Retry-After` header or `data.retryAfterMs`. Limits are advisory for local development
  and MUST NOT be the only protection for a non-loopback binding.
* **Non-loopback bindings (v1.5.0, wire 1.6.0).** A runtime bound beyond the loopback
  interface is a remote attack surface, so: the auth token (§2.2) is REQUIRED —
  loopback's MAY-stay-empty does not apply; the transport MUST be TLS or a private
  tunnel the operator controls (plain HTTP beyond loopback is a conformance failure);
  discovery MUST be by explicit URL (the operator's configuration, an env var, or a
  user-entered descriptor) — the local zero-footprint registry (`~/.tokensafe/runtimes/`,
  §9.2) is a loopback-only mechanism and MUST NOT be consulted for, or written by,
  remote bindings; and §14 extensions stay read-only unless the workspace policy
  explicitly enables them. The protocol cannot distinguish production from staging by
  itself — an agent working against a non-loopback runtime MUST treat it as someone's
  real environment.
* **No execution beyond the declared scope.** `verify` runs the application's own handler
  in-process; it MUST NOT spawn shells, reach the network outside the handler, or persist
  state it did not create. `scope.notExecuted` states the boundary.

### 12.1 Reference path/origin vectors

The path jail and the Host/Origin policy are implemented by every runtime, so their
decisions are pinned by one shared artifact: `fixtures/path-origin-vectors.json`.
Each vector states the input, the expected verdict and the language-neutral
conformance case that proves it end to end (`path-traversal-blocked`,
`path-symlink-escape-blocked`, the credential-file cases, and the
`crossSiteCases` family). `packages/conformance/src/path-origin.ts` is the
executable reference; `path-origin-vectors.test.ts` fails when the artifact, the
reference and the case mapping drift. A runtime is conformant when the named
cases pass; an adapter MUST NOT answer `allow` where a vector says `deny`.

## 13. Cross-Stack Graph (informative extension)

`oumv/graph` is an **optional** read-only extension for agents that work across a mixed
frontend/backend workspace. It is informative in v1.1: no adapter certification claim is
made for it, and a runtime that does not implement it answers `-32601` like any unknown
method.

Request: `{ "workspace"?: string, "depth"?: integer }` →
```json
{ "nodes": [{ "id": "backend.endpoint:GET:/api/orders", "type": "backend.endpoint", "stack": "go", "file": "internal/api/orders.go" }],
  "edges": [{ "from": "frontend.component:OrdersPage", "to": "backend.endpoint:GET:/api/orders", "kind": "fetch|ws|graphql|event" }],
  "truncated": false }
```
Nodes use the §6.1 resource namespace; ids are stable across runs. Edges are derived from
real call sites when available and MUST carry `kind` plus an evidence object when the
provenance is inferred rather than observed.

---

## 14. Optional Extensions: Index, Query & Build (informative)

Three extensions follow the `oumv/graph` pattern (§13): a runtime that does not
implement them answers `-32601` like any unknown method, no certification claim is
made, and an adopting agent MUST fall back to its own tools instead of assuming a
static runtime can serve them. Each advertises a capability (`index.symbols`,
`observeQuery.readOnly`, `verify.build`) in the handshake when implemented.

### 14.1 `oumv/index` — repo-wide symbol search

The largest remaining agent cost is not reading but *finding* what to read; grep is
the fallback this method removes.

Request: `{ "query": string, "kinds"?: string[], "scope"?: string, "limit"?: integer }` →
```json
{
  "matches": [
    { "resourceId": "function:create_order@orders.py", "name": "create_order",
      "kind": "function", "file": "orders.py", "lines": [12, 20],
      "signature": "def create_order(payload: dict) -> dict", "refs": 2,
      "match": "exact" }
  ],
  "truncated": false
}
```

* Ranking MUST prefer, in order: exact name, prefix, qualified-suffix
  (`Type.member`), substring. `refs` (reverse-edge count) breaks ties.
* `kinds` filters by symbol kind (`function`, `class`, `method`, `endpoint`, …);
  `scope` filters by path prefix. An empty query is `-32602`.
* `match` states which ranking tier answered, so an agent can weigh a substring hit.
* A static runtime serves this from its AST; a live runtime MAY union runtime-known
  symbols (registered routes, mounted components) and MUST mark such entries with
  `evidence` provenance.

### 14.2 `oumv/query` — read-only data access

Answering "what is actually in the table/session" without handing the agent a shell.

Request: `{ "sql": string, "params"?: unknown[], "limit"?: integer }` →
```json
{ "columns": ["id", "status"], "rows": [[1, "open"]], "rowCount": 1, "truncated": false }
```

* **Read-only, enforced by the runtime**: only `SELECT`/`EXPLAIN`/read-only pragma
  statements are accepted; anything else is `-32003 SECURITY_VIOLATION` with
  `data.reason = "query_forbidden"`. A runtime MUST NOT rely on the client to pass
  only SELECTs (statement allow-listing or a read-only connection/transaction both
  qualify; the mechanism MAY be stated in the capability).
* `limit` (default ≤ 100) caps rows; `truncated` states the cut. Results are subject
  to the §12 redaction rules like any other payload.
* Gated by an explicit opt-in capability (`observeQuery.readOnly`); a workspace
  policy may disable it like mutation (`permissions.query: false`). The capability
  states what the runtime can do, so it stays advertised and `oumv/query` stays
  registered: the refusal is `-32007 PERMISSION_DENIED` with
  `data.reason = "query_disabled"`, answered **before** the statement allow-list.
  This is workspace policy on a registered method, not method absence (§3.1 rule 5);
  a runtime without the policy switch never emits it.
* A runtime without a wired database layer answers `-32006` — never an empty result
  that looks like "the table is empty".

### 14.3 `oumv/build` — run a build/test command, return diagnostics

The edit → verify loop needs the compiler's verdict, not a guess.

Request: `{ "command"?: string, "target"?: string, "timeoutMs"?: integer }` →
```json
{
  "status": "passed" | "failed" | "skipped",
  "command": "go build ./...",
  "commandSource": "client" | "option" | "policy" | "project" | "none",
  "diagnostics": [
    { "severity": "error", "source": "build", "file": "internal/api/orders.go",
      "line": 41, "message": "undefined: orders", "tool": "go build" }
  ],
  "durationMs": 1840
}
```

* Without `command`, the runtime uses **the command the project declared**, never a
  runner the runtime prefers. Sources, in order: the host/user-trusted policy
  (user-owned `~/.tokensafe/oumv.json`, or repository-local `.tokensafe/oumv.json`
  `commands.build` / legacy `build.command` only when explicitly opted in by the
  host/user via e.g. `TOKENSAFE_OUMV_ALLOW_REPO_BUILD=1`), then the project's own manifest (`package.json` `scripts.build`
  through its lockfile package manager, a `Makefile` `build` target, `composer.json`,
  `mvnw`/`gradlew`, tox/nox/poetry/uv, `go.mod`, `Cargo.toml`, a .NET
  solution/project). A runtime MUST NOT execute repository-local `.tokensafe/oumv.json`
  commands or allowlist entries without explicit host/user opt-in, and MUST NOT
  substitute a language-default checker (`php -l`, `javac`, a bare test runner) for
  the project's build.
* `target` narrows the scope the same way `oumv/verify` does.
* `commandSource` states whose command ran; it is `"none"` exactly when the answer
  is an honest skip for an undeclared command.
* `timeoutMs` (§3) bounds the run; on expiry the process is stopped and the answer is either `-32008 RUNTIME_UNAVAILABLE` (`data.reason="timeout"`, normative for `timeoutCases` §11) or `status: "failed"` with a `reason="timeout"` diagnostic — never a hanging request.
* `status: "skipped"` is honest only with a stated reason (no command declared, policy
  denied); a runtime MUST NOT report `skipped` in a way that reads as success.
* The command runs in the workspace root with the §12 boundaries: no network reach the
  application itself would not have, no persistence beyond what the command itself
  creates, output truncated to `maxBodyBytes` with `truncated` set.
* Diagnostics emitted during the run SHOULD also flow on the push transports (§2.6).

A runtime executes a client-supplied `command` only when the host allowlists it
(configured default, `TOKENSAFE_OUMV_BUILD_ALLOWLIST`, user-owned
`~/.tokensafe/oumv.json`, or repository-local `.tokensafe/oumv.json` `build.allowlist`
when explicitly opted in by the host/user); an unlisted command is refused with
`-32003` and `data.reason="build_command_not_allowed"`. Without a command the
runtime uses the project-declared command (subject to the same opt-in trust gate for
in-repo `.tokensafe/oumv.json`), and runtimes SHOULD spawn commands directly via `argv`
rather than invoking an OS shell (`/bin/sh -c`, `cmd.exe /c`, `shell: true`). A runtime
that never executes a shell may still advertise `verify.build` only for its configured default.

---

## Changelog

- **Revision v1.40 (2026-12-12, wire 1.11.0 unchanged, `fixtureVersion` 33)**: the credential-required `Host` exception becomes normative (§2.2 and §12) — a runtime that refuses every unauthenticated request MAY skip the `Host` check, because a rebinding page cannot attach the credential header and the request is refused by the credential rule instead, while the `Origin` check stays mandatory for any request that carries it; `multi_step_unsupported` joins the reason registry (registryVersion 5) after living only in prose; `componentId` is declared as an optional request field of `oumv/observe` and `oumv/understand` so a closed schema no longer refuses the field the gateway sends; and `fixtureVersion` 33 certifies kill-during-write (a runtime killed mid-write leaves the original file intact), a token-protected `Host` mismatch, and the optional per-path `If-Match` edit lease.
- **Revision v1.39 (2026-12-06, wire 1.11.0 unchanged, `fixtureVersion` 32)**: `oumv/build` without a client `command` now runs the command the **project declared**, not a tool the runtime prefers (§14.3). Sources, in order: workspace-policy `commands.build` (string or argv; legacy `build.command` still read), then the project's own manifest (`package.json` `scripts.build` through its lockfile package manager, a `Makefile` build target, `composer.json`, `mvnw`/`gradlew`, tox/nox/poetry/uv, `go.mod`, `Cargo.toml`, a .NET solution/project). A runtime MUST NOT substitute a language-default checker such as `php -l` or `javac` for the project's build; with nothing declared it answers `status: "skipped"` and a `skipReason`. Results gain the additive `commandSource` (`client`|`option`|`policy`|`project`|`fallback`|`none`) so a verdict states whose command ran. `fixtureVersion` 32 adds `build-declares-command-provenance`. Additive: `commandSource` is optional on older adapters, and a client-supplied command keeps the §14.3 allowlist unchanged.
- **Revision v1.38 (2026-12-03, wire 1.11.0 unchanged, `fixtureVersion` 31)**: the idempotency conflict is unambiguously `-32001 CONFLICT_DETECTED` with `data.reason="idempotency_key_reused"` — §3 and the v1.21 changelog now agree with `schemas/errors.json` and the generated §5.1.1 table. The handshake schemas pin `protocolVersion`/`negotiatedVersion` to semver and accept an optional client `minVersion` (§11). `fixtureVersion` 31 adds `apply-edit-idempotency-key-conflicts-on-different-params` and the opt-in `cancel-active-build-is-cancelled` case; `requestId` remains an input correlator for `oumv/cancel` without a mandatory echo.
- **Revision v1.37 (2026-12-03, wire 1.11.0 unchanged, `fixtureVersion` 30)**: the path jail and Host/Origin policy gain a shared reference. §12.1 and `fixtures/path-origin-vectors.json` pin every allow/deny decision with the conformance case that proves it, `packages/conformance/src/path-origin.ts` is the executable reference, and `path-origin-vectors.test.ts` fails on drift. The revision also records that `-32013` stays reserved: cancellation remains `-32008` with `data.reason="cancelled"`.
- **Revision v1.36 (2026-12-02, wire 1.11.0, `fixtureVersion` 30)**: sessions become the unit of metering and of credential binding. A runtime that advertises `sessions.rateLimit` (or `sessions.idempotency` for a request carrying `idempotencyKey`) now REQUIRES a `sessionId`, answering `-32011` with the new `data.reason="session_required"` instead of silently letting a stateless caller skip the budget; the conformance runner handshakes once per transport and carries that `sessionId` into every dispatched case, so the requirement is certified rather than assumed. A session is bound to the SHA-256 fingerprint of the auth token presented at handshake and answers `-32011` (`session_expired`) to a different credential. `X-OUMV-Auth-Token` is the canonical credential header (`X-OUMV-Session-Token` accepted as a legacy alias), and the §9.2 descriptor names the field `authToken` with `sessionToken` read as an alias. The error registry moves to registryVersion 4. `fixtureVersion` 30 adds `apply-edit-batch-stale-lease-refused` (§7.18): a batch whose second item carries a stale `expectedVersion` is refused whole with `-32001`, and the first item's create leaves no file. Every runtime answers 1.11.0 in the handshake.
- **Revision v1.35 (2026-12-02, wire 1.10.0 unchanged, `fixtureVersion` 29)**: the reason registry moves into the document. §5.1.1 is generated from `schemas/errors.json` (`scripts/gen-errors-spec.mjs`) and lists every registered `data.reason` under its code with the registry version; `packages/conformance/test/errors-spec.test.ts` fails when the generated block is stale, a registry code/name is missing from the §5.1 table, a §5.3 example is unregistered, the table names a code the registry lacks, or the version is not stated.
- **Revision v1.34 (2026-12-02, wire 1.10.0, `fixtureVersion` 29)**: two handshake/verify payloads gain structured fields instead of free-form labels. §3 `runtimeInfo.workspaceRoot` is now REQUIRED: the absolute realpath of the workspace the runtime serves, so a client can compare it with the descriptor's `workspaceRoot` before trusting an endpoint. §4.5 `scope.dispatch` is now REQUIRED and enumerated (`in-process` | `http-loopback` | `browser`): the surface that actually executed the verification, replacing the invented `checked` labels as the machine-readable answer. `wireCases` gained `expectResultPaths` so the handshake field is certified on every runtime (http/ws/stdio), not just snapshotted. Every runtime answers 1.10.0 in the handshake.
- **Revision v1.33 (2026-12-02, wire 1.9.0, `fixtureVersion` 28)**: the wire minor is bumped for the MUSTs added since 1.8.0 — policy-first guard order, `mode` mandatory with `symbol`/`hunks`/`renameTo`, `negotiatedVersion`, per-session rate-limit budgets, `-32008` `data.reason="timeout"`/`"cancelled"`, and the §12 credential boundary. The error registry (registryVersion 3) already carries `idempotency_key_reused` (-32001), `timeout`/`cancelled` (-32008), `host_not_allowed`/`origin_not_allowed` (-32007). Every runtime answers 1.9.0 in the handshake.
- **Revision v1.32 (2026-12-02, wire 1.8.0 unchanged, `fixtureVersion` 28)**: the production gate is certified. `production-locked-endpoint-is-unavailable` requires an endpoint started with `APP_ENV=production` and no acknowledgement to refuse the handshake (non-2xx, an error, or no listener), and `production-acked-endpoint-serves` requires the token-acknowledged production endpoint to answer it. The family is opt-in: `oumv-certify --production --locked-url <url>` runs it beside the normal suite, `--production-only` writes just its certificate.
- **Revision v1.31 (2026-12-02, wire 1.8.0 unchanged, `fixtureVersion` 27)**: the remaining session and patch gaps are certified. `disconnected-session-is-rejected` closes a live session with `oumv/disconnect` and requires the next call to answer `-32011` (`session_expired`); `apply-edit-batch-over-16-rejected` sends 17 edits and requires `-32011`; `apply-edit-patch-target-not-unique` requires `-32011` for a hunk target that occurs twice, instead of editing one arbitrary occurrence.
- **Revision v1.30 (2026-12-02, wire 1.8.0 unchanged, `fixtureVersion` 26)**: the §12 credential boundary is certified. `getSource` and `applyEdit` on `.env` (and the sibling credential names: private keys, `.npmrc`, `.pypirc`, `credentials.json`, `secrets.yaml`) answer `-32003` instead of reading or writing the file; the read case applies to read-only deployments too, and the write case is gated on `mutate.occ`.
- **Revision v1.29 (2026-12-02, wire 1.8.0 and `fixtureVersion` 25 unchanged)**: timeouts become certifiable through the opt-in `timeoutCases` family. A build whose `timeoutMs` is smaller than the command's runtime must answer `-32008` with `data.reason="timeout"`; `oumv-certify --timeout-cases` runs it, and a target opts in once its build allowlist contains the slow command and its timeout path maps to `-32008`.
- **Revision v1.28 (2026-12-02, wire 1.8.0 unchanged, `fixtureVersion` 25)**: idempotent replay and rename conflicts are codified. `idempotency-key-replays` sends the same create twice with one `idempotencyKey` and requires the cached result; `rename-over-existing-rejected` requires `-32001` (`target_exists`) instead of overwriting. The reference runtime now distinguishes seeded files from create targets and maintains that map across delete/rename.
- **Revision v1.27 (2026-12-02, wire 1.8.0 unchanged, `fixtureVersion` 24)**: the OCC race gets a conformance case. `occ-parallel-single-winner` fires four identical `oumv/applyEdit` requests concurrently and requires exactly one success and three `-32001` answers; the language-neutral runners gained a `parallel` primitive and an `idempotencyReplay` one, and skip the parallel case on stdio, where a single stream cannot interleave frames.
- **Revision v1.26 (2026-12-01, wire 1.8.0 and `fixtureVersion` 23 unchanged)**: the handshake states the negotiated version. §11: `oumv/handshake` answers `protocolVersion` (what this runtime serves) and `negotiatedVersion` (the client's requested MINOR when this runtime serves it, else the served version). The conformance handshake case asserts the field; a runtime older than v1.26 omits it and clients fall back to `protocolVersion`.
- **Revision v1.25 (2026-12-01, wire 1.8.0 and `fixtureVersion` 23 unchanged)**: the error-code registry is completed. Registry version 3 names `idempotency_key_reused` (-32001), `origin_not_allowed`/`host_not_allowed`/`token_required_non_loopback` (-32007), `timeout`/`cancelled` (-32008) and `request_id_required` (-32011), so every reason the reference runtimes emit is part of the contract.
- **Revision v1.24 (2026-12-01, wire 1.8.0 and `fixtureVersion` 23 unchanged)**: the §12 `Host`/`Origin` guard becomes certifiable. The opt-in `crossSiteCases` family proves a foreign or `null` `Origin` is refused with `-32007` (`data.reason="origin_not_allowed"`), a DNS-rebinding `Host` is refused with `data.reason="host_not_allowed"` unless allowlisted, and a loopback request without either header still answers; `oumv-certify --cross-site` runs it, and a certificate produced without the flag reports the family as not run rather than passed.
- **Revision v1.23 (2026-12-01, wire 1.8.0, `fixtureVersion` 23)**: the unknown-fields contradiction is resolved in favour of the published schemas. Request and response objects are closed (`unevaluatedProperties: false`), an undeclared field is not part of the contract, and a runtime MAY answer it with `-32602` instead of pretending to honour it. No method, field or error code changes meaning, so a wire 1.8.0 adapter stays valid.
- **Revision v1.22 (2026-12-01, wire 1.8.0, `fixtureVersion` 23)**: a scoped `applyEdit` must name its mode. §4.3/§4.4: a request carrying `symbol`, `hunks` or `renameTo` with `mode` absent or `"replace"` answers `-32602` (`data.reason="mode_required_with_symbol"` / `"mode_required_with_hunks"` / `"mode_required_with_rename_to"`), checked before the mutation guards and before any byte is written — a `replace` would otherwise ignore the field and overwrite the whole file with `replacement`. Every runtime enforces the rule in `applyEdit`, `previewEdit` and the batch envelope, the gateway sends an explicit `mode`, and the level-2 case `apply-edit-symbol-without-mode-rejected` proves the refusal.
- **Revision v1.21 (2026-12-01, wire 1.8.0 and `fixtureVersion` 22 unchanged)**: conformance and security hardening from an audit of the reference tooling. §10.2: a runtime that does not declare `readOnly: true` must advertise `mutate.occ` to certify Level 2 — its Level-2+ OCC cases are recorded failed instead of dropped; when the runner's capability probe fails, gated cases are failed with the probe error; `oumv-certify` exits non-zero when `notRun` is non-empty, handshakes with `protocolVersion`, reports the negotiated wire version as `specVersion` and measures a rate limit against the granted budget. §2.2/§2.4/§12: loopback runtimes MUST check `Host` and `Origin` (including the WebSocket upgrade) before dispatch, closing DNS-rebinding access to unauthenticated `applyEdit`. §3: an `idempotencyKey` is bound to a hash of its request; reuse with different params is `-32001` `idempotency_key_reused`. §4.3/§4.4: the policy guard runs first, so a denied mutation leaks no existence, syntax or version information. §3.1 rule 6 now agrees with v1.18: a runtime that knows `verify` but does not advertise `mutate.inlineVerify` refuses it with `-32006` `capability_not_advertised`. Schemas: `oumv-envelope.json` accepts a `null` id on requests and replies and has a notification branch; `CommonParams` (`sessionId`, `requestId`, `timeoutMs`, `idempotencyKey`) is defined once and merged into every request schema. The `@oumv/protocol` types and `@oumv/schema` Zod schemas were reconciled with the JSON Schemas and are now checked against each other by `tsc`.

- **Revision v1.20 (2026-11-30, wire 1.8.0, `fixtureVersion` 22)**: the JSON-RPC envelope is pinned. An `id` MUST be a string, number or `null`; an object or array id is `-32600` and the error envelope carries `id: null`. A `null` id is a valid request, not a notification, and its response echoes `null`. `params`, when present, MUST be an object: `null` or an array is `-32602`. Three wire cases prove it (`http-id-object-is-invalid-request`, `http-id-null-is-echoed`, `http-params-null-is-invalid-params`); the Go, Python, Node/Bun, Java, PHP and .NET runtimes were updated to the same envelope rule. Additive: no method, field or error code changes meaning, so a wire 1.8.0 adapter stays valid and only the new cases need a run. The same revision makes the remaining invariants explicit: two writers on one `expectedVersion` have exactly one winner and the other answers `-32001` (§3), a process death leaves the previous or the complete new file and never a mix (§3/§4.3), content is bytes so a BOM and CRLF outside the patched range survive and the OCC hash covers the raw bytes (§4.3), a batch validates the session once before any entry (§3), and a same-profile second runtime may replace the registry entry only through an atomic rename that preserves the sibling profile (§9.2). Fixtures v22 proves each invariant with `edit-preserves-bom-and-crlf`, `path-symlink-escape-blocked`, `occ-second-writer-stale-version-rejected` and `http-batch-with-expired-session-rejected`.

- **Revision v1.19 (2026-11-30, wire 1.8.0, `fixtureVersion` 21)**: the §9.2 discovery registry and the §2.2 transport edge cases become conformance families. `discoveryCases` read the per-workspace registry file the runtime wrote at boot (profile entry fields, `url` matching the certified endpoint, canonical `workspaceRoot`, mode `0600`, and the sibling profile a read-modify-write must preserve) and run only when the certifier supplies `--discovery-workspace`; `wireCases` send frames the ordinary request model cannot express (malformed JSON, missing method, batches, notifications, wrong `Content-Type`, `maxBodyBytes`) and run only on the transports a case names. §2.3 now says the SSE per-client buffer is bounded: a client that stops reading is disconnected and replays from `Last-Event-ID`, never silently loses events. Additive: no method, field or error code changes meaning; a wire 1.8.0 adapter stays valid.

- **Revision v1.18 (2026-11-30, wire 1.8.0, `fixtureVersion` 20)**: the negative contract is codified. A request that carries a parameter whose capability the handshake does not advertise (for example `verify.sandbox` without `verify.sandboxRollback`) is refused with `-32006` and `data.reason="capability_not_advertised"`, never silently executed without it. The new opt-in `absenceCases` family proves the refusal for a read-write target of a declared profile (`sandbox-unadvertised-is-rejected`, backend); read-only deployments and runtimes that advertise the capability leave it out of their report. Wire `protocolVersion` 1.8.0 unchanged.

- **Revision v1.17 (2026-11-29, wire 1.8.0, `fixtureVersion` 19 unchanged)**: erratum only. §10.2 named `fixtureVersion` 18 and the §10.3 example reported wire 1.7.0 on fixtures 18; both now match the shipped suite (19 and 1.8.0), and the example's total matches the committed `go-gin` certificate (50/50). §1 lists the adapters that actually ship — React, Vue, Solid and Angular frontends, Go/Node/Python/.NET/Spring/PHP backends, Flask and Django included — instead of calling Solid planned and omitting the rest. No method, field, code or fixture changes: a wire 1.8.0 adapter stays valid and no report needs regeneration.

- **Revision v1.16 (2026-11-29, wire 1.8.0, `fixtureVersion` 19)**: `-32012 RATE_LIMITED` stops being reserved. A runtime MAY enforce a per-session request budget; it advertises `capabilities.sessions.rateLimit`, and a client MAY ask for a **stricter** budget in the handshake with `rateLimitRequests` (1..10000, clamped; a budget can only tighten). The handshake answers the granted budget as `rateLimit: {requests, windowSeconds}`. Once exhausted, the runtime answers `-32012` with `data.reason = "rate_limited"` and `data.retryAfterMs` **before** dispatching the method — the call must not take effect — while an expired session still answers `-32011` first, and `oumv/handshake` never consumes the new session's budget. A runtime without a limit omits the capability, the reply field and the code. The `rate-limited-answers-retry-after` fixture proves the whole chain in-session (request 3, three allowed calls, the fourth refused), so no separate certification run is needed. Additive: every method, field and code keeps its meaning; a wire 1.7.0 adapter stays valid, and a client gates on the advertised capability. The same fixture set also names the action (`conformance-probe`) in `apply-edit-inline-verify`, which is what lets a browser-backed controller answer the probe with a real verdict instead of a default `click` no page implements.

- **Revision v1.15 (2026-11-28, wire 1.7.0, `fixtureVersion` 18)**: the edit-then-check loop closes inside one call. A single-edit `oumv/applyEdit` (`replace`/`create`/`symbol`/`delete`/`rename`/`patch`; never the batch `edits` envelope) MAY carry `verify` — exactly the `oumv/verify` request params. After the bytes are written and syntax-checked, the runtime dispatches that probe in-process and returns the successful response as `result.verify`, or the dispatch failure as `result.verifyError` (`{code, message, data?}`, e.g. `-32601` when `verify` is not registered or `-32005` for an unknown action). The edit is **never** rolled back because verify failed — the guard order is unchanged (boundary → existence → syntax → `expectedVersion` rules → OCC → policy → write → verify) and verification is an observation after the mutation. Handshake gains `capabilities.mutate.inlineVerify`, advertised only when `applyEdit` is registered (so a read-only deployment never advertises it). A `-32009` patch-hunk miss now carries `data.nearest` (up to 5 best matches for the hunk target's first non-empty trimmed line, `[{line, text}]`) and `data.suggestedWindow` (`{startLine, endLine}`). Error registry v2 activates `target_not_found` on `-32009` and adds `verify_not_batchable` to `-32011`. Additive by construction — no field changes meaning, no method disappears — so a wire 1.6.0 adapter stays valid; a client gates the probe on the advertised capability.

- **Revision v1.14 (2026-11-28, wire 1.6.0 unchanged, `fixtureVersion` 17)**: the fixture that caught the guard-order divergence is fixed. `occ-conflict-rejected` sent `"value = 1"` as the replacement — syntactically fine for a JS/Python checker, invalid for C#/Java — so a runtime that follows §4.3 (syntax is guard 3, the OCC match guard 5) answered `-32002` where the case expected `-32001`. It now sends the adapter's own `${EDIT_CONTENT}`, which every language accepts, and still uses an all-zero `expectedVersion` to force the conflict. Documentation-and-fixture only: no method, field or wire change, so wire 1.6.0 adapters stay valid.

- **Revision v1.13 (2026-11-28, wire 1.6.0 unchanged, `fixtureVersion` 16)**: the workspace-policy refusal gets a name (§14.2). A runtime built with `permissions.query: false` still advertises `observeQuery.readOnly` and still registers `oumv/query` — the capability describes what the code can do — but every call answers `-32007 PERMISSION_DENIED` with `data.reason="query_disabled"` before the statement allow-list runs. That is the second and last use of `-32007` under §3.1 rule 5, the first being transport auth: mutation policy is method absence (§8.4/§8.5), query policy is a refusal of a registered method. Fixtures gain the opt-in `policyCases` family (`oumv-certify --policy`, `environment.policy: "query_disabled"`): one case asserts the refusal, one asserts that observe is unaffected. Additive: wire 1.6.0 adapters stay valid, and a runtime without a policy switch never runs the family.

- **Revision v1.12 (2026-11-28, wire 1.6.0 unchanged, `fixtureVersion` 15)**: the browser bridge becomes part of the protocol (new §7.4). A dev-only, same-origin channel lets a live page register with a server runtime, publish snapshots and traces, and accept `observe`/`verify` commands. Two optional capabilities describe it — `mutate.ephemeralDispatch` (verify may dispatch a synthetic DOM event or a registered action into the page; no file writes, no OCC token consumed) and `verify.surfaceDiff` (verify reports the interactive-surface diff) — and both are advertised only while the bridge is enabled; with the bridge on and no page attached, a browser-only target answers `-32008`. `surfaceDiff` stops being "frontend-only": a backend runtime with a page attached may return it, always as runtime evidence. Fixtures gain the `browserCases` family (`oumv-certify --browser`, `${BROWSER_TARGET}`/`${BROWSER_ACTION}`, `environment.browser: "attached"`). Additive: wire 1.6.0 adapters stay valid, and a runtime without a bridge is unaffected.

- **Revision v1.11 (2026-11-28, wire 1.6.0 unchanged, `fixtureVersion` 14)**: a read-only deployment becomes method absence instead of a per-handler refusal (§3.1 rule 5, new §8.5). The registry is closed and built at boot from the advertised capabilities, so `oumv/mutate`/`oumv/applyEdit`, `oumv/previewEdit`, `oumv/verify`, `oumv/build`, `mutation.apply` and `mutation.simulate` are not reachable and answer `-32601` when their capability is off, while handshake, observe, understand, getSource, index, cancel, query, state, causality and verification.assert stay. Handshake gains `capabilities.readOnly: true`, which is authoritative for clients: a client MUST NOT perform the edit through its own tools, because that would restore the write path the deployment removed. `-32007` narrows to transport auth (§12) and to workspace policy on a registered method (`permissions.query: false`). Fixtures: any case may carry `requiresCapability`, so mutating cases are dropped from a read-only report without lowering the level it attains, and the new `read-only-*` capability cases assert `-32601`, the `readOnly` flag and that observe still works. Additive: wire 1.6.0 adapters stay valid, and a runtime that does not advertise `readOnly` keeps answering `-32007`.

- **Revision v1.10 (2026-11-28, wire 1.6.0 unchanged, `fixtureVersion` 13)**: the transport auth refusal is codified (§2.2, §12) — HTTP 401 before dispatch for a missing/invalid/wrong-scheme credential, HTTP 403 (`data.reason="token_required_non_loopback"`) for a non-loopback bind with no token, both carrying the §5.1 envelope with `-32007`; SSE/WS under an authenticated binding must refuse unauthenticated connections too. Fixtures gain the gated `authCases` family and per-case `headers`; `oumv-certify --auth` runs the family and records `environment.auth: "required"`. Additive documentation of behavior every shipped runtime already implemented — no field, method or wire version changes, so wire 1.6.0 adapters stay valid.

- **v1.5.0 release (2026-11-27)**: wire `protocolVersion` **1.6.0**, document revision `v1.9-canonical`, `fixtureVersion` **11**. New methods: `oumv/previewEdit` (§4.4 — applyEdit's guard order as a dry-run with per-file `wouldApply`/`newVersion`/`diff`, never writing), `oumv/cancel` (§3 — best-effort cooperative cancellation by `requestId` or `target:"last"`), `oumv/index` (§14.1 — repo-wide symbol search, ranked exact > prefix > qualified-suffix > substring with reverse-edge counts), `observe.query` (§14.2 — runtime-enforced read-only SQL access, opt-in capability), `oumv/build` (§14.3 — run the build/test command and return structured `diagnostics`). Envelope gains `params.requestId` (echoed in replies; §2.1) and per-method `timeoutMs`; mutations accept `idempotencyKey` with first-result-wins replay (§3). Push transports gain the `diagnostic` event / `notifications/oumv.diagnostic` (§2.6) with `capabilities.events.diagnostic`. Error model: `-32010` activated as `STALE_RESOURCE_VERSION`, new `-32012 RATE_LIMITED`, and the whole code set is now generated from the canonical registry `schemas/errors.json` (errors.ts generated, spec/README tables checked 1:1 by the conformance suite). §11 adds `compatibility.json` (generated cross-repo compat matrix) and a deprecation-notice field; §12 formalizes non-loopback bindings (token required, TLS/tunnel, explicit-URL discovery, registry stays loopback-only). Handshake capabilities grow `mutate.preview`, `verify.build`, `index.symbols`, `observeQuery.readOnly`, `events.diagnostic`, `sessions.cancel`.

- **v1.4.0 release (2026-11-27)**: wire `protocolVersion` **1.5.0**, document revision `v1.8-canonical`, `fixtureVersion` **10**. New: `applyEdit` accepts a batch envelope — `edits: [{path, mode?, expectedVersion?, replacement?, hunks?}]` with 1..16 items, modes `replace|create|patch`, every item validated and syntax-checked before the first write, a write failure restoring the files already written (`-32603` + `data.rolledBack: true`), item-scoped errors carrying `data.editIndex`/`data.path`, and a per-item result `{status: "APPLIED", edits: [{path, newVersion, created?, hunksApplied?}]}`; advertised as `capabilities.mutate.multiFile` and proven by `apply-edit-batch-applies-all` and `apply-edit-batch-is-atomic`. Handshake gains `sessionTtlSeconds` (1..86400, clamped, echoed as the granted `ttlSeconds`) with `capabilities.sessions.ttlSeconds`, and the new `sessionCases` family proves an expired id answers `-32011` with `data.reason="session_expired"`. Certification: all six backend adapters, the Go/Python live servers and the React/Vue controllers re-run on fixtures v10.

- **v1.3.0 release (2026-11-27)**: wire `protocolVersion` **1.4.0**, document revision `v1.7-canonical`, `fixtureVersion` **9**. New: `verify.sandbox: {mode: "rollback"}` — one transaction for the whole request, evidence-gated `rolledBack`/`rollbackStatus`, `dbDiff {rollback, queries?, driver?}`, advertised as `capabilities.verify.sandboxRollback` and proven by the `verify-sandbox-rolls-back` capability case. Handshake capabilities now carry `transports` (the bindings a runtime actually mounted, §2.3/§2.4). `mutate.ephemeralDispatch` is documented here (it was already in the schema). Behavioural alignment: SSE ids are monotonic integers on every runtime, `Last-Event-ID` replays `trace` and `state`, WS `notifications/oumv.state` is bound to the handshake session, and the fixture v8 push cases certify those bindings. Certification: Go/Node/Python adapters at Level 3, Spring/PHP at Level 2 with the named L4 gap; Node Express/Fastify carry SSE and WS transport certificates.

- **v1.2.0 release (2026-11-27)**: wire `protocolVersion` **1.3.0**, document revision `v1.6-canonical`, `fixtureVersion` **7**. New: `applyEdit mode=patch` — `hunks: [{target, replacement, startLine?, endLine?, replaceAll?}]` spliced in order under OCC, literal match, exactly-one-unless-scoped, first failure aborting with no bytes written (`-32009 target_not_found` / `-32011 target_not_unique`), `hunksApplied` in the result. `getSource` gains `startLine`/`endLine` windows and the `ifVersion` dedup pointer (`{unchanged: true}` with no source). Clarified: `version` is the sha256 of the whole file even when the read returns a slice, so OCC never depends on the window. This release also aligns the shipped runtimes with §4/§5 (Python observe L0/L1/L4 shapes and deprecated `version`/`mode` fields, Go `getSource` unknown-symbol and `verify` unavailable-sandbox codes, `protocolVersion` validation on handshake, `understand` unresolvable target) and adds conformance cases for those conditions. Certification: all six backend adapters + React re-run on fixtures v7.

- **v1.1.0 release (2026-11-26)**: wire `protocolVersion` **1.2.0**, document revision `v1.5-canonical`, `fixtureVersion` **6** (25 cases). New: `applyEdit` modes `symbol` (replace one function/method/class without re-emitting the file), `delete` and `rename` (jail-checked, OCC, `renameTo`); `verify.steps` for ordered multi-request scenarios that share state (the duplicate-idempotency repro); observe `limit`/`cursor` with `hasMore`/`nextCursor` for L1/L4. New §12 security/rate-limit policy and the informative §13 cross-stack graph. Certification: all six backend adapters + React re-run on fixtures v6.

- **v1.0.0 release (2026-11-26)**: first stable release. Freezes document revision `v1.4-canonical`, wire `protocolVersion` **1.1.0** and `fixtureVersion` **4**. Certification: go-gin/go-chi/go-stdhttp/python-fastapi level 3 (18/18), React/Vite level 1 offline (15/18; L2–L3 need a browser tab). Tooling: `oumv-certify`, `oumv-lint-adapter`, adapter manifests with a capability gate.
- **v1.4-canonical (2026-11-26)**: normative transport bindings (§2.2 HTTP/batch, §2.3 SSE, §2.4 WebSocket, §2.5 stdio), §3 gains a session-lifecycle body (sessionId/TTL/disconnect, `session_expired`), §4 replaces prose with normative per-level/per-profile payloads, target grammar, mandatory-OCC guard order and the deprecated-alias table, §5 adds the full code table (JSON-RPC codes included, `-32010` reserved) plus method→code mapping and `error.data.reason`.
- **v1.3-guidance (2026-11-26)**: handshake negotiation rules (profile required, no over-claiming, absent capability = unsupported), new §9.2 Runtime Discovery & Agent Guidance (zero-footprint descriptor contract, first-contact activation, no-trace injection preference).
- **v1.2-conformance (2026-11-26)**: §10 rewritten — per-profile level definitions (frontend/backend), level-tagged fixtures (v2, `preconditions`), cumulative level derivation, mandatory-OCC guard case, and the certification report artifact (`schemas/conformance-report.json`) that a level claim must reference.
- **v1.1-retrofit (2026-11-24)**: Retrofit architecture — resource model & evidence metadata (§6), profiles (§7), normative Mutation Policy (§8: enabled-by-default with guardrails, production fail-closed), error codes −32007…−32011 / −32603, accumulator repository landscape (§9), language-neutral conformance fixtures.
- **v1.0 (2026-11-22)**: Initial draft — transports, handshake, four pillars, error codes −32001…−32006, conformance levels.
