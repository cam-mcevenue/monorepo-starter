import { Effect, Path } from "effect";
import type * as Manifest from "./Manifest.ts";
import * as Settings from "./Settings.ts";

/**
 * The repo as the planners read it: every member's manifest and build
 * config, the fragments, the templates, and the names and rules that say
 * where packages live. Paths are absolute, under the root's real path.
 */

export interface Member {
  /** Absolute; the snapshot's `root` for the repo root. */
  readonly dir: string;
  readonly kind: "root" | "template" | "package";
  /** The manifest's exact contents. */
  readonly json: Manifest.JsonObject;
  /** The fields of `json` the CLI reads. */
  readonly manifest: Manifest.Manifest;
  /** Raw `tsconfig.build.json` text, when the file exists. */
  readonly buildConfig: string | undefined;
}

export interface Snapshot {
  /** Absolute, with symlinks resolved, as pnpm reports member paths. */
  readonly root: string;
  readonly members: ReadonlyArray<Member>;
  readonly fragments: {
    /** Raw text of `fragments/tsconfig.build.json`. */
    readonly buildConfig: string;
    /** Parsed `fragments/package.public.json`. */
    readonly manifest: Manifest.JsonObject;
  };
}

/** A template as `pkg add` copies it. */
export interface Template {
  readonly name: string;
  /** Absolute: templates ship inside the CLI, wherever it runs from. */
  readonly dir: string;
  /** Each `.ts` and `.json` file's text, keyed by its path inside the template. */
  readonly files: ReadonlyMap<string, string>;
  /** Directories inside the template that the copy must not keep. */
  readonly pruned: ReadonlyArray<string>;
}

/** The source files a repo-wide rename reads, keyed by absolute path. */
export type Sources = ReadonlyMap<string, string>;

export const PACKAGES_DIR = "packages";

/** A member's `package.json`, joined with the platform's `path` service. */
export const manifestPath = (options: { readonly path: Path.Path; readonly member: Member }) =>
  options.path.join(options.member.dir, "package.json");

export const isPrivate = (member: Member) => member.manifest.private === true;

/** The Repo's settings, from the root manifest; none when it has no block. */
export const settingsOf = (snapshot: Snapshot): Settings.Settings =>
  snapshot.members.find((member) => member.kind === "root")?.manifest[Settings.KEY] ??
  Settings.empty;

/** Names of the `packages/<name>` members that `keep` accepts, sorted. */
const packagesWhere = Effect.fnUntraced(function* (
  snapshot: Snapshot,
  keep: (member: Member) => boolean,
) {
  const path = yield* Path.Path;
  const packagesDir = path.join(snapshot.root, PACKAGES_DIR);
  return snapshot.members
    .filter((m) => m.kind === "package" && path.dirname(m.dir) === packagesDir && keep(m))
    .map((m) => path.basename(m.dir))
    .sort();
});

/** `packages/<name>` members that `pkg make-public` may convert. */
export const privatePackages = (snapshot: Snapshot) => packagesWhere(snapshot, isPrivate);

/** `packages/<name>` members that `pkg rm` may delete. */
export const removablePackages = (snapshot: Snapshot) => {
  const settings = settingsOf(snapshot);
  return Effect.map(
    packagesWhere(snapshot, () => true),
    (names) => names.filter((name) => !Settings.isProtected(settings, name)),
  );
};
