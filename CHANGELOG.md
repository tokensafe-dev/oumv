# Changelog

## [1.21.5] - 2026-12-30

### Fixed

- `transports.ts`: replaced `O(N²)` WebSocket frame `Buffer.concat` accumulation with a chunk queue, rejected oversized fragmented continuation frames at header time before buffering past `MAX_WS_FRAME_BYTES`, cleared buffers on close/error, serialized concurrent `wsTransport` connects, and stripped IPv6 brackets in `rawHttpPost`/`wsTransport` (omitting TLS `servername` for IP literals).
- `session.ts`: guarded `ttlSeconds` and `maxSessions` with `Number.isFinite` so `NaN` cannot create un-evictable sessions or disable the session cap.
- `request-guard.ts` & `path-origin.ts`: rejected `blob:`/non-HTTP origins, embedded userinfo, leading-dot `.localhost`, and `[/?#@\\]` in `Host`; normalized non-wildcard `allowedHosts` entries so explicit `:80` entries match; aligned `evaluateOriginVector` host validation and trailing-slash workspace normalization.
- `path-jail.ts`: checked lexical path alongside canonical realpath for sensitive names and VCS internals (blocks symlink `.env -> safe.ts`).
- `crash.ts`: waited for `spawn`/`error`/`exit` before polling `launch.url` and re-checked `spawnError` after handshake so an `ENOENT` launch cannot falsely pass against a pre-existing server.
- `schema`/`protocol`/`schemas`/`gen-compat.mjs`: aligned Zod `SEMVER`/`SHA256` regexes, optional `browserTelemetry` item fields, `schemas/oumv-mutate.json#/$defs/VerifyRequest` v1.21 fields, and resolved `compatibility.json` from `root` in `--check`.

## [1.21.4] - 2026-12-30

### Fixed

- Avoid `Buffer.concat` copies and add explicit timeout in the oversized fragmented WebSocket continuation frame conformance test.

## [1.21.3] - 2026-12-30

### Fixed

- Security hardening across conformance and runtime-core: `path-origin`, `request-guard`, `transports` (WebSocket continuation frame limit & SSE framing), `crash.ts`, `discovery.ts`, `session.ts`, `descriptor.ts`, `path-jail.ts`, and `batch-edit.ts`.
- Spec, schema, and compatibility alignment: regenerated `compatibility.json` covering `v1.19.0`–`v1.21.3`, `SPEC.md` verify extensions, `x-oumv-spec-version: 1.11.0`, `packages/oumv` Apache-2.0 license metadata, and Zod semver/sha256 regex parity.
- Performance and correctness optimizations across `runtime-core` and `conformance`.

## 1.21.2 — 2026-12-26

### Fixed

- Regenerated `compatibility.json` for `v1.21.1` verify extensions and synced `packages/oumv/README.md` with the root README.
- Gated `.github/workflows/release.yml` behind the full reusable `ci.yml` workflow (`needs: [ci-gate]`) with least-privilege permissions.

## 1.21.1 — 2026-12-23

### Added

- Optional `oumv/verify` extensions for outbound side-effect interception (`sideEffects`: `fail_closed` | `record_stub` | `allow`, `allowHosts`), distributed sandbox session correlation (`sandboxSession`, `traceparent`), captured side effects (`sideEffectsCaptured`), and cross-service verify aggregation (`distributedChain`) across `schemas/oumv-verify.json`, `@oumv/protocol`, and `@oumv/schema`.

The wire contract is versioned by `protocolVersion` (currently **1.11.0**); this
changelog tracks the OUMV specification and its reference tooling.

## [1.21.0] - 2026-12-23

### Added
- Optional backwards-compatible `oumv/verify` extensions (`schemas/oumv-verify.json`, `packages/protocol/src/verify.ts`, `packages/schema/src/index.ts`, `spec/SPEC.md` §4.5):
  - Declarative `expect` assertions (`statusCode`, `fields`, `predicates`, `state`, `sqlInvariants`) with `assertionStatus` and `assertionMismatches[]`.
  - Separation of `transportStatus` (`passed | failed`) from `assertionStatus` (`passed | failed | not_checked`).
  - `sandbox.mode: "ephemeral"` (isolated disposable DB/schema allowing real commits) and `bypassSandbox`.
  - `contractSchema` and `contractValidation` (`passed | failed | unavailable`).
  - PII-free `dbDiff` extensions: `tableDiffs`, `constraintViolation`, `deferredChecked`, `foreignKeysEnabled`, `savepointUsed`.
  - `faultOrigin` (`application | oumv_adapter | sandbox`) and fail-open `adapterWarnings[]`.
- Handshake capabilities under `capabilities.verify`: `sandboxEphemeral`, `assertions`, `contractValidation`, `faultAttribution`.

## [1.20.1] — 2026-12-20 (wire 1.11.0, fixtures v33, revision v1.40)

**Cross-language `O_EXCL` locking, canonical sensitive-path policy, and conformance/runtime-core hardening.**

* Added canonical `fixtures/sensitive-paths.json` (allowing `.env.example`/`.sample`/`.template`; denying `.git/`, `.tokensafe/keys/`, `.npmrc`, `.pypirc`, `.netrc`, `credentials.json`, `service_account.json`, `secrets.{json,yaml,yml}`, `id_{rsa,dsa,ecdsa,ed25519}*`, `*.{pem,key,p12,pfx,jks,keystore}`) and aligned `path-jail.ts` and `path-origin.ts`.
* Unified cross-language lock protocol in `file-lock.ts` (`$TOKENSAFE_HOME/locks/<sha256(realpath(abs))[:16]>.lock`, `O_EXCL` JSON `{pid, startedAt, token}`, `.reclaim` guard, `2s` empty-lock grace, owner-token release, timeout throws).
* Hardened `fs-atomic.ts`, `batch-edit.ts`, `session.ts`, `request-guard.ts`, `descriptor.ts`, `crash.ts`, and `transports.ts` (`wss://`, frame/handshake limits, case-insensitive headers, OCC conflict diff order, and strict UTF-8 decode).
Packages: `tokensafe-oumv` 1.20.1, `@oumv/runtime-core` 0.1.0, `@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0, `@oumv/conformance` 0.4.0.

## [1.20.0] — 2026-12-18 (wire 1.11.0, fixtures v33, revision v1.40)

**Optional browser telemetry on `VerifyResult`.**

* `VerifyResult` gains an optional `browserTelemetry` object — bounded `errors` (≤10) and `networkErrors` (≤20) lists, a `layoutShift` summary and an `aria` summary — across `@oumv/protocol`, `@oumv/schema` (Zod) and `schemas/oumv-verify.json`. The field is optional and additive, so existing verdicts stay schema-valid.
Packages: `tokensafe-oumv` 1.20.0, `@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0, `@oumv/conformance` 0.4.0.

## [1.19.1] — 2026-12-16 (wire 1.11.0, fixtures v33, revision v1.40)

**Self-contained TypeScript declarations for `tokensafe-oumv/runtime-core`.**

* Fixed `tsup` DTS bundling (`dts.resolve: ['@oumv/runtime-core']`) so `dist/runtime-core.d.ts` and `dist/runtime-core.d.cts` inline all exported symbols without requiring workspace-private `@oumv/runtime-core` on npm.

## [1.19.0] — 2026-12-16 (wire 1.11.0, fixtures v33, revision v1.40)

**Shared `@oumv/runtime-core` primitives, `tokensafe-oumv/runtime-core` export, and 6-language protocol codegen.**

* **New `@oumv/runtime-core` & `tokensafe-oumv/runtime-core` export.** Extracted zero-dependency Node stdlib runtime primitives (`fs-atomic`, `file-lock`, `occ` conflict diffs, `path-jail`, `request-guard`, `session`, `descriptor`, `batch-edit`) and exposed them via `./runtime-core`.
* **6-language codegen & CI fixture guards.** Added `scripts/gen-protocol-artifacts.mjs` (Node, Go, Python, .NET, Java, PHP error enums/codes) and `scripts/check_fixture_version.mjs`.
Packages: `tokensafe-oumv` 1.19.0, `@oumv/runtime-core` 0.1.0, `@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0, `@oumv/conformance` 0.4.0.

## 1.18.3 — 2026-12-15 (wire 1.11.0, fixtures v33, revision v1.40)
**Schema strictness, descriptor/handshake parity, and spec alignment.**

* **JSON Schema & Zod parity.** Tightened strict schema closure across `schemas/descriptor.schema.json`,
  `schemas/resources.schema.json`, `schemas/oumv-{build,cancel,index,preview,query}.json`, and `schemas/oumv-handshake.json`
  (`pid`, `authToken`, `wss://`, `workspaceId`, `minVersion`, `negotiatedVersion`, and `unsupported_version`),
  and aligned `@oumv/protocol`, `@oumv/schema`, and `vitest.config.ts` ESM path resolution.
* **Spec & adapter manifest hygiene.** Resolved contradictions in `spec/SPEC.md` and aligned `fixtureVersion: 33`
  across `{react,vue,solid,angular}-vite.json`.
