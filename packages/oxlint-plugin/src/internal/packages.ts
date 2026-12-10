/**
 * Which package a file belongs to, what that package's `package.json` says,
 * and the names of its Repo's packages. A package is the nearest directory
 * with a `package.json`, so a package nested in another, such as a template,
 * is its own. Each is read once per directory, or per Repo, for the whole
 * lint run.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { Result, Schema } from "effect";
import { Yaml } from "effect/encoding";

const owners = new Map<string, string | undefined>();

/**
 * The package directory that owns `dir`, or `undefined` outside any package.
 *
 * @internal
 */
export const ownerOf = (dir: string): string | undefined => {
  if (owners.has(dir)) return owners.get(dir);
  const parent = path.dirname(dir);
  const owner = fs.existsSync(path.join(dir, "package.json"))
    ? dir
    : parent === dir
      ? undefined
      : ownerOf(parent);
  owners.set(dir, owner);
  return owner;
};

/**
 * What the rules read of a `package.json`: its name, and every package it lists.
 *
 * @internal
 */
export interface PackageListing {
  /** The package's name, when its manifest has one. */
  readonly name: string | undefined;
  /** Every package it lists, in any dependency field. */
  readonly listed: ReadonlySet<string>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const listings = new Map<string, PackageListing>();

/**
 * The listing of the package at `dir`, which must hold a `package.json`.
 *
 * @internal
 */
export const listingOf = (dir: string): PackageListing => {
  const cached = listings.get(dir);
  if (cached !== undefined) return cached;
  const json: unknown = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const fields = isRecord(json) ? json : {};
  const name = fields["name"];
  const listing: PackageListing = {
    name: typeof name === "string" ? name : undefined,
    listed: new Set(
      ["dependencies", "peerDependencies", "devDependencies"].flatMap((field) => {
        const dependencies = fields[field];
        return isRecord(dependencies) ? Object.keys(dependencies) : [];
      }),
    ),
  };
  listings.set(dir, listing);
  return listing;
};

const ROOT_MARKER = "pnpm-workspace.yaml";

const roots = new Map<string, string | undefined>();

const rootOf = (dir: string): string | undefined => {
  if (roots.has(dir)) return roots.get(dir);
  const parent = path.dirname(dir);
  const root = fs.existsSync(path.join(dir, ROOT_MARKER))
    ? dir
    : parent === dir
      ? undefined
      : rootOf(parent);
  roots.set(dir, root);
  return root;
};

/**
 * What the rule reads of a `pnpm-workspace.yaml`: its `packages:` globs. An
 * empty file is YAML's `null`.
 */
const WorkspaceFile = Schema.NullOr(
  Schema.Struct({ packages: Schema.optionalKey(Schema.Array(Schema.String)) }),
);

/**
 * The `packages:` globs of the `pnpm-workspace.yaml` at `file`: those that
 * add directories, and, written after a `!`, those that remove them. A file
 * that isn't YAML, or whose list isn't of strings, throws, as pnpm would
 * refuse it.
 */
const globsOf = (file: string) => {
  const decoded = Yaml.parse(fs.readFileSync(file, "utf8")).pipe(
    Result.flatMap(Schema.decodeUnknownResult(WorkspaceFile)),
  );
  if (Result.isFailure(decoded)) {
    throw new Error(`${file} has no readable packages: list: ${String(decoded.failure)}`);
  }
  const globs = decoded.success?.packages ?? [];
  return {
    include: globs.filter((glob) => !glob.startsWith("!")),
    exclude: globs.flatMap((glob) => (glob.startsWith("!") ? [glob.slice(1)] : [])),
  };
};

const SKIPPED = new Set(["node_modules", "bower_components"]);

/**
 * Every package directory under `root` that `globs` match, as pnpm finds
 * them: each glob names directories whose `package.json` it matches, `**` is
 * any number of levels, and dot directories, `node_modules` and
 * `bower_components` are skipped.
 */
const packageDirsOf = (root: string, globs: ReadonlyArray<string>) =>
  fs
    .globSync(
      globs.map((glob) => path.posix.join(glob, "package.json")),
      { cwd: root, exclude: (entry) => SKIPPED.has(path.basename(entry)) },
    )
    .map((manifest) => path.join(root, path.dirname(manifest)));

const membersByRoot = new Map<string, ReadonlySet<string>>();

/**
 * The names of the Repo's packages, read once per Repo: the directories its
 * `pnpm-workspace.yaml` globs match, less those a `!` glob excludes, that hold
 * a `package.json` naming them, whatever their scope. Outside any Repo, none.
 *
 * @internal
 */
export const repoMembersOf = (dir: string): ReadonlySet<string> => {
  const root = rootOf(dir);
  if (root === undefined) return new Set();
  const cached = membersByRoot.get(root);
  if (cached !== undefined) return cached;
  const globs = globsOf(path.join(root, ROOT_MARKER));
  const excluded = new Set(packageDirsOf(root, globs.exclude));
  const members = new Set(
    packageDirsOf(root, globs.include)
      .filter((dir) => !excluded.has(dir))
      .flatMap((member) => {
        const { name } = listingOf(member);
        return name === undefined ? [] : [name];
      }),
  );
  membersByRoot.set(root, members);
  return members;
};
