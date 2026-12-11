---
name: typescript-effect
description: Opinionated guide for building production TypeScript applications with Effect v4.
user-invocable: false
license: MIT
compatibility: Requires Effect v4. Examples are reviewed against the version documented in this repository.
disable-model-invocation: true
---

# Effect

Write against the Effect v4 version installed in this workspace, using the production defaults in this skill. Established project conventions still take precedence unless the task is explicitly changing them.

## Source Rule

The installed `effect` package is the source of truth when:

- What you remember disagrees with this skill (notify the operator)
- This skill disagrees with the installed package (notify the operator)
- The topic is not covered by this skill

Read it from the package or app you are working in, at `<app|package>/node_modules/effect`. The `effect`
catalog in `pnpm-workspace.yaml` pins one version for the whole workspace, and the `@effect/*`
packages share that version. Inside the package:

- `AGENTS.md`: upstream's guidance for writing Effect code
- `ai-docs/src/`: worked examples grouped by area (streams, schedules, testing, HTTP, SQL, CLI, AI)
- `src/`: the module source, to confirm a signature or import path before you use it

Check these before guessing:

- the nearest `AGENTS.md` and any project-local Effect practices doc
- the installed `effect` package, as above

## Branch Chooser

Read only the branch references that match the task.

- Data models, schemas, brands, variants, optional keys, or decoders: read `references/SCHEMA.md`.
- Services, module surfaces, layers, runtime wiring, errors, `Effect.fn`, or test services: read `references/SERVICES_LAYERS.md`.
- Runtime config, env variables, `ConfigProvider`, or `layerConfig`: read `references/CONFIG.md`.
- Retry, repeat, polling, backoff, jitter, rate-limit-aware policies, or pass loops: read `references/SCHEDULING.md`.
- Memoization, per-key TTL caches, deduplicating concurrent lookups, or request batching: read `references/CACHING.md`.
- Streams, event sources, async iterables, queues/pubsubs, pagination, backpressure, or stream consumers: read `references/STREAMS.md`.
- Outgoing HTTP calls, Effect HttpClient, status handling, or HTTP rate limiting: read `references/HTTP_CLIENTS.md`.
- Effect tests, time, sleeps, concurrency synchronization, or fakes: read `references/TESTING.md`.
- Building or reviewing a CLI, its commands, flags, `--help`, errors, exit codes, or output (text or `--json`): read `references/CLI.md`.
- Effect lint rules, language-service plugin options, unstable-API allowlists, or a rule that won't fire: read `references/DIAGNOSTICS.md`.

If a task spans several branches, read all matching files before editing.

## Overriding typescript

This skill is read after [[typescript]], and its rules still hold in Effect code except where this section replaces them:

- **Branded types**: a constrained branded schema (`references/SCHEMA.md`), not a hand-written `__brand` intersection.
- **Discriminated unions**: `Data.TaggedEnum` for internal state and `Schema.TaggedUnion` for a union that crosses a system boundary, discriminated by `_tag` rather than `kind`.
- **Type guards and exhaustiveness**: the schema's guard (`Schema.is`, a tagged union's `.guards`) and exhaustive `$match` / `.match`, not a hand-written `isX` or `never` arm.
- **Schema-derived types**: `Schema.Schema.Type<typeof X>` behind a same-name `interface`.
- **Decoding**: `Schema.decodeUnknownEffect(...)`, so a failed decode stays in the error channel.
- **Pure business logic** (from [[principle-boundary-discipline]]): business logic is Effect code in services, with its dependencies in the requirements channel. It stays pure because an effect is a description, not because it avoids Effect. Typed errors flow through the program and map to transport responses only at the edge (see Boundary Rules). The principle's two tests still apply: is this data crossing a boundary right now, and can this logic be a service the thin handler calls?

## Core Defaults

- Compose workflows with `Effect.gen(function* () { ... })`.
- Define public service methods and non-trivial internal service methods with `Effect.fn("Domain.operation")`.
- Use `Effect.fnUntraced` only for internal helpers where stack-frame/span metadata is intentionally unnecessary.
- Prefer `Context.Service` for application services when the codebase has not standardized on another current service-tag style.
- Name the tag class after its module and its shape `Service`, as Effect's own packages do: `class UserRepo extends Context.Service<UserRepo, Service>()(...)`, imported as `import * as UserRepo`.
- When a module of yours exports a name an Effect import also has, such as an `Ask.Prompt` beside Effect's `Prompt`, import Effect's under an `Effect` prefix (`import { Prompt as EffectPrompt } from "effect/cli"`), so a reader sees which is Effect's primitive. Never another alias, such as `CliPrompt`.
- Build real service implementations as a `make` effect returning `UserRepo.of({ ... })`, provided by `Layer.effect(UserRepo, make)`.
- Model records with `Schema.Struct(...)` plus a same-name `interface`.
- Model typed Effect errors with `Schema.TaggedError`.
- Read runtime config through `Config`, not direct `process.env` access in application logic.
- Use `Schedule` for retry, repeat, polling, pacing, and backoff policies.
- Use `Stream` for effectful sources that emit many values over time and need pull, backpressure, interruption, or transformation.
- Prefer Effect HTTP client modules for outgoing HTTP in Effect applications when their typed errors, layers, and client transforms are useful.
- Prefer Effect-aware tests, explicit layers, and deterministic synchronization over sleeps.
- Decode unknown wire input with `Schema.decodeUnknownEffect(...)`; use `schema.makeEffect(...)` for typed constructor input with validation. Reserve throwing `schema.make(...)` for trusted construction, and never use casts to skip validation.