Packages: `tokensafe-oumv` 1.18.3, `@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0, `@oumv/conformance` 0.4.0.

## 1.18.2 — 2026-12-14 (wire 1.11.0, fixtures v33, revision v1.40)

**IPv6 Host normalization, §14.3 trust boundary clarification, and dependency/CI hardening.**

* **IPv6 bracket normalization (§12.1 / conformance).** `path-origin.ts` normalizes
  bracketed `[::1]` hosts via `originHost(parsed.hostname)` before loopback lookup,
  and `fixtures/path-origin-vectors.json` adds the `loopback-ipv6-control` vector.
* **Build policy trust boundary (§14.3).** `spec/SPEC.md` §14.3 explicitly gates
  repository-local `.tokensafe/oumv.json` build commands/allowlists behind explicit
  host/user opt-in (`TOKENSAFE_OUMV_ALLOW_REPO_BUILD=1` or user-owned
  `~/.tokensafe/oumv.json`) and mandates argv execution without a shell.
* **Dependencies & CI.** Upgraded `zod` (`^4.6.7`, with explicit `z.record(key, val)`
  compatibility in `@oumv/schema`) and `vitest` (`^4.1.12`), added `pnpm.overrides` for
  `esbuild`/`vite`, switched workflows to `--frozen-lockfile`, and pinned GitHub Actions
  to full commit SHAs.
Packages: `tokensafe-oumv` 1.18.2, `@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0, `@oumv/conformance` 0.4.0.

## 1.18.1 — 2026-12-13 (wire 1.11.0, fixtures v33, revision v1.40)

**The cancel case no longer fails on a host that cannot serve two frames at once.**
`cancel-active-build-is-cancelled` sends a build and cancels it within milliseconds. On a
host whose concurrency is per request rather than per connection — PHP's built-in server
forks workers that all accept the same socket, so a worker blocked in the build can be
handed the cancel too and only reads it after the build has exited — the cancel answers
`finished` (or `not_running`) through no fault of the adapter, and a `php -S` wire probe
went red roughly one run in three. The case now repeats the attempt a bounded five times
with a fresh `requestId` per attempt: the claim under test is that the adapter cancels an
in-flight build, not that the host can run the two frames concurrently, and a cancel that
never works still fails — the report then names every attempt's answer
(`5 attempts failed: cancelled=false (finished), …`). No fixture, schema, case id or
report field changed; a runtime that wins the race on the first attempt is unaffected.
Packages: `tokensafe-oumv` 1.18.1, `@oumv/conformance` 0.4.0.

## 1.18.0 — 2026-12-12 (wire 1.11.0, fixtures v33, revision v1.40)

**Two claims about a write are now certifiable, and one guard is corrected.**

* **Kill-during-write (§4.3).** A runtime killed between the first and the last byte of a
  write MUST leave the previous bytes or the complete new bytes — never a mix, never a
  truncated file. The claim is about the file, not the process, so it cannot be proven
  over JSON-RPC: `fixtures/conformance-cases.json` gains the `crashCases` family and
  `oumv-certify` implements the probe on the host side
  (`--crash-command`, `--crash-workspace`, `--crash-readiness-ms`): it launches the
  runtime, sends a mutation, `SIGKILL`s it mid-write and reads the target back. A run
  without the launch flag reports the family as `n/a`, not `notRun` — the probe never
  applied and no certificate claims the property without it. The probe is proven by
  three reference runtimes in `test/crash.test.ts` (rename-over-target passes,
  in-place write fails, a runtime that never handshakes fails with a reason).
* **Per-path `If-Match` lease (§4.3).** A single edit MAY carry its `expectedVersion` in
  the `If-Match` header; the header is a lease, not a bypass — the same guard order and
  the same `-32001`/`version_mismatch` answer, a disagreeing pair is `-32602`
  (`if_match_conflicts_with_expected_version`), a batch never reads it and `create`
  ignores it. `apply-edit-if-match-lease-applies` and
  `apply-edit-if-match-lease-stale-rejected` prove the read. Reading the header is a MAY,
  so the pair is an opt-in family of its own (`leaseCases`,
  `oumv-certify --if-match-lease`): a runtime that ignores `If-Match` certifies at its
  usual level instead of failing a case it never promised. Because the body alone
  cannot prove the lease is absent, `ApplyEditRequest` no longer requires
  `expectedVersion` in the single-edit variants; a runtime that ignores the header still
  refuses a version-less edit with `-32011` `expected_version_required`.
* **The `Host` check yields to a credential (§2.2/§12).** A runtime that requires a
  credential on *every* request — including the handshake — MAY skip the loopback
  `Host` allowlist: a DNS-rebinding page cannot attach the header, so the token already
  closes the hole. The opt-in `crossSiteCases` family gains
  `handshake-with-token-skips-host-check` for it.
* **`multi_step_unsupported` (§5.1, registry v5).** The reason a runtime gives when it
  serves a one-shot action but not a multi-step `verify` is now in `schemas/errors.json`
  instead of existing only in prose.
* **`componentId` on the read methods (§4.2/§7.4).** `observe` and `understand` accept
  `componentId` in their published request schemas, matching the prose that lets a
  caller address one component instead of the whole page.

`fixtureVersion` is 33, wire `protocolVersion` stays 1.11.0 — every addition is opt-in
and a 1.11.0 runtime keeps certifying at the level it earned.

Packages: `tokensafe-oumv` 1.18.0.

## 1.17.17 — 2026-12-03 (wire 1.11.0, fixtures v31, revision v1.37)

**The contract packages agree on `understand`.** `@oumv/protocol` now models the
payload the schema and the conformance reference runtime already emit —
`impact.affectedSymbols/breakingRisk/summary/observed` and
`causality.traceChain/rootCause/statusCode/observed` — and `UnderstandResultSchema`
plus `ContractParity` cover the pair, so a field added on one side is a `tsc` error
instead of silent drift.

Also fixed: `oumv-certify --help` documents the wire-1.11 `X-OUMV-Auth-Token`
credential header; the SSE client joins multi-line `data:` fields with `\n` per the
SSE spec; `PreviewEditParamsSchema` rejects `edits` combined with any single-edit
field; `--stdio ""` answers a clear error instead of a `spawn` TypeError; the
cancel conformance case waits until the transport reports the build in flight
(`RpcTransport.pending`) instead of firing after a fixed 50 ms; README badges and
the fixture table match the tree again, and the npm README is byte-identical to the
repository README.

Packages: `tokensafe-oumv` 1.17.17.

## 1.17.16 — 2026-12-03 (wire 1.11.0, fixtures v30, revision v1.37)

**The path/origin decisions have one reference.** `fixtures/path-origin-vectors.json`
pins every allow/deny decision of the workspace jail and the Host/Origin policy to
the language-neutral conformance case that proves it; §12.1 states the contract and
`packages/conformance/src/path-origin.ts` is the executable reference, with
`path-origin-vectors.test.ts` failing on drift between the artifact, the reference
and the case mapping.

The revision also records the cancellation decision: `-32013 REQUEST_CANCELLED` stays
reserved, and cancellation remains `-32008` with `data.reason="cancelled"`.

Packages: `tokensafe-oumv` 1.17.16.

## 1.17.15 — 2026-12-02 (wire 1.11.0, fixtures v30, revision v1.36)

**Sessions are metered, and bound to the credential.** Wire 1.11.0 makes the
handshake session mandatory wherever the runtime advertises a rate limit or
idempotency: a stateless call answers `-32011` with `data.reason="session_required"`
instead of silently skipping the budget. A session records the SHA-256 of the auth
token presented at handshake and dies (`session_expired`) under any other token.
`X-OUMV-Auth-Token` is now the canonical credential header (`X-OUMV-Session-Token`
is accepted as a legacy alias until the next MAJOR), and the §9.2 descriptor names
the field `authToken` while still writing `sessionToken` for one MINOR.

`fixtureVersion` 30 adds `session-required-when-rate-limited` and
`apply-edit-batch-stale-lease-refused`: a two-item batch whose second item carries
a stale `expectedVersion` is refused whole with `-32001`, and the first item's
create leaves no file. The conformance runners (TypeScript, Go, Python) handshake
once per transport and carry that session into every dispatched case.

The error registry moves to registryVersion 4 (`session_required` under `-32011`).

Packages: `tokensafe-oumv` 1.17.15.

## 1.17.14 — 2026-12-02 (wire 1.10.0, fixtures v29, revision v1.35)

**The reason registry is part of the document now.** §5.1.1 is generated from
`schemas/errors.json` and lists every registered `data.reason` under its code;
`packages/conformance/test/errors-spec.test.ts` cross-checks the SPEC table,
the generated block and the registry on every CI run.

Packages: `tokensafe-oumv` 1.17.14.

## 1.17.13 — 2026-12-02 (wire 1.10.0, fixtures v29, revision v1.34)

**Wire 1.10.0.** Two payloads gain structured fields instead of free-form labels.

- `runtimeInfo.workspaceRoot` is now REQUIRED in the handshake result: the absolute
  realpath of the workspace the runtime serves, so a client can compare it with the
  descriptor's `workspaceRoot` before trusting an endpoint.
- `scope.dispatch` is now REQUIRED and enumerated (`in-process` | `http-loopback` |
  `browser`): the surface that actually executed a verification, replacing the
  invented `checked` labels as the machine-readable answer.
- `wireCases` gained `expectResultPaths`; `handshake-runtime-info-workspace-root`
  certifies the handshake field over http, ws and stdio.

Packages: `tokensafe-oumv` 1.17.13.

## 1.17.12 — 2026-12-02 (wire 1.9.0, fixtures v28, revision v1.33)

