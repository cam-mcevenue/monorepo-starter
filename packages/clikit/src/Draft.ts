/**
 * The Draft: the changes a command has made to files but not yet written.
 *
 * A command reads, writes, copies and removes through it. Reads see the run's
 * earlier changes, falling through to the files as they are otherwise; the
 * changes themselves are held until `commit`, which applies them in order and
 * then runs the after-commit actions, or under a dry run applies nothing and
 * reports what it would have done. Either way it returns the same Result,
 * `Committed`, which `DraftOutput` prints.
 *
 * This module is the contract. `HeldChanges` builds a Draft from how a layer
 * reads and changes its files, and `DraftTesting` has the in-memory layer for
 * tests; CliKit
 * does no I/O of its own, and a CLI provides a layer that works on the disk
 * (ADR-0006). The service has no default, so a program that requires it
 * without providing a layer doesn't compile.
 *
 * @since 1.0.0
 */
import { type Cause, Context, type Effect, type PlatformError, Schema } from "effect";
import * as Change from "./Change.ts";
import type { DryRun } from "./DryRun.ts";

/**
 * What committing a Draft did, or under a dry run what it would have done:
 * one shape for both, so a program reading `--json` parses one.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Committed = Schema.Struct({
  /** Whether this was a dry run, which wrote nothing and ran nothing. */
  dryRun: Schema.Boolean,
  /** The changes, in the order they apply. */
  changes: Schema.Array(Change.Change),
  /** The after-commit actions that ran, or under a dry run would run, in order. */
  runs: Schema.Array(Schema.String),
  /** The after-commit actions left for the user to run, in order. */
  userRuns: Schema.Array(Schema.String),
});
/**
 * What committing a Draft did, or under a dry run what it would have done.
 *
 * @category models
 * @since 1.0.0
 */
export interface Committed extends Schema.Schema.Type<typeof Committed> {}

/**
 * What a Draft offers a command. Every path is absolute. A change reads the
 * files to decide what it holds, so it fails as a read does.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** A file's text as this run has left it. */
  readonly readFileString: (path: string) => Effect.Effect<string, PlatformError.PlatformError>;
  /** Whether a file or directory is there, as this run has left it. */
  readonly exists: (path: string) => Effect.Effect<boolean, PlatformError.PlatformError>;
  /** The names in a directory as this run has left it, sorted. */
  readonly readDirectory: (
    path: string,
  ) => Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError>;
  /**
   * Holds a write of `contents` to `path`, unless the file already holds them.
   * A second write to a file nothing has touched since replaces the first.
   */
  readonly writeFileString: (
    path: string,
    contents: string,
  ) => Effect.Effect<void, PlatformError.PlatformError>;
  /**
   * Holds a copy of a file or directory, which must be there. Copied onto a
   * directory, it merges into it, its files replacing those of the same name.
   */
  readonly copy: (from: string, to: string) => Effect.Effect<void, PlatformError.PlatformError>;
  /** Holds the removal of a file or directory, if it is there. */
  readonly remove: (path: string) => Effect.Effect<void, PlatformError.PlatformError>;
  /**
   * Queues an after-commit action: `commit` runs it once the changes are
   * applied, after those queued before it, and a dry run lists it by `label`.
   * Its requirements are taken from where it is queued. With `leaveToUser`,
   * such as for an install `--no-install` turned off, it doesn't run: the
   * Result names it, and `DraftOutput.advice` tells the user to run it.
   */
  readonly afterCommitAction: <E extends Cause.YieldableError, R>(
    label: string,
    action: Effect.Effect<void, E, R>,
    options?: {
      /** Leave the action for the user to run, and don't run it. */
      readonly leaveToUser?: boolean;
    },
  ) => Effect.Effect<void, never, R>;
  /**
   * Applies the held changes in order, then runs the after-commit actions in
   * order. Under a dry run, applies and runs nothing. Either way it reports
   * them and empties the Draft. A command that needs no action when nothing
   * changed queues none. When a change fails, the directories this commit
   * copied that weren't there before are removed.
   */
  readonly commit: Effect.Effect<
    Committed,
    PlatformError.PlatformError | Cause.YieldableError,
    DryRun
  >;
}

/**
 * The run's Draft.
 *
 * **Example** (Writing a file a command read)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as Draft from "@camocado/clikit/Draft"
 *
 * const bump = Effect.gen(function* () {
 *   const draft = yield* Draft.Draft
 *   const version = yield* draft.readFileString("/repo/VERSION")
 *   yield* draft.writeFileString("/repo/VERSION", `${Number(version) + 1}`)
 *   return yield* draft.commit
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Draft extends Context.Service<Draft, Service>()("@camocado/clikit/Draft") {}
