/**
 * The Repo as the planners read it: every member's manifest and build config,
 * the fragments, the templates, and the names and rules that say where packages
 * live.
 *
 * Paths are absolute, under the root's real path.
 *
 * @since 1.0.0
 */
import type * as Manifest from "./Manifest.ts";

/**
 * One package in the pnpm workspace: the root, a template or a package.
 *
 * @category models
 * @since 1.0.0
 */
export interface Member {
  /** Absolute; the snapshot's `root` for the repo root. */
  readonly dir: string;
  /** Whether it is the repo root, a template `pkg add` copies, or a package. */
  readonly kind: "root" | "template" | "package";
  /** The manifest's exact contents. */
  readonly json: Manifest.JsonObject;
  /** The fields of `json` the CLI reads. */
  readonly manifest: Manifest.Manifest;
  /** Raw `tsconfig.build.json` text, when the file exists. */
  readonly buildConfig: string | undefined;
}

/**
 * The Repo as the planners read it.
 *
 * **Details**
 *
 * `Repo` reads it, and the planners in `Plan` take it as input, so they never
 * touch the filesystem.
 *
 * @category models
 * @since 1.0.0
 */
export interface Snapshot {
  /** Absolute, with symlinks resolved, as pnpm reports member paths. */
  readonly root: string;
  /** Every package pnpm lists, the root included. */
  readonly members: ReadonlyArray<Member>;
  /** The files every public package's own are merged with. */
  readonly fragments: {
    /** Raw text of `fragments/tsconfig.build.json`. */
    readonly buildConfig: string;
    /** Parsed `fragments/package.public.json`. */
    readonly manifest: Manifest.JsonObject;
  };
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