**Wire 1.9.0.** The minor is bumped for the MUSTs added since 1.8.0: policy-first
guard order, mandatory `mode` with symbol/hunks/renameTo, `negotiatedVersion`,
per-session rate-limit budgets, `-32008` timeout/cancelled reasons and the §12
credential boundary. Every runtime answers 1.9.0 in the handshake; the wire
examples and compatibility table are regenerated. The error registry
(registryVersion 3) already names `idempotency_key_reused`, `timeout`,
`cancelled`, `host_not_allowed` and `origin_not_allowed`.
Packages: `tokensafe-oumv` 1.17.12.

## 1.17.11 — 2026-12-02 (wire 1.8.0, fixtures v28, revision v1.32)

**The production gate is certifiable.** The opt-in `productionCases` family proves
that a runtime started with `APP_ENV=production` and no acknowledgement does not
serve `/__oumv/rpc`, while the token-acknowledged production runtime serves the
handshake. `oumv-certify --production --locked-url <url>` runs it beside the
normal suite; `--production-only` writes just the gate certificate.
Packages: `tokensafe-oumv` 1.17.11.

## 1.17.10 — 2026-12-02 (wire 1.8.0, fixtures v27, revision v1.31)

**The remaining session and patch gaps are certified.** `disconnected-session-is-rejected`
closes a live session and requires `-32011` `session_expired` on the next call;
`apply-edit-batch-over-16-rejected` refuses 17 edits with `-32011`; and
`apply-edit-patch-target-not-unique` refuses a hunk target that occurs twice with
`-32011` instead of editing one arbitrary occurrence. Packages: `tokensafe-oumv`
1.17.10.

## 1.17.9 — 2026-12-02 (wire 1.8.0, fixtures v26, revision v1.30)

**The §12 credential boundary is certified.** `get-source-refuses-credential-file`
and `apply-edit-refuses-credential-file` require `-32003` for `.env` and the
sibling credential names; the write case is gated on `mutate.occ` so read-only
deployments drop it, while the read case applies everywhere. The reference
runtime refuses the same names. Packages: `tokensafe-oumv` 1.17.9,
`@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0, `@oumv/conformance` 0.4.0.

## 1.17.8 — 2026-12-02 (wire 1.8.0, fixtures v25, revision v1.29)

**The timeout family is on by default for certifier runs.** A certifier script
exports `TOKENSAFE_CONFORMANCE_TIMEOUT_CASES=1`; the runner reads it when the
call site does not pass `timeoutCases`, and still skips the case when the
target does not advertise `verify.build`. Packages: `tokensafe-oumv` 1.17.8.

## 1.17.7 — 2026-12-02 (wire 1.8.0, fixtures v25, revision v1.29)

**Timeouts have a conformance family.** `timeoutCases` is opt-in (`oumv-certify
--timeout-cases`): a build whose budget is smaller than the command's runtime
must answer `-32008` with `data.reason="timeout"` instead of a fabricated
verdict. The reference runtime models it; a target opts in once its build
command is allowlisted and its timeout maps to `-32008`. `fixtureVersion` stays
25 because the family is additive and never runs by default.

## 1.17.6 — 2026-12-02 (wire 1.8.0, fixtures v25, revision v1.28)

**Idempotent replay and rename conflicts are certifiable.** Packages:
`tokensafe-oumv` 1.17.6, `@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0,
`@oumv/conformance` 0.4.0. `idempotency-key-replays` creates a file twice with
one `idempotencyKey` and requires the cached result; `rename-over-existing-
rejected` requires `-32001` instead of overwriting. Reference runtime file
existence now distinguishes seeded files from create targets, and delete/rename
maintain that map. `fixtureVersion` 25.

## 1.17.5 — 2026-12-02 (wire 1.8.0, fixtures v24, revision v1.27)

**The OCC race has a conformance case.** Packages: `tokensafe-oumv` 1.17.5,
`@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0, `@oumv/conformance` 0.4.0.
`occ-parallel-single-winner` fires four identical `oumv/applyEdit` requests at
once and requires exactly one success and three `-32001` answers; the runners
gained a `parallel` primitive (and an `idempotencyReplay` one) and skip it on
stdio, where a single stream cannot interleave frames. `fixtureVersion` 24.

## 1.17.4 — 2026-12-01 (wire 1.8.0, fixtures v23, revision v1.26)

**The handshake states the version both sides will speak.** Packages:
`tokensafe-oumv` 1.17.4, `@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0,
`@oumv/conformance` 0.4.0. `oumv/handshake` now answers `negotiatedVersion`
— the client's requested MINOR when the runtime serves it, else the served
`protocolVersion` — and the conformance handshake case asserts it. Runtimes
that predate the revision omit the field; clients must fall back to
`protocolVersion`. Wire, fixtures and methods are unchanged.

## 1.17.3 — 2026-12-01 (wire 1.8.0, fixtures v23, revision v1.25)

**The error registry names the reasons runtimes already send.** Packages:
`tokensafe-oumv` 1.17.3, `@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0,
`@oumv/conformance` 0.4.0. Registry version 3 adds `idempotency_key_reused`,
`origin_not_allowed`, `host_not_allowed`, `token_required_non_loopback`,
`timeout`, `cancelled` and `request_id_required`, so a certificate no longer
reports a reason the contract does not define. Wire, fixtures and methods are
unchanged.

## 1.17.2 — 2026-12-01 (wire 1.8.0, fixtures v23, revision v1.24)

**The loopback Host/Origin guard is certifiable.** Packages: `tokensafe-oumv` 1.17.2,
`@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0, `@oumv/conformance` 0.4.0. The new
opt-in `crossSiteCases` family proves what the security section already required —
a foreign or `null` `Origin` is refused, a DNS-rebinding `Host` is refused unless
allowlisted, and a loopback request without either header still answers — and
`oumv-certify --cross-site` runs it. Wire version, fixture set and methods are
unchanged.

## 1.17.1 — 2026-12-01 (wire 1.8.0, fixtures v23, revision v1.23)

