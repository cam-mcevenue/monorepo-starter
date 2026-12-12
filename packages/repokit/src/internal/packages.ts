import { Effect, Path } from "effect";
import * as Members from "../Members.ts";
import type * as Model from "../Model.ts";
import * as RepoError from "../RepoError.ts";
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
 * The Repo's members at one point of the run, and what their paths are read with.
 *
 * @internal
 */
export interface Current {
  readonly root: string;
  readonly members: ReadonlyArray<Members.Member>;
  readonly path: Path.Path;
}

/**
 * The Repo's members as the run has left them now.
 *
 * @internal
 */
export const current = Effect.gen(function* () {
  const { root, all } = yield* Members.Members;
  return { root, members: yield* all, path: yield* Path.Path } satisfies Current;
});

/**
 * The packages directly inside one of `dirs`, which are directories under the
 * root: never the root itself, a template, or a package nested deeper.
 *
 * @internal
 */
export const inDirs = (
  options: Current & { readonly dirs: ReadonlyArray<string> },
): ReadonlyArray<Members.Member> => {
  const { root, members, path } = options;
  const parents = options.dirs.map((dir) => path.join(root, dir));
  return members.filter(
    (member) => member.kind === "package" && parents.includes(path.dirname(member.dir)),
  );
};

/**
 * A member's `package.json`, joined with the platform's `path` service.
 *
 * @internal
 */
export const manifestPath = (options: {
  readonly path: Path.Path;
  readonly member: Members.Member;
}) => options.path.join(options.member.dir, "package.json");

/**
 * Checks whether a member's manifest marks it `private`.
 *
 * @internal
 */
export const isPrivate = (member: Members.Member) => member.manifest.private === true;

/**
 * The Repo's settings, from the root manifest, or `SettingsBlock.empty` when it has
 * no block.
 *
 * @internal
 */
export const settingsOf = (members: ReadonlyArray<Members.Member>): Settings.Settings =>
  members.find((member) => member.kind === "root")?.manifest[Settings.KEY] ?? SettingsBlock.empty;

/** @internal */
const packagesWhere = Effect.fnUntraced(function* (keep: (member: Members.Member) => boolean) {
  const repo = yield* current;
  return inDirs({ ...repo, dirs: [PACKAGES_DIR] })
    .filter(keep)
    .flatMap((member) => {
      const one = listed({ path: repo.path, member });
      return one === undefined ? [] : [one];
    })
    .sort((a, b) => a.packageName.localeCompare(b.packageName));
});

/**
 * The `packages/<name>` members that `pkg make-public` may convert, sorted by
 * name.
 *
 * @internal
 */
export const privatePackages = packagesWhere(isPrivate);

/**
 * The `packages/<name>` members that `pkg rm` may delete, sorted by name:
 * every one.
 *
 * @internal
 */
export const removablePackages = packagesWhere(() => true);

/**
 * A package found by its `package.json` name, with its folder.
 *
 * @internal
 */
export interface Found {
  readonly member: Members.Member;
  /** Its directory's name. */
  readonly folder: string;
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
  readonly listed: Model.ListedPackage;
}) => {
  const { path, root, listed } = options;
  if (listed.packagePath === undefined) {
    return listed.packageName;
  }
  const relative = path.relative(root, listed.packagePath).split(path.sep).join("/");
  return `${listed.packageName} (${relative})`;
};

/**
 * A member as a person picks it, by its `package.json` name; none for a
 * member without one, which can't be named.
 *
 * @internal
 */
export const listed = (options: {
  readonly path: Path.Path;
  readonly member: Members.Member;
}): Model.ListedPackage | undefined =>
  options.member.manifest.name === undefined
    ? undefined
    : { packageName: options.member.manifest.name, packagePath: options.member.dir };

/**
 * The package directly inside one of `dirs` whose `package.json` name is
 * `input`. Fails with `UnknownPackage` when none is, listing every package
 * there. Names, not folders: a name is unique in the Repo and stays put when
 * a folder moves.
 *
 * @internal
 */
export const find = (
  options: Current & {
    /** Directories under the root, such as `packages`. */
    readonly dirs: ReadonlyArray<string>;
    /** How errors name `dirs`, such as `packages/`. */
    readonly where: string;
    readonly input: string;
  },
): Effect.Effect<Found, RepoError.UnknownPackage> => {
  const { root, path, input } = options;
  const there = inDirs(options).map((member) => ({ member, folder: path.basename(member.dir) }));
  const found = there.find(({ member }) => member.manifest.name === input);
  return found !== undefined
    ? Effect.succeed(found)
    : Effect.fail(
        new RepoError.UnknownPackage({
          packageName: input,
          where: options.where,
          available: there
            .flatMap(({ member }) => {
              const one = listed({ path, member });
              return one === undefined ? [] : [shown({ path, root, listed: one })];
            })
            .sort(),
        }),
      );
};
