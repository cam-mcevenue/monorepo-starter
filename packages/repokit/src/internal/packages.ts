import { Effect, Path } from "effect";
import * as RepoError from "../RepoError.ts";
import type * as Snapshot from "../Snapshot.ts";
import * as Settings from "../Settings.ts";
import * as SettingsBlock from "./settings-block.ts";

/**
 * The directory under the root that packages live in.
 *
 * @internal
 */
export const PACKAGES_DIR = "packages";

/**
 * The directory under the root that apps live in.
 *
 * @internal
 */
export const APPS_DIR = "apps";

/**
 * A member's `package.json`, joined with the platform's `path` service.
 *
 * @internal
 */
export const manifestPath = (options: {
  readonly path: Path.Path;
  readonly member: Snapshot.Member;
}) => options.path.join(options.member.dir, "package.json");

/**
 * Checks whether a member's manifest marks it `private`.
 *
 * @internal
 */
export const isPrivate = (member: Snapshot.Member) => member.manifest.private === true;

/**
 * The Repo's settings, from the root manifest, or `SettingsBlock.empty` when it has
 * no block.
 *
 * @internal
 */
export const settingsOf = (snapshot: Snapshot.Snapshot): Settings.Settings =>
  snapshot.members.find((member) => member.kind === "root")?.manifest[Settings.KEY] ??
  SettingsBlock.empty;

/** @internal */
const packagesWhere = Effect.fnUntraced(function* (
  snapshot: Snapshot.Snapshot,
  keep: (member: Snapshot.Member) => boolean,
) {
  const path = yield* Path.Path;
  const packagesDir = path.join(snapshot.root, PACKAGES_DIR);
  return snapshot.members
    .filter((m) => m.kind === "package" && path.dirname(m.dir) === packagesDir && keep(m))
    .map((member): Listed => listed({ path, member }))
    .sort((a, b) => a.packageName.localeCompare(b.packageName));
});

/**
 * The `packages/<name>` members that `pkg make-public` may convert, sorted by
 * name.
 *
 * @internal
 */
export const privatePackages = (snapshot: Snapshot.Snapshot) => packagesWhere(snapshot, isPrivate);

/**
 * The `packages/<name>` members that `pkg rm` may delete, sorted by name:
 * every one the settings don't protect.
 *
 * @internal
 */
export const removablePackages = Effect.fnUntraced(function* (snapshot: Snapshot.Snapshot) {
  const path = yield* Path.Path;
  const settings = settingsOf(snapshot);
  return yield* packagesWhere(
    snapshot,
    (member) => !SettingsBlock.isProtected(settings, path.basename(member.dir)),
  );
});

/**
 * A package found by the name a person gave: its folder, or its `package.json` name.
 *
 * @internal
 */
export interface Found {
  readonly member: Snapshot.Member;
  /** Its directory's name. */
  readonly folder: string;
}

/**
 * A package as a person picks it: by its `package.json` name, which is unique
 * in the Repo, or by its folder when it has none.
 *
 * @internal
 */
export interface Listed {
  /** What naming it gives back: its `package.json` name, or its folder without one. */
  readonly packageName: string;
  /** Its directory, absolute; none for a dependency on a name no package has. */
  readonly packagePath: string | undefined;
}

/**
 * A package as errors and prompts show it: `<name> (<path from the root>)`,
 * or its name alone when no package has it.
 *
 * @internal
 */
export const shown = (options: {
  readonly path: Path.Path;
  readonly root: string;
  readonly listed: Listed;
}) => {
  const { path, root, listed } = options;
  if (listed.packagePath === undefined) {
    return listed.packageName;
  }
  const relative = path.relative(root, listed.packagePath).split(path.sep).join("/");
  return `${listed.packageName} (${relative})`;
};

/**
 * A member as a person picks it.
 *
 * @internal
 */
export const listed = (options: { readonly path: Path.Path; readonly member: Snapshot.Member }) =>
  ({
    packageName: options.member.manifest.name ?? options.path.basename(options.member.dir),
    packagePath: options.member.dir,
  }) satisfies Listed;

/**
 * The package directly inside one of `dirs` that a person named: by its
 * `package.json` name first, which is unique, else by its folder. Fails with
 * `UnknownPackage` when none matches, listing every package there, and with
 * `AmbiguousPackage` when the folder is more than one's.
 *
 * @internal
 */
export const find = (options: {
  readonly snapshot: Snapshot.Snapshot;
  readonly path: Path.Path;
  /** Directories under the root, such as `packages`. */
  readonly dirs: ReadonlyArray<string>;
  /** How errors name `dirs`, such as `packages/`. */
  readonly where: string;
  readonly input: string;
}): Effect.Effect<Found, RepoError.UnknownPackage | RepoError.AmbiguousPackage> => {
  const { snapshot, path, input } = options;
  const parents = options.dirs.map((dir) => path.join(snapshot.root, dir));
  const there = snapshot.members
    .filter((m) => m.kind === "package" && parents.includes(path.dirname(m.dir)))
    .map((member) => ({ member, folder: path.basename(member.dir) }));
  const show = (found: Found) =>
    shown({ path, root: snapshot.root, listed: listed({ path, member: found.member }) });
  const byName = there.find(({ member }) => member.manifest.name === input);
  if (byName !== undefined) {
    return Effect.succeed(byName);
  }
  const byFolder = there.filter(({ folder }) => folder === input);
  const [only, ...others] = byFolder;
  if (only !== undefined && others.length === 0) {
    return Effect.succeed(only);
  }
  return Effect.fail(
    only === undefined
      ? new RepoError.UnknownPackage({
          packageName: input,
          where: options.where,
          available: there.map(show).sort(),
        })
      : new RepoError.AmbiguousPackage({ input, matches: byFolder.map(show).sort() }),
  );
};
