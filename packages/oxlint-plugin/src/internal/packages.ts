/**
 * Which package a file belongs to, what that package's `package.json` says,
 * and the names of its Repo's packages. A package is the nearest directory
 * with a `package.json`, so a package nested in another, such as a template,
 * is its own. Each is read once per directory, or per Repo, for the whole
 * lint run.
 */
import * as fs from "node:fs";
import * as path from "node:path";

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
 * One glob of a `packages:` item: quoted, or bare up to a comment, which
 * starts at a `#` after whitespace.
 */
const globOf = (item: string) => {
  const quoted = /^(["'])(.*?)\1/.exec(item);
  return quoted === null ? item.replace(/\s+#.*$/, "") : (quoted[2] ?? "");
};

/**
 * The globs of a `pnpm-workspace.yaml`'s `packages:` list, read as a Repo
 * writes it: a block list of quoted or bare globs, with comments and blank
 * lines allowed. The list ends at the next unindented key.
 */
const globsOf = (yaml: string): ReadonlyArray<string> => {
  const globs: Array<string> = [];
  let inList = false;
  for (const line of yaml.split(/\r?\n/)) {
    if (/^[^\s#]/.test(line)) {
      inList = /^packages\s*:\s*(?:#.*)?$/.test(line);
      continue;
    }
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (inList && item !== null) globs.push(globOf((item[1] ?? "").trim()));
  }
  return globs;
};

/** One path segment of a glob as a pattern: `*` is any run of characters, `?` any one. */
const segmentPattern = (segment: string) =>
  new RegExp(
    `^${segment
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replaceAll("*", ".*")
      .replaceAll("?", ".")}$`,
  );

/** Directories a glob never walks into, as pnpm leaves them out. */
const isSkipped = (name: string) => name === "node_modules" || name.startsWith(".");

const subdirectoriesOf = (dir: string) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !isSkipped(entry.name))
    .map((entry) => path.join(dir, entry.name));

/**
 * Every directory under `root` that `glob` matches, with pnpm's meaning: `**`
 * is any number of levels, none included, and any other segment one level.
 */
const expand = (root: string, glob: string): ReadonlyArray<string> => {
  const walk = (dir: string, segments: ReadonlyArray<string>): ReadonlyArray<string> => {
    const [segment, ...rest] = segments;
    if (segment === undefined) return [dir];
    if (segment === "**") {
      return [...walk(dir, rest), ...subdirectoriesOf(dir).flatMap((sub) => walk(sub, segments))];
    }
    if (!/[*?]/.test(segment)) {
      const next = path.join(dir, segment);
      return fs.existsSync(next) && fs.statSync(next).isDirectory() ? walk(next, rest) : [];
    }
    const pattern = segmentPattern(segment);
    return subdirectoriesOf(dir)
      .filter((sub) => pattern.test(path.basename(sub)))
      .flatMap((sub) => walk(sub, rest));
  };
  return walk(
    root,
    glob.split("/").filter((segment) => segment !== "" && segment !== "."),
  );
};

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
  const globs = globsOf(fs.readFileSync(path.join(root, ROOT_MARKER), "utf8"));
  const included = new Set(
    globs.filter((glob) => !glob.startsWith("!")).flatMap((glob) => expand(root, glob)),
  );
  for (const glob of globs.filter((glob) => glob.startsWith("!"))) {
    for (const excluded of expand(root, glob.slice(1))) included.delete(excluded);
  }
  const members = new Set(
    [...included]
      .filter((member) => fs.existsSync(path.join(member, "package.json")))
      .flatMap((member) => {
        const { name } = listingOf(member);
        return name === undefined ? [] : [name];
      }),
  );
  membersByRoot.set(root, members);
  return members;
};
