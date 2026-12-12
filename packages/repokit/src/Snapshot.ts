/**
 * A template as `pkg add` copies it, and the Repo as the planners read it before
 * `Members`.
 *
 * Paths are absolute, under the root's real path.
 *
 * @since 1.0.0
 */
import type * as Members from "./Members.ts";

/**
 * The Repo as the planners read it.
 *
 * **Details**
 *
 * Nothing reads it any more: the planners read `Members`, through the Draft.
 * It goes with the rest of the old planning code (#94).
 *
 * @category models
 * @since 1.0.0
 */
export interface Snapshot {
  /** Absolute, with symlinks resolved, as pnpm reports member paths. */
  readonly root: string;
  /** Every package pnpm lists, the root included. */
  readonly members: ReadonlyArray<Members.Member>;
  /** The files every public package's own are merged with. */
  readonly fragments: Members.Fragments;
}

/**
 * A template as `pkg add` copies it.
 *
 * @category models
 * @since 1.0.0
 */
export interface Template {
  /** The template's directory name, as `--template` takes it. */
  readonly name: string;
  /** Absolute: templates ship inside the CLI, wherever it runs from. */
  readonly dir: string;
  /** Each `.ts` and `.json` file's text, keyed by its path inside the template. */
  readonly files: ReadonlyMap<string, string>;
  /** Directories inside the template that the copy must not keep. */
  readonly pruned: ReadonlyArray<string>;
}

/**
 * The source files a Repo-wide rename reads, keyed by absolute path.
 *
 * @category models
 * @since 1.0.0
 */
export type Sources = ReadonlyMap<string, string>;