## Quick Selection Guide

- Ordinary object record: `Schema.Struct(...)` plus same-name `interface`.
- Scalar ID/value object: constrained branded schema.
- Internal workflow decision or state: `Data.TaggedEnum<...>` plus `Data.taggedEnum<...>()` constructors and exhaustive `$match`.
- Reusable boundary-crossing tagged variant: `Schema.TaggedStruct(...)` plus same-name `interface`.
- Boundary-crossing tagged union: `Schema.TaggedUnion(...)` with `.cases`, `.guards`, and `.match`.
- External/custom discriminator such as `type`: `Schema.Struct({ type: Schema.tag("variant"), ... })` plus `Schema.toTaggedUnion("type")` when union helpers are needed.
- Expected typed failure: `Schema.TaggedError`.
- Unknown boundary payload: `Schema.decodeUnknownEffect(...)`.
- Service boundary: `interface Service` plus `class UserRepo extends Context.Service<UserRepo, Service>()(...)` plus `make` returning `UserRepo.of(...)` plus `Layer.effect(UserRepo, make)`.
- Public or non-trivial internal service method: `Effect.fn("Domain.operation")`.
- Runtime configuration: `Config` recipes read in layers; override with `ConfigProvider` in tests.
- Event source: `Stream` consumed with `Stream.runForEach(...)` and forked with `Effect.forkScoped` in the owning layer.
- Queue-backed event source: `Queue` for the producer boundary, `Stream.fromQueue(...)` for consumers.
- Broadcast event source: `PubSub` / `Stream.fromPubSub(...)` or `SubscriptionRef` for latest-value state.
- Polling worker: `runPass().pipe(Effect.repeat(Schedule.spaced(...)))`, with typed pass failures handled before repeat.
- Retry transient operation: `Effect.retry(...)` / `Effect.retryOrElse(...)` with a bounded `Schedule`.
- Keyed lookup cache with TTL and concurrent-lookup dedupe: prefer `Cache.make(...)` / exit-aware `Cache.makeWith(...)` when their lifecycle and eviction model fit.
- Memoize a single effect result: `Effect.cached(...)` / `Effect.cachedWithTTL(...)`.
- Batch N keys into one backend call (only when a real batch endpoint exists): `Effect.request(...)` + `RequestResolver`.
- HTTP request in an Effect application: prefer Effect `HttpClient` plus request/response schema decoding.
- HTTP transient retry: `HttpClient.retryTransient(...)`.
- Time-sensitive test: `TestClock`, not real sleeping.
- Concurrent/background test synchronization: `Deferred`, `Queue`, `Latch`, `Ref`, or explicit test hooks.

## Boundary Rules

- Keep HTTP handlers thin: decode input, read context, call services, map typed errors to transport responses.
- Keep business rules in services or domain functions, not transport handlers.
- Wrap HTTP clients, SDKs, CLIs, and external integrations in named effects at adapter boundaries.
- Decode persisted rows with Schema or SQL-specific helpers when values are not trivially trusted.
- Keep provider/network calls outside authoritative database transactions.
- Catch or retry only when the current boundary has a truthful response.
- Retry only when the operation has proven idempotency.
- Let exhausted failures remain visible unless the boundary has a real fallback.

## Do Nots

- Do not use `as any`, non-null assertions, or unchecked casts to silence Effect typing problems.
- Do not introduce `Schema.Class` or `Schema.TaggedClass` as default app data-modeling patterns.
- Do not hand-roll `_tag` error classes when `Schema.TaggedError` fits.
- Do not use cause-level recovery when typed-error recovery is enough.
- Do not use `Layer.mergeAll(...)` or `provideMerge(...)` as blind make-it-compile tools.
- Do not hide required application authority, credentials, persistence, transports, or external services behind `Context.Reference` defaults.
- Do not add arbitrary `Effect.sleep(...)` to tests when a deterministic synchronization primitive is available.
- Do not hand-roll Map/TTL/prune caches or in-flight dedupe when `effect/Cache` fits.
