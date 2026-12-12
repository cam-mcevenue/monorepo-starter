/**
 * The Repo's members as this run has left them: what the planners read.
 *
 * pnpm lists the members once. From then on the list is pnpm's, plus the
 * packages a planner created and less those whose manifest the Draft removed,
 * and every file is read through the Draft, so each step of a command sees
 * what the steps before it changed.
 *
 * Paths are absolute, under the root's real path.
 *
 * @since 1.0.0
 */
import { Context, Effect, Layer, Path, Ref } from "effect";
import type * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
import * as Manifest from "./Manifest.ts";
import type * as RepoError from "./RepoError.ts";
import { BUILD_CONFIG } from "./internal/build-config.ts";
import { fileSystemFailed } from "./internal/file-system.ts";

/**
 * One package in the pnpm workspace: the root, a template or a package.
 *
 * @category models
 * @since 1.0.0
 */
export interface Member {
  /** Absolute; the Repo's `root` for the root itself. */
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
 * The files every public package's own are merged with.
 *
 * @category models
 * @since 1.0.0
 */
export interface Fragments {
  /** Raw text of `fragments/tsconfig.build.json`. */
  readonly buildConfig: string;
  /** Parsed `fragments/package.public.json`. */
  readonly manifest: Manifest.JsonObject;
}

/**
 * Failures reading the Repo.
 *
 * @category errors
 * @since 1.0.0
 */
export type LoadError =
  | RepoError.FileSystemFailed
  | RepoError.InvalidManifest
  | CliKitError.ProcessFailed
  | RepoError.UnexpectedOutput;

/**
 * The shape of the `Members` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Absolute path of the repo root, with symlinks resolved, as pnpm reports member paths. */
  readonly root: string;
  /** The files every public package's own are merged with. */
  readonly fragments: Fragments;
  /** Every member as this run has left it, the root included, read through the Draft. */
  readonly all: Effect.Effect<ReadonlyArray<Member>, LoadError, Draft.Draft>;
  /**
   * Every source file a Repo-wide rename may touch, absolute, as this run has
   * left them: those on the disk and in the packages it created, less those it removed.
   */
  readonly sources: Effect.Effect<ReadonlyArray<string>, RepoError.FileSystemFailed, Draft.Draft>;
  /** Counts the package a planner is creating as a member from here on. */
  readonly add: (created: Created) => Effect.Effect<void>;
}

/**
 * A package a planner is creating.
 *
 * @category models
 * @since 1.0.0
 */
export interface Created {
  /** Its directory, absolute. */
  readonly dir: string;
  /** Its source files, absolute. */
  readonly sources: ReadonlyArray<string>;
}

/**
 * What `Members` is built over: the Repo as it is on the disk.
 *
 * @category models
 * @since 1.0.0
 */
export interface Options {
  /** Absolute, with symlinks resolved. */
  readonly root: string;
  /** Where the templates are: a member in it is a template. Absolute, with symlinks resolved. */
  readonly templatesDir: string;
  /** The files every public package's own are merged with. */
  readonly fragments: Fragments;
  /** The directory of every member, as pnpm lists them. */
  readonly listed: Effect.Effect<ReadonlyArray<string>, LoadError>;
  /** Every source file on the disk a Repo-wide rename may touch, absolute. */
  readonly sources: Effect.Effect<ReadonlyArray<string>, RepoError.FileSystemFailed>;
}

/**
 * The Repo's members as this run has left them.
 *
 * **Example** (The names of every package)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as Members from "@camocado/repokit/Members"
 *
 * const names = Effect.gen(function* () {
 *   const members = yield* Members.Members
 *   return (yield* members.all).map((member) => member.manifest.name)
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Members extends Context.Service<Members, Service>()("@camocado/repokit/Members") {}

/**
 * Builds `Members` over the directories pnpm lists.
 *
 * **Details**
 *
 * `listed` runs at most once, the first time the members are read, so a
 * command that never reads them never runs pnpm.
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = Effect.fnUntraced(function* (options: Options) {
  const { root, templatesDir, fragments } = options;
  const path = yield* Path.Path;
  const listed = yield* Effect.cached(options.listed);
  const created = yield* Ref.make<ReadonlyArray<Created>>([]);

  const kindOf = (dir: string): Member["kind"] =>
    dir === root
      ? "root"
      : path.relative(templatesDir, dir).startsWith("..")
        ? "package"
        : "template";

  const all = Effect.gen(function* () {
    const draft = yield* Draft.Draft;
    const readIfExists = Effect.fnUntraced(function* (file: string) {
      return (yield* draft.exists(file).pipe(fileSystemFailed("stat", file)))
        ? yield* draft.readFileString(file).pipe(fileSystemFailed("read", file))
        : undefined;
    });
    const members: Array<Member> = [];
    const createdDirs = (yield* Ref.get(created)).map(({ dir }) => dir);
    for (const dir of new Set([...(yield* listed), ...createdDirs])) {
      const file = path.join(dir, "package.json");
      const text = yield* readIfExists(file);
      if (text !== undefined) {
        members.push({
          dir,
          kind: kindOf(dir),
          ...(yield* Manifest.decodeText(text, file)),
          buildConfig: yield* readIfExists(path.join(dir, BUILD_CONFIG)),
        });
      }
    }
    return members;
  }).pipe(Effect.withSpan("Members.all"));

  const sources = Effect.gen(function* () {
    const draft = yield* Draft.Draft;
    const inCreated = (yield* Ref.get(created)).flatMap((one) => one.sources);
    return yield* Effect.filter(new Set([...(yield* options.sources), ...inCreated]), (file) =>
      draft.exists(file).pipe(fileSystemFailed("stat", file)),
    );
  }).pipe(Effect.withSpan("Members.sources"));

  return Members.of({
    root,
    fragments,
    all,
    sources,
    add: (one) => Ref.update(created, (all) => [...all, one]),
  });
});

/**
 * `Members` over the Repo as it is on the disk.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (options: Options) => Layer.effect(Members, make(options));