**Request and response objects are closed.** Packages: `tokensafe-oumv` 1.17.1,
`@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0, `@oumv/conformance` 0.4.0. No wire
version, fixture set or method changes: the spec text now matches the published
schemas (`unevaluatedProperties: false`), so an undeclared field is not part of
the contract and a runtime MAY answer `-32602` instead of pretending to honour it.

## 1.17.0 — 2026-12-01 (wire 1.8.0, fixtures v23, revision v1.22)

**A scoped edit must name its mode, and a build command must be allowlisted.**
Packages: `tokensafe-oumv` 1.17.0, `@oumv/protocol` 0.4.0, `@oumv/schema` 0.4.0,
`@oumv/conformance` 0.4.0. The wire version is unchanged; the fixture file moves
22 → 23, so committed certification reports must be regenerated with this suite.

- **Spec v1.22.** `mode` is mandatory when `symbol`, `hunks` or `renameTo` is
  present: an absent or `replace` mode answers `-32602` with
  `data.reason=mode_required_with_symbol|mode_required_with_hunks|mode_required_with_rename_to`
  instead of ignoring the field and overwriting the whole file. `previewEdit`
  shares the rule, and the check runs before `expectedVersion`/OCC so a stale
  version cannot mask the violation. `oumv/build` refuses a client-supplied
  command outside the host allowlist with `-32003`
  `data.reason=build_command_not_allowed`; the host's own configured command and
  the inert `true`/`false` probes stay allowed.
- **Fixtures 23.** `apply-edit-symbol-without-mode-rejected` (level 2, ordered)
  and `build-command-not-allowlisted-rejected` (level 3, capability
  `verify.build`).
- **Reference runtime** implements both refusals, and the skill shipped with the
  engine names the rule.

## 1.16.0 — 2026-12-01 (wire 1.8.0, fixtures v22, revision v1.21)

**Certification can no longer be passed by omission, and the published schemas match
the wire.** Packages: `tokensafe-oumv` 1.16.0, `@oumv/protocol` 0.4.0, `@oumv/schema`
0.4.0, `@oumv/conformance` 0.4.0. Fixture file and wire version are unchanged, but the
runner is stricter, so committed reports should be regenerated with this runner.

- **Conformance (`@oumv/conformance`).** A runtime that does not declare `readOnly: true`
  must advertise `mutate.occ` to reach Level 2: its Level-2+ OCC cases are recorded
  failed instead of being dropped (the Level-1 `missing-resource-rejected` is still
  dropped). When the runner probes capabilities itself and the handshake fails, gated
  cases fail with the probe error. Reports name the negotiated wire version as
  `specVersion`. The rate-limit session case measures the granted budget, not the
  requested one. Cleanup calls get unique request ids.
- **`oumv-certify`.** Exits 1 when `notRun` is non-empty; handshakes with
  `protocolVersion` (an empty handshake is `-32602`, §5.2); rejects a non-numeric or
  out-of-range `--min-level`/`--timeout` instead of comparing against `NaN`.
- **Transports.** HTTP reads the body inside the timeout and aborts the fetch; stdio
  handles spawn errors without crashing and drops timed-out pending entries; the
  WebSocket client parses the upgrade answer as bytes, verifies `Sec-WebSocket-Accept`,
  reassembles continuation frames, answers pings and fails pending calls on close.
- **JSON Schemas.** `oumv-envelope.json` accepts a `null` id on requests, results and
  errors and gains a notification branch. `CommonParams` (`sessionId`, `requestId`,
  `timeoutMs`, `idempotencyKey`) is defined once and merged into every request schema
  through `$ref` + `unevaluatedProperties: false`, so the strict request schemas stop
  rejecting the fields §2.1/§3 allow.
- **Types and Zod (breaking, 0.x minor).** `@oumv/protocol` and `@oumv/schema` now follow
  the JSON Schemas: observe takes `target`/`limit`/`cursor` and defaults `format` to
  `json` (`sexp` is gone); `getSource` takes `path` (not `filePath`); the batch
  `applyEdit` schema refuses `verify` instead of stripping it; the handshake carries
  `profile`, `rateLimit`, `rateLimitRequests` and `readOnly`, with `mutate`/`verify`
  optional so read-only handshakes validate; verify steps have no `id`, `timings` and
  `scope` are required and `dbDiff.queries` is a count; applyEdit results carry
  `symbol`/`newPath`/`deleted` and may omit `newVersion`. Every Zod schema is typed
  with `satisfies z.ZodType<T>` plus a compile-time key-and-type parity check, and the
  root `tsconfig.json` maps `@oumv/*` to source so `tsc` checks against it, not `dist/`.
  A new test runs every golden wire capture and fixture request through both schemas.
- **Spec (revision v1.21).** Normative `Host`/`Origin` checks for loopback runtimes,
  WebSocket upgrade included (DNS rebinding); `idempotencyKey` bound to a request hash
  (`-32011` `idempotency_key_reused`); the policy guard runs first; §3.1 rule 6 agrees
  with v1.18 (`capability_not_advertised`); the stale "Stable — v1.5.0" status and the
  missing v1.18 changelog entry are fixed.
- **Tooling.** `packageManager` pins `pnpm@11.29.0` (with its sha512): pnpm 12.x
  publishes no native binaries, so a standalone pnpm could not switch to the old
  `12.3.4` pin and `pnpm test` never started. The lockfile is unchanged.

## 1.15.0 — 2026-11-30 (wire 1.8.0, fixtures v22, revision v1.20)

**Certification is honest about what it ran, and the suite pins the edges it used to
describe.** Reports carry `familyCoverage`/`notRun`, so a family that was applicable
but never executed is visible and fails the gate; every backend now runs the HTTP
wire and discovery families (FastAPI over a real server, Node/Next/Elysia descriptors,
Java HTTP, a PHP HTTP wire probe). Fixtures v22 pin the JSON-RPC envelope (object id
= `-32600`, null id echoed, null params = `-32602`), raw-byte fidelity (BOM+CRLF keeps
its OCC token), the symlink jail (`-32003`), a stale second writer (`-32001`) and a
batch with an expired session. Go, Python, Node/Bun, Java, PHP, .NET and the four
browser adapters were updated and recertified; all 53 backend reports and 8 browser
certificates are green at fixtureVersion 22.

## Unreleased — 2026-11-30 (wire 1.8.0, fixtures v21, revision v1.19)

**The suite now certifies the files and frames it used to describe.** `discoveryCases`
read the §9.2 registry the runtime wrote at boot — profile entry, endpoint URL,
canonical `workspaceRoot`, mode `0600`, and the sibling profile a read-modify-write
must preserve — and `wireCases` send the frames the ordinary request model cannot
express (malformed JSON, missing method, batches, notifications, wrong
`Content-Type`, `maxBodyBytes`). Every server certificate now carries the discovery
case; every HTTP certificate carries the six transport cases; the `oumv-certify`
CLI grew `--discovery-workspace`. §10.2 was rewritten for nine gated families, and
the Go and Python runners learned `absenceCases` (they had silently ignored it) plus
the two new families. §2.3 now bounds the SSE per-client buffer: a slow consumer is
disconnected and replays from `Last-Event-ID`, never buffered without bound. All 60
committed reports are regenerated at `fixtureVersion` 21. Package versions are
unchanged: this is a suite and specification revision, not a release.

**The negative contract has a certificate.** A request that needs a capability the
handshake does not advertise is refused with `-32006` and
`data.reason="capability_not_advertised"` instead of running unsandboxed. The new
opt-in `absenceCases` family proves it (profile- and read-only-gated); the Java and
PHP sidecars gain `sandbox-unadvertised-is-rejected` and certify 50/50, and Go,
Node, Python and ASP.NET Core normalise the same refusal. All 60 committed reports
are regenerated at `fixtureVersion` 20. Package versions are unchanged: this is a
suite and specification revision, not a release.

**Discovery is universal.** ASP.NET Core writes the §9.2 registry on
`ApplicationStarted` (bound port, `0600`, merged with the frontend entry) and
deletes its profile on `ApplicationStopping`; the Go gin/chi/net/http mounts accept
an explicit `PublicURL` (or `TOKENSAFE_OUMV_APP_URL`) and `tokensafe inject` passes
a literal listen address instead of silently relying on port scan.

## v1.14.1 — 2026-11-30 (wire 1.8.0, fixtures v19, revision v1.17)

**Next.js proves the DB sandbox.** `backend/next` now claims
`verify.sandboxRollback` at level 2. The certification harness wires
`sandbox.db.run`, the probe route writes a row, and the hook restores it; the
regenerated `next-app-router.json` is 53/53 with the passing
`verify-sandbox-rolls-back` case, and the module waiver in
`scripts/profile-waivers.json` is gone. Java and PHP keep their waiver: a
sidecar dispatches verify over HTTP and does not own the application's
transaction.

**Angular's dev-server boundary is machine-readable.** The limitation that had
only lived in `docs/ADAPTERS.md` is now in `adapters/angular-vite.json`:
the adapter mounts through the Vite dev server only, and the Angular CLI dev
server (`ng serve` / `@angular/build`) exposes no third-party Vite plugin hook.

**378 claims across 18 manifests.** The profile-completeness gate now counts
378 claimed + 28 waived = 406 applicable slots, and `--reports` proves every
claim against the adapter's own certificate.

## v1.14.0 — 2026-11-29 (wire 1.8.0, fixtures v19, revision v1.17)

**Angular is the eighteenth adapter.** It keeps the frontend shape — one plugin line,
no application code — but every piece is Angular-specific where Angular is: the bridge
walks the DOM and asks the dev build's `window.ng` for the owning component
(`getComponent` / `getOwningComponent`, inputs from `getDirectiveMetadata`), and a new
static `@Component` scanner supplies the file and class range because Angular has no
`_debugSource`/`__file` equivalent. The bridge is injected head-prepend so
`window.__OUMV_ANGULAR__` exists before `bootstrapApplication`. Certified Level 3 in a
real Chrome tab: **50/50** cases, and **27/27** in the §8.5 read-only run.

**Named limits, not footnotes.** Discovery needs an Angular dev build (`ngDevMode`);
Angular is served through the Vite dev server with `@analogjs/vite-plugin-angular` 3.x,
so the Angular CLI dev server (`ng serve` / `@angular/build`) is out of scope — it has
no third-party Vite plugin hook. Source locations are matched by class name, and
`templateUrl` templates are not indexed. All three live in the manifest limitations and
`docs/ADAPTERS.md`.

**377 claims across 18 manifests.** The profile-completeness gate now counts
377 claimed + 29 waived = 406 applicable slots, and `--reports` proves all 84 frontend
claims against the four committed browser certificates.

**Errata, no wire change.** Document revision v1.17-canonical fixes stale numbers in
`spec/SPEC.md`: §10.2 said `fixtureVersion` 18, §10.3's example reported wire 1.7.0 on
fixtures 18, and §1 still called Solid planned while omitting Flask, Django and Angular.
`docs/ADAPTERS.md` frontend rows said 47/47 while the certificates said 50/50; they are
re-derived from the reports now. Wire stays 1.8.0, fixtures stay v19, and the per-schema
`x-oumv-spec-version` markers are untouched — each names the revision that schema last
changed at, and the adapter contract itself did not change.

## v1.13.1 — 2026-11-29 (wire 1.8.0, fixtures v19, revision v1.16)

**The npm page of a wire-1.8.0 release said wire 1.7.0.** `packages/oumv/README.md`,
the file npm publishes, was a stale copy: it still announced v1.11.0 as the
standard release, carried no Flask/Django row, and its versioning table named
document revision v1.15-canonical, wire 1.7.0 and fixture set v18. It is now
byte-identical to the repository README, CI diffs the two on every push, and the
changelog carries the entries for v1.12.0, v1.12.1 and v1.13.0 that were missing.
Documentation only.

## v1.13.0 — 2026-11-29 (wire 1.8.0, fixtures v19, revision v1.16)

**A rate limit is a refusal, not a reservation.** `-32012 RATE_LIMITED` had been
registry-reserved since v1.0; wire 1.8.0 makes it real. A client may ask for a
stricter per-session budget in the handshake (`rateLimitRequests`, clamp
1..10000, tighten-only) and the response reports the granted
`rateLimit {requests, windowSeconds}`. The budget is charged after session
validation and before dispatch, so an expired session still answers `-32011`
first and a refusal never reaches a handler; the handshake itself is free. A new
session case (`rate-limited-answers-retry-after`) proves it in every certificate.

**Seventeen adapters, every claim provable.** Spring and PHP take `--db` and serve
read-only `oumv/query` over JDBC/PDO (49/49 each); Go and Node claim
`observeQuery` through their sandbox hooks; the three frontend controllers
advertise `mutate.inlineVerify` only while a page is attached and now serve
`verify.build`; **Flask** and **Django** join as WSGI adapters, 50/50 each. 356
claims across 17 manifests, each backed by a PASSED case in that adapter's own
certificate.

**The gaps are written down.** `scripts/check_profile_completeness.mjs` computes
every capability slot a profile can serve and fails unless each one is claimed or
waived with a reason: 356 claimed + 29 waived = 385 slots, 0 unaccounted. The
sidecar `verify.sandboxRollback` waiver is the honest one — a sidecar is not the
application's database session, so a rollback of its own connection would prove
nothing.

## v1.12.1 — 2026-11-28 (wire 1.7.0, fixtures v18, revision v1.15)

**The Go adapter pin follows the backend.** `go get .../go@v0.19.1` is the release
where the Go runtime reports L3 callee hints; the manifests were already
certified against it. No protocol change.

## v1.12.0 — 2026-11-28 (wire 1.7.0, fixtures v18, revision v1.15)

**One edit, one round trip.** A single-edit `oumv/applyEdit` may now carry the
same `verify` request and answers `result.verify` (or `result.verifyError` when the
probe itself fails while the edit stands). A patch hunk that misses reports where
it expected to land (`-32009` with the closest region), so a retry does not have
to re-read the file. Frontend controllers, Go, Node, Python and .NET implement it.

## v1.11.2 — 2026-11-28 (wire 1.6.0, fixtures v17, revision v1.14)

**The supported-stack table stops claiming a frozen wire.** The README table (and
therefore the npm package page) still listed Spring Boot and Laravel/Symfony as
"frozen at wire 1.5.0, Level 2 32/33" and had no Starlette or Solid row. It now
carries all fifteen stacks at Level 3, with the sidecars' `--app-url` entry point.
Documentation only.

## v1.11.1 — 2026-11-28 (wire 1.6.0, fixtures v17, revision v1.14)

**The npm package page is the real README.** `packages/oumv/README.md` — the file
npm publishes — still carried the MIT badge, the `v1.0-draft` protocol badge and
"planned" React/Vue adapters. It is now the repository README (Apache-2.0,
wire 1.6.0, the v1.11.0 release row). No protocol or manifest change.

## v1.11.0 — 2026-11-28 (wire 1.6.0, fixtures v17, revision v1.14)

**Every adapter is Level 3, every claim is proven, the unproven baseline is empty.**

**Java Spring and PHP Laravel/Symfony leave Level 2.** Both sidecars accept
`--app-url`: `oumv/verify` dispatches endpoint targets to the running application over
HTTP, the real response becomes an L4 trace (`method`, `path`, `statusCode`,
`durationMs`, `timestamp`), and `understand(causality)` is derived from that ring. Their
certification harnesses boot a real Spring Boot application (Maven, pinned distribution)
and a real Laravel application (Composer, pinned phar) so the dispatched responses are
genuine; without `--app-url` no request exists to observe, L4 answers `-32006` and the
sidecar advertises neither L4 nor causality. Both certify **45/45 Level 3** and claim
`observe.traces` + `understand.causality`; PHP also turns `verify.multiMetric` on (the
§4.5 envelope was already produced, the flag was off).

**Read-only evidence for every runtime.** Nine new certificates —
`go-{stdhttp,gin,chi}`, `node-{express,fastify}`, `next-app-router`, `bun-elysia`,
`dotnet-aspnetcore`, `python-fastapi` — plus React/Vue/Solid `*-readonly-browser.json`
in `agent-dom`. Go, Node and .NET also stop advertising `sessions.idempotency` in
read-only mode (it replays `applyEdit`/`previewEdit`, which such a runtime does not
register), a defect that would have failed the capability case with `-32601`.

**Starlette has one entry point.** `mount_tokensafe(app)` detects the host (FastAPI →
`TokenSafeFastAPI`, plain Starlette → `TokenSafeStarlette`); `mount_tokensafe_starlette`
stays as an explicit alias.

**The claim gate is green with no debt.** `scripts/claim-evidence-baseline.json` is
empty and both CI jobs (backend certificates, agent-dom browser certificates) run
`check_adapter_capabilities.mjs --reports`, which requires a PASSED case in the
adapter's own certificate for every manifest claim — 267 claims across 15 manifests.

## v1.10.0 — 2026-11-28 (wire 1.6.0, fixtures v17, revision v1.14)

**Two new adapters, fifteen total.** *Starlette* (`backend/starlette`) mounts the same
Python runtime through a duck-typed ASGI binding — `Route`/`WebSocketRoute` instead of
`APIRoute`, `app.state` instead of `dependency_overrides`, lifespan instead of `on_event`
— certified **48/48 Level 3** over HTTP, 49/49 over WS, 52/52 over SSE and 28/28
read-only. *Solid + Vite* (`frontend/solid`) is the third frontend: the framework mode
`solid` rides the shared `bridge-core` generator, and component discovery uses the dev
build's `DEV.hooks.afterCreateOwner` owner tree (Solid has no DOM registry); its browser
certificate is **47/47 Level 3** with a live headless Chrome, including the three
`browserCases`.

**Python package 0.13.0** ships both the Starlette adapter and the shared HTTP binding.
Its handshake now reports the version it actually serves: `__version__` was stuck at
0.2.0 and the payload hardcoded 0.10.0 — the same trap the Node runtime had. The
read-only handshake also stops advertising `sessions.idempotency` when no writing method
is registered (§8.5), a pre-existing inconsistency FastAPI had too.

**Revision v1.14** records the fixture fix from v1.9.0 in the spec changelog (fixtures
v17): `occ-conflict-rejected` sends the adapter's own `${EDIT_CONTENT}`.

263 claims across 15 manifests.

## v1.9.0 — 2026-11-28 (wire 1.6.0, fixtures v17, revision v1.13)

The two frozen sidecars leave the frozen wire. **Java Spring** and **PHP Laravel/Symfony**
now serve wire 1.6.0: the `edits[]` batch (1..16, atomic, reverse-order restore),
`oumv/previewEdit` (§4.4), `oumv/index` (§14.1), `oumv/build` (§14.3), session TTL
negotiation, `oumv/cancel` and `idempotencyKey` replay. Both prove the §8.5 read-only
profile in their own certificates (a `--read-only` run, 26/26). PHP attains **Level 3
41/41** (it answers L4 with an empty trace collection, which is not evidence of traces —
`observe.traces` stays unclaimed); Java attains **Level 2 44/45**, its only failure the
documented L4 gap.

**ASP.NET Core** gains §3 idempotency: `applyEdit`/`previewEdit` replay the first final
result for a repeated key, session-scoped and pruned with the session, advertised as
`sessions.idempotency`.

**Guard order is one order now.** Go, Node, .NET, Java and PHP all run boundary →
existence → syntax pre-flight → `expectedVersion` rules → OCC → policy (§4.3): Go and
Node had the OCC match before the syntax pre-flight in their batch paths, .NET in every
path. Python's `permissions.mutate: false` is method absence (§8.4), never a `-32007`
refusal of a registered writer.

**Fixtures v17** fix `occ-conflict-rejected`: it used a language-specific fragment as
the replacement, so a C#/Java checker answered `-32002` (syntax, guard 3) where the case
expected `-32001` (OCC, guard 5). It now sends the adapter's own `${EDIT_CONTENT}`.

**Revision v1.13** codifies `permissions.query: false` → `-32007` with
`data.reason="query_disabled"` (§14.2) and adds the opt-in `policyCases` family
(`oumv-certify --policy`, `environment.policy: "query_disabled"`).

The catalog stops under-claiming `mutate.multiFile` for React and Vue (both have
certified their batch cases since v1.4.0), and the Java/PHP manifests carry the
capabilities their new certificates prove. 228 claims across 13 manifests.

## v1.8.0 — 2026-11-28 (wire 1.6.0, fixtures v15, revision v1.12)

The browser bridge becomes part of the protocol (§7.4). A server runtime — Next.js is
the first — can now serve what only a page knows: a dev-only, same-origin channel
registers a live tab for a short-lived session token, the tab publishes snapshots and
traces, and `oumv/verify` can dispatch a synthetic DOM event or a registered action
into it. Two optional capabilities describe the surface: `mutate.ephemeralDispatch`
(dispatch writes no files and consumes no OCC token) and `verify.surfaceDiff` (the
interactive-surface diff). Both are advertised only while a bridge is enabled; with no
page attached, a browser-only target answers `-32008`, and `surfaceDiff` is no longer
described as frontend-only.

Fixtures v15 add the gated `browserCases` family (L1 surface listing, a DOM dispatch
with `surfaceDiff`, L4 traces from the page), driven by `${BROWSER_TARGET}` /
`${BROWSER_ACTION}` and run only with `oumv-certify --browser`, which records
`environment.browser`. Both frontend certificates are regenerated on v15: React and
Vue 47/47 at Level 3 in real headless Chrome. The React and Vue bridges are now one
shared core (`bridge-core.ts`) with per-framework collectors; the Vite output is
behaviour-compatible and the Vue L4 payload gained `browserConnected`.

## v1.7.0 — 2026-11-28 (wire 1.6.0, fixtures v14, revision v1.11)

The thirteenth adapter: **Elysia on Bun** (`backend/elysia`). Elysia handlers are Web
`Request`/`Response` functions, so the adapter mounts the runtime through a fetch
binding instead of the Node `IncomingMessage` one; Next.js now shares that binding
module rather than keeping its own copy. The plugin reads the composed app's route
table in `onStart` (Elysia has no `onRoute` hook), writes the discovery descriptor
with the bound port, and dispatches `oumv/verify` through `app.handle`. Read-only
mode registers no mutating method, like the other runtimes (§8.5).

Certified from `tokensafe-backend` at **Level 3** on fixtures v14: `bun-elysia`
51/51 over HTTP (including the three transport-auth cases and the `bun:sqlite`
sandbox that proves rollback + read-only query), SSE 52/52 and WebSocket 49/49.
The manifest declares 19 capabilities; the capability gate now covers **209 claims
across 13 manifests**. The Node adapter package moves to 0.11.0 (its `./elysia`
subpath declares `elysia` as an optional peer, so Node installs are unaffected).

## v1.6.0 — 2026-11-28 (wire 1.6.0, fixtures v14, revision v1.11)

Read-only deployments are a shape of the runtime, not a check inside it. A runtime
whose `capabilities.mutate`/`verify` are off no longer registers those methods, so a
read-only surface cannot be reached at all and answers `-32601` instead of `-32007`
(§3.1 rule 5, new §8.5). The absent set is `oumv/mutate`, `oumv/applyEdit`,
`oumv/previewEdit`, `oumv/verify`, `oumv/build`, `mutation.apply` and
`mutation.simulate`; observe, understand, getSource, index, cancel, query, state,
causality and verification.assert stay. The handshake advertises
`capabilities.readOnly: true`, and clients must treat it as authoritative: doing the
edit through their own tools would restore the write path the deployment removed.
`-32007` narrows to transport auth (§12) and to workspace policy on a registered
method (`permissions.query: false`).

Fixtures v14 make that certifiable: any case may carry `requiresCapability`, so the
mutating and verify cases are dropped from a read-only report without lowering the
level it attains, and six `read-only-*` capability cases assert `-32601` for
applyEdit/previewEdit/verify/build, the `readOnly` flag, and that observe still
works. All three runners (TypeScript, Go, Python) gate ordered cases on the claim.
Additive for wire 1.6.0 adapters: a runtime that does not advertise `readOnly` keeps
answering `-32007`.

## v1.5.7 — 2026-11-28 (wire 1.6.0, fixtures v13, revision v1.10)

Adapter catalog: `TokenSafe.Oumv.AspNetCore` reaches the full wire 1.6.0 surface.
The manifest moves to 0.3.0 and claims `mutate.preview`, `index.symbols`,
`verify.build`, `observeQuery.readOnly` and `sessions.cancel`, each backed by a
capability case in the dotnet certificates (HTTP 50/50, SSE 51/51, WS 48/48).

## v1.5.6 — 2026-11-28 (wire 1.6.0, fixtures v13, revision v1.10)

Pin fix: the React/Vue manifests tracked `tokensafe-ui` 0.1.33, a version that
was never published (the npm package is `packages/tokensafe-ui`, which shipped
the multi-file batch build as 0.1.34). The manifests now name the version that
actually exists; no other change.

## v1.5.5 — 2026-11-28 (wire 1.6.0, fixtures v13, revision v1.10)

Adapter catalog sync after the backend v0.11.0 release; no protocol change.

- **Twelve manifests.** `adapters/next-app-router.json` joins the catalog: the
  Next.js App Router Route Handler is certified Level 3 (46/46, fixtures v13,
  auth refusals included) as a server-profile adapter; the client-component DOM
  bridge is explicitly not claimed.
- **Pins.** Go manifests install `@v0.11.0` (the module tag that carries the DB
  options and the transport authorizer), `tokensafe-backend-node` 0.9.0,
  `tokensafe-ui` 0.1.33 (multi-file batches), `TokenSafe.Oumv.AspNetCore` 0.2.0.
- `compatibility.json` gains the v1.5.5 row.

## v1.5.4 — 2026-11-28 (wire 1.6.0, fixtures v13, revision v1.10)

Transport auth stops being folklore and becomes a certified contract; no wire
changes.

- **Spec revision v1.10-canonical (§2.2/§12).** The refusal every runtime
  already implemented is now normative: a missing, invalid or wrong-scheme
  credential answers **HTTP 401 before dispatch**, a non-loopback bind with no
  token configured answers **HTTP 403**, and both bodies carry the §5.1 registry
  envelope with `-32007` (403 adds `data.reason="token_required_non_loopback"`).
  No method runs for a refused request, so this is not a JSON-RPC method error.
  SSE/WS endpoints served by an authenticated binding must refuse an
  unauthenticated connection too.
- **Fixtures v13 — the `authCases` family.** Three cases send an ordinary
  `oumv/observe`/`oumv/handshake` request with a deliberately defective
  credential (`auth: missing | invalid | wrong-scheme`) and assert the HTTP
  status plus `-32007`. They run only when the certifier passes
  `oumv-certify --auth` (the target was started with auth enabled) and the
  transport can report a status; a stdio binding has no transport auth, so the
  family is absent there and nothing is claimed that was not run. The report's
  `environment.auth: "required"` records the mode.
- **Conformance runner.** Transports may now report a transport status
  (`requestWithStatus`), requests accept per-case controls (`headers`,
  `omitAuth`), and cases may declare `headers` merged into that single request
  after the transport's auth headers.
- **Golden corpus.** `examples/wire/auth/transport-auth.json` freezes the
  refusals captured from the Express adapter: three 401s carrying `-32007` and a
  positive control that the same request with the configured token is dispatched.
- **`compatibility.json`** gains the v1.5.4 row (revision v1.10, fixtures 13).

## v1.5.3 — 2026-11-28 (wire 1.6.0, fixtures v12)

Patch to v1.5.2: the Go manifests pinned `go@v0.9.1`, which is the previous
backend release (the Go module tag that carries the permissions policy and the
fixtures-v12 work is `go/v0.9.2`). Install commands corrected; no other change.

## v1.5.2 — 2026-11-28 (wire 1.6.0, fixtures v12)

Fixtures v12 makes §4.1 result versioning testable and the adapter catalog
truthful; no wire changes.

- **Fixtures v12 — the §4.1 handshake as ordered cases.** `observe` and
  `understand` must carry `workspaceVersion`, a matching `ifVersion` must answer
  the short `{unchanged, workspaceVersion}` envelope, and a stale token must be
  rejected with `-32010` + `data.reason="stale_version"`. They are gated by a new
  case field, `minWireVersion`, so a runtime frozen on wire 1.5.0 skips them
  instead of failing them — the honest alternative to a capability gate for a
  normative-core feature.
- **Conformance runner.** `minWireVersion` gating and a `${WORKSPACE_VERSION}`
  marker captured just in time: earlier cases legitimately mutate the workspace,
  so a token captured up front would already be stale.
- **Adapter manifests.** `dotnet-aspnetcore.json` added (the adapter shipped on
  NuGet without a manifest, so the CI capability gate never saw it); the Go, Node,
  Python, React and Vue manifests now declare the wire 1.6.0 capabilities their
  certifications prove (157 claims across 11 manifests).
- **Java and PHP sidecars are frozen at wire 1.5.0 on purpose** — the handshake
  negotiates `1.5.0` instead of claiming a core they do not implement. Their
  reports stay at 32/33 with the documented L4 gap.
- `-32007` gains the `query_disabled` reason for §14.2 `permissions.query`.
- Spec fixes: §14.2 capability name harmonised to `observeQuery.readOnly`, §10.2
  documents `minWireVersion`, stale fixture pins and adapter counts corrected.

## v1.5.1 — 2026-11-27 (wire 1.6.0, fixtures v11)

Patch follow-up to v1.5.0, no wire changes: the golden wire corpus now covers
all eleven methods from live runtimes (backend from the net/http adapter —
including the honest `-32001`/`-32006` refusals; frontend from the React
controller — including the §14 `-32601` answers for index/query/build),
METHOD_SCHEMAS pins the full surface, `oumv-cancel.json` schema added, the
preview capability case clears `${NEW_FILE}` before running, and §4.1 gains
the §8 result-versioning note (`workspaceVersion`/`ifVersion`, `-32010`).

## v1.5.0 — 2026-11-27 (wire 1.6.0, fixtures v11)

Agent-UX MINOR: the protocol closes the loop an agent actually runs — find what to read,
preview before writing, get the compiler's verdict, interrupt what hangs.

- **`oumv/previewEdit` (§4.4, capability `mutate.preview`).** applyEdit's guard order
  (boundary → existence → syntax → version → OCC → policy) as a dry-run: per-file
  `{wouldApply, currentVersion, newVersion, diff, syntaxCheck}` and `applied: false`.
  Never writes, never consumes the OCC token.
- **Correlation, timeouts, cancellation, idempotency (§3).** `params.requestId` is echoed
  in replies; per-method `timeoutMs` answers `-32008 reason="timeout"` with the partial
  write rolled back; `oumv/cancel` is best-effort (unknown id answers `{cancelled: false}`,
  never an error); `idempotencyKey` on applyEdit/previewEdit replays the FIRST result —
  a retry of a successful create no longer answers `-32001 file_exists`
  (capability `sessions.idempotency`, proven by `apply-edit-idempotency-key-replays`).
- **§14 optional extensions** (the §13 `oumv/graph` pattern: `-32601` when absent,
  capability-gated): `oumv/index` (§14.1, `index.symbols`) — repo-wide symbol search
  ranked exact > prefix > qualified-suffix > substring with reverse-edge counts;
  `oumv/query` (§14.2, `observeQuery.readOnly`) — runtime-enforced read-only SQL
  (SELECT/EXPLAIN only, `-32003 query_forbidden` otherwise, opt-in, policy-disableable);
  `oumv/build` (§14.3, `verify.build`) — run the build/test command and return structured
  `diagnostics` with an honest `skipped` + `skipReason` path.
- **Diagnostics events (§2.6, capability `events.diagnostic`).** The `diagnostic`
  event (SSE) / `notifications/oumv.diagnostic` (WS) carries
  `{severity, source, file?, line?, message, tool?, ts}` for build/test/HMR failures the
  runtime already observes.
- **Error registry.** `schemas/errors.json` is the canonical code set;
  `packages/protocol/src/errors.ts` is generated (`scripts/gen-errors.mjs`, CI-checked);
  spec §5.1 and README tables are rendered 1:1 from it (conformance-checked). Reconciled:
  `-32004` = TARGET_NOT_FOUND, `-32010` is active as `STALE_RESOURCE_VERSION`, rate
  limiting gets its own `-32012 RATE_LIMITED` (was overloading `-32005`).
- **Versioning & security.** §11 adds `compatibility.json` (generated cross-repo matrix)
  and a deprecation-notice field (`data.deprecated`/`data.since`/`data.useInstead`).
  §12 formalizes non-loopback bindings: token REQUIRED, TLS/tunnel, discovery by
  explicit URL, the local registry stays loopback-only.
- **Fixtures v11.** Capability cases for every new surface, gated on the handshake claim
  (a runtime that does not advertise stays absent from the report); the reference runtime
  serves wire 1.6.0 and implements all new methods, including the idempotency map.

## v1.4.0 — 2026-11-27 (wire 1.5.0, fixtures v10)

Additive MINOR: two long-standing gaps in the contract's evidence are closed by the wire
itself, not by an adapter-specific extension.

- **`applyEdit` multi-file batch.** A request may carry `edits: [{path, mode?,
  expectedVersion?, replacement?, hunks?}]` (1..16 items, modes `replace|create|patch`).
  Every item is jail-, version- and syntax-checked before the first byte is written; a
  write failure restores the files already written and answers `-32603` with
  `data.rolledBack` and `data.editIndex`. Item-scoped errors carry `data.editIndex` and
  `data.path`; the result is `{status: "APPLIED", edits: [{path, newVersion, created?,
  hunksApplied?}]}`. Advertised as `capabilities.mutate.multiFile` and proven by
  `apply-edit-batch-applies-all` and `apply-edit-batch-is-atomic` (the second case also
  asserts, through a `followUp`, that the first path does not exist).
- **Session TTL negotiation.** The handshake accepts `sessionTtlSeconds` (1..86400,
  clamped), issues the session with the granted lifetime and echoes it as `ttlSeconds`;
  advertised as `capabilities.sessions.ttlSeconds`. The new `sessionCases` family issues
  a one-second session, waits it out and asserts `-32011` with
  `data.reason="session_expired"` (`expired-session-is-rejected`).
- **Runners.** All three reference runners (`@oumv/conformance`, Go, Python) grew
  `sessionCases`, `cleanup` paths and a `followUp` call for capability cases, plus
  `expectError.data` matching. A case a runtime does not claim stays out of its report.
- **Defect fixed while regenerating the golden examples.** The Go handshake rejected a
  client that asked for the runtime's own version (`minor > 3` while serving 1.4.0); the
  frozen example showed the rejection and nobody noticed. Go now accepts every minor up
  to the one it serves.
- **Certification.** Go (gin/chi/net-http), Node (Express/Fastify) and Python (FastAPI)
  at Level 3, 37/37; Java and PHP sidecars at Level 2, 32/33 (L4 traces, by design);
  React and Vue in a real browser at Level 3, 34/34; SSE/WS transport certificates at
  Level 3, 38/38, including the new batch and expired-session cases.

## v1.3.0 — 2026-11-27 (wire 1.4.0, fixtures v9)

No `protocolVersion` bump: the wire request/response shapes do not change. What changes
is what a transport claim has to prove.

- **Fixtures v8: `pushCases`.** Two cases assert the optional bindings (§2.3/§2.4):
  a successful `applyEdit` is pushed as SSE `event: state` / WS
  `notifications/oumv.state` with the resource path and operation, and reconnecting
  SSE with `Last-Event-ID` replays the missed event. Push cases run only for the
  transport a certificate is produced for.
- **`oumv-certify --sse <events-url>`** certifies the SSE binding (requests stay on
  `--url`); `--ws` now also runs the WS push case. The report records
  `environment.transport`.
- **Reference runtimes emit `state`.** Go, Node and Python publish a mutation on a
  monotonic event log after the bytes are on disk; SSE ids become monotonic integers
  (was: a timestamp in Go/Python, a ring position in Node) and `Last-Event-ID` replays
  both `trace` and `state`. WS notifications are bound to the handshake session and
  the socket close ends it. The Vite plugin's SSE/WS bindings share the same id space.
- **Certificates:** Node Express and Fastify now have `sse`/`ws` transport reports
  (`certification/transports/*.json` in `tokensafe-backend`), each Level 3, 34/34.
  Go and Python behaviour is covered by their native transport tests; their own
  transport certificates follow the same CLI.

## v1.2.1 — 2026-11-27 (adapters and scoped-edit diagnostics)

No `protocolVersion` bump: the wire request/response shapes do not change. The
additions are two adapters, one frontend adapter brought to 1.3.0, and extra fields
inside `error.data` for an error that already existed.

- **Vue 3 + Vite adapter** (`frontend/vue`, `agent-dom`): the `tokensafeUi()` plugin
  now serves `/__oumv/rpc` for a Vue app instead of returning early, with a browser
  bridge that reads the Vue app instance (no instrumentation), a canonical 1.3.0
  controller (`data` envelope, `mode=patch`, `getSource` window/`ifVersion`, sessions,
  guard order, `understand` impact/causality), and a real-browser certificate:
  `agent-dom/certification/vue-vite-browser.json` — Level 3, 33/33, fixtures v7.
  The in-memory `createVueAdapter` answers the same canonical shapes.
- **`backend/java-spring`** (`tokensafe-backend/java`): JDK-only sidecar (single source
  file, no Maven/Gradle/Spring jars) that scans `@RestController` mappings, serves HTTP
  and stdio, applies OCC-checked edits (`replace|create|delete|rename|symbol|patch`)
  and verifies by running a configured compile/test command. Level 2, 32/33 — no live
  app, so L4 traces fail and Level 3 is not claimed.
- **`backend/php-laravel`** (`tokensafe-backend/php`): dependency-free PHP sidecar for
  Laravel `Route::` declarations and Symfony `#[Route]` attributes, with
  `token_get_all()` handler ranges, `php -l` pre-flight and the same OCC/guard set.
  Level 2, 32/33 for the same reason.
- **`-32011 target_not_unique` is now actionable** (`error.data`, additive): the error
  carries `occurrences: [{line, text}]` and `suggestedHunks` (ready-to-use scoped hunks)
  beside `count`/`lines`. Clients can retry with one parameter instead of re-reading the
  file. Verified in Go, the Vue controller, the Node/Python runners' fixtures and the
  TokenSafe `apply_edits` tool, which also auto-scopes a repeated target to the window
  the session last read when exactly one occurrence is inside it — never when two are.

## v1.2.0 — 2026-11-27 (wire 1.3.0, fixtures v7)

Minor, additive release: every v1.1 adapter stays valid for the capabilities it
declares, and an adapter without the new mode answers `-32006` rather than falling
back to `replace`.

- **`applyEdit mode=patch`** (§4.3): `hunks: [{target, replacement, startLine?, endLine?,
  replaceAll?}]`, applied in order to the evolving text under OCC. `target` is a literal
  snippet; it must occur exactly once unless scoped by lines or `replaceAll`. Zero matches
  is `-32009 target_not_found`, several are `-32011 target_not_unique` with `count` and
  `lines`, the first failing hunk aborts with **no bytes written**, and the result carries
  `hunksApplied`. This is the mode that stops re-emitting a file to change one line: the
  measured 3-arm matrix showed the whole-resource mutation unit costing 2.3× the output
  tokens of a hunk-based editor.
- **`getSource` windows and dedup** (§4.3): `startLine`/`endLine` return a 1-based
  inclusive window (end clamped to EOF) while `version` stays the sha256 of the whole file,
  so OCC never depends on the window; `ifVersion` answers `{unchanged: true}` with no
  `source` when the file still matches, instead of resending bytes the agent already has.
  An unknown `symbol` is `-32009`, never the whole file under a symbol label.
- **Runtimes aligned with §4/§5** (behaviour fixes, no shape change): Python `observe`
  L0/L1/L4 data now match the spec; Python stops emitting the deprecated `version` and the
  non-spec `mode` in `applyEdit`, and reports `-32602` for a missing `target`; Go returns
  `-32009` for an unknown `symbol` and `-32008` for verify without a runtime; `handshake`
  validates `protocolVersion` in all three runtimes; an unknown `understand` query is
  `-32006` everywhere (an unresolvable target stays an empty `observed:false` result, §5.2);
  unknown `observe` levels are `-32006` everywhere.
- **Fixtures v7**: patch (applied, not-found, not-unique), getSource window and `ifVersion`,
  unknown symbol, delete/rename validation, unknown mode, observe unknown level, verify
  missing target and unavailable sandbox, handshake version rejection. All reports re-run;
  `fixtureVersion` is **7** and `protocolVersion` **1.3.0** in every schema and runtime.

## v1.1.0 — 2026-11-26 (wire 1.2.0, fixtures v6)

Minor, additive release: every v1.0 adapter stays valid for the capabilities it declares.

- **`applyEdit` modes `symbol`, `delete`, `rename`** (§4.3): `symbol` replaces one function,
  method or class without re-emitting the file (OCC + syntax pre-flight on the result);
  `delete`/`rename` are jail-checked and OCC-guarded, `renameTo` names the destination, and
  the result carries `deleted`/`newPath`; `replacement` is forbidden for both.
- **`verify.steps`** (§4.4): ordered requests against **one application instance**, one
  `steps[]` entry each — the duplicate-idempotency repro single-request verify could not
  express. A runtime that cannot share state answers `-32006 reason=multi_step_unsupported`.
- **Observe pagination** (§4.1): `limit`/`cursor` for L1/L4, `hasMore`/`nextCursor` when a
  page is truncated; an absent limit still returns the whole collection.
- **§12 security & rate-limit policy** (auth headers, fail-closed production, jail incl.
  `renameTo`, 429/`Retry-After`) and the informative **§13 cross-stack graph**
  (`oumv/graph`, optional, no certification claim in v1.1).
- **Fixtures v6 (25 cases)**: multi-step verify, symbol edit, delete, rename, L1 pagination;
  new declarative assertion `expectValues` (JSON-path equality). All reports re-run at
  **Level 3, 25/25**: go-gin/go-chi/go-stdhttp/python-fastapi/node-express/node-fastify,
  React in headless Chrome, and Node/Python over stdio (offline React 21/25 Level 1, the
  four browser-only cases named).
- Implemented in Go, Python, Node and the React controller; `protocolVersion` is **1.2.0**.

## v1.0.1 — 2026-11-26 (reference tooling patch)

No wire changes: `protocolVersion` stays **1.1.0** and the v1.0.0 fixtures/reports stay
valid. This release ships the adapter-level fixes found by the first measured agent matrix.

- **Go adapter: `observe L3` accepts endpoint targets** per the §4 grammar (`"METHOD /path"`,
  `"/path"`). Adapters that hold the handler function register its reflection-derived
  `file:line` (`RegisterRouteSource`), and the runtime returns the innermost enclosing
  function with the sha256 OCC version. One call now replaces search + read for a route.
- **React controller: symbol slices for class methods** (`toggleTask` and
  `Store.toggleTask`), so `getSource` no longer falls back to the whole file; the
  deprecated §4.6 `payload` alias is no longer emitted by `observe` (it duplicated `data`
  and doubled L1). `create` mode and the OCC guards are unchanged.
- **Measured agent matrix** published by the product repositories (Go and React/Vite,
  3 tasks × 3 runs × 2 arms, real oracle, provider `usage`); this repo only links to the
  reports in [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md).

- **`applyEdit` gains `mode: "create"`** (§4.3): new files are written through the
  protocol instead of shell redirects, with the guard order jail → version-forbidden →
  syntax → must-not-exist, `created: true` in the result, and `delete`/`rename` reserved
  behind `-32006`. Implemented in Go, Python, Node and the React controller.
- **Fixtures v5 (20 cases)** add `create-new-file` and `create-existing-file-rejected`;
  all six backend adapters and the React adapter re-certified (20/20; React Level 3 in a
  browser, Level 1 offline with the three browser-only failures named).
- `tokenEstimate` semantics defined (payload tokens under the adapter's tokenizer, omit
  rather than guess); `rolledBack`/`rollbackStatus` documented as normally omitted until
  a runtime implements rollback.

- **Node/Express/Fastify adapter** (`tokensafe-backend/node`, `tokensafe-backend-node`):
  one framework-neutral runtime (sessions, OCC guards in normative order, Babel syntax
  guard, route introspection, trace ring, loopback verify, discovery registry) with
  Express and Fastify bindings over HTTP (batch included), SSE and WebSocket.
  Certified **Level 3, 20/20** (fixtures v5) in `tokensafe-backend/certification/node-express.json`
  and `node-fastify.json`; `adapters/*.json` and the capability gate cover both.

- **Golden wire examples.** `examples/wire/{backend,frontend}/<method>.json` capture
  real request/response pairs from the net/http adapter (`TestWireExamples`) and the
  React controller (`capture-wire-examples.mjs`). The conformance suite validates
  every captured params object against `$defs/Request` and every result against
  `$defs/Response`, so the examples cannot drift from the schemas.
- **Capability negotiation (§3.1).** Go, Python and React narrow the advertised
  observe `levels`/`formats` to the client's `requestedCapabilities`; an empty
  intersection is reported as `[]` instead of being widened back.
- **Canonical result types.** `@oumv/schema` (zod) now mirrors §4: observe is
  `{level, format, data}`, getSource is `path`-keyed, applyEdit returns
  `status/path/newVersion`, verify requires timings/scope. The legacy in-process
  `runConformanceSuite` was removed — the fixture runner is the single definition
  of conformance.
- **React adapter conformance.** Profile metadata moved inside `data` (the envelope is
  `{level, format, data}` only — the deprecated `payload` alias is never emitted), L1
  exposes spec `elements`, L2/L3 `data` is canonical, `getSource` no longer emits the
  `filePath` alias. Two committed reports now exist: `react-vite.json` (offline,
  Level 1 — `verify` answers `-32008` without a tab) and
  `react-vite-browser.json` (**Level 3, 20/20** in headless Chrome via
  `certify-react-browser.mjs` over the committed `certification/app`). The same
  Level 3 result is asserted in `react-conformance.test.ts` with a stubbed bridge.

## v1.0.0 — 2026-11-26 (protocol freeze)

OUMV leaves design-document status: the spec is an implementable contract, every
claim is backed by a fixture run, and certification is reproducible.

### Specification

- **§2 transports.** Normative bindings: HTTP POST with batch arrays (200 for RPC
  errors, 401/403/405/413 for transport failures, `maxBodyBytes`), SSE
  (`GET /__oumv/events`, `trace`/`state`/`heartbeat`, `Last-Event-ID` replay), WebSocket
  (JSON-RPC frames on `/__oumv/rpc`, `notifications/oumv.trace`), stdio NDJSON.
- **§3 sessions.** Handshake issues `sessionId` + `ttlSeconds`; unknown/expired ids
  are `-32011` with `data.reason="session_expired"`; `oumv/disconnect`; concurrent
  sessions per workspace.
- **§4 payloads.** Per-level, per-profile response shapes, the guard order
  `-32003 → -32009 → -32002 → -32011 → -32001 → -32007`, deprecated aliases, and the
  target grammar `"METHOD /path" | "path#symbol" | "component:<id>"`.
- **§9.2 discovery.** The per-workspace file is a registry keyed by profile
  (`frontend`/`backend`) with read-modify-write + atomic rename; the URL,
  `sessionToken` and mounted `transports` live per entry.
- **§10 certification.** Levels are cumulative, a skipped case is not a pass, and a
  level claim requires a report conforming to `schemas/conformance-report.json`.
- **§11 versioning.** One-minor deprecation window for renamed fields; removals
  require a major bump.

### Schemas

- JSON Schema 2020-12 with `$defs` + `anyOf` roots, `additionalProperties: false`,
  per-level `data` unions, sha256 patterns on OCC tokens; new `resources`,
  `descriptor` (registry), `fixtures` and `conformance-report` schemas. Every schema
  is compiled and exercised with positive and negative examples in CI.

### Fixtures (v4) and runners

- 18 language-neutral cases covering handshake/sessions, observe L0–L4 (+ `format`),
  impact, causality, getSource, OCC conflicts, missing `expectedVersion`, syntax
  guard, path traversal, missing resource, real `newVersion`, and solve-based verify.
- Three independent runners consume the same file: Go (`pkg/conformance`), Python
  (`tokensafe_python.conformance`), and TypeScript (`@oumv/conformance`).

### Tooling

- `oumv-certify` (HTTP, WebSocket, stdio): derives the OCC version via
  `oumv/getSource` instead of guessing it, writes the certification report, exits
  non-zero below `--min-level`. It and `oumv-lint-adapter` ship as bins of
  `tokensafe-oumv@1.0.0` (`npx -p tokensafe-oumv oumv-certify …`).
- `oumv-lint-adapter`: validates adapter manifests against `schemas/adapter.json`.
- `adapters/*.json` for gin, chi, net/http, FastAPI and React/Vite, with a CI gate
  that fails any capability claiming a level above its fixture case.

### Reference implementations

- Go: sessions, descriptor registry, SSE/WS handlers, batch, `AutoMount` for
  gin/chi/net/http; capabilities restricted to what is implemented (no YAML, type
  graph, type guard, DB sandbox or payload diff claims).
- Python: sessions, descriptor registry, SSE/WS, honest capabilities, canonical
  verify envelope.
- React/Vite: batch, SSE, WS, per-call trace ring, `type: "frontend"` descriptor
  entry, headless stdio adapter for certification.

### Certification status

| Adapter | Level | Report |
| :--- | :--- | :--- |
| go-gin, go-chi, go-stdhttp, python-fastapi | 3 (18/18) | `tokensafe-backend/certification/*.json` |
| frontend/react | 1 (15/18 offline) | `agent-dom/certification/react-vite.json` |

The React adapter's L2/L3 cases require a live browser tab (`oumv/verify` answers
`-32008` without one, and L4 has no traces); the report records both failures.

### Compatibility

- Wire `protocolVersion` stays **1.1.0**; no field was removed from a previously
  implemented adapter.
- Fixture version is part of every report (`fixtureVersion: 4`), so a level always
  maps to a concrete suite.

### Known limits

- Frontend certification levels 2–3 need a browser-driving harness (Playwright) that
  is not part of this release.
- Node/Express, Django/Flask, Next and Angular adapters are post-1.0 work.
