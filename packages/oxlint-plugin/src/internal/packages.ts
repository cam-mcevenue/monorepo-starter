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

/** One glob of a `packages:` list: of directories it adds, or, after a `!`, removes. */
type WorkspaceGlob =
  | { readonly kind: "include"; readonly glob: string }
  | { readonly kind: "exclude"; readonly glob: string };

/**
 * The glob of one `packages:` item: double-quoted, single-quoted with `''`
 * for a quote, or bare up to a comment, which starts at a `#` after whitespace.
 */
const globOf = (item: string): WorkspaceGlob => {
  const quoted = /^(?:"([^"]*)"|'((?:[^']|'')*)')/.exec(item);
  const text =
    quoted === null
      ? item.replace(/\s+#.*$/, "")
      : (quoted[1] ?? (quoted[2] ?? "").replaceAll("''", "'"));
  return text.startsWith("!")
    ? { kind: "exclude", glob: text.slice(1) }
    : { kind: "include", glob: text };
};

/**
 * The globs of a `pnpm-workspace.yaml`'s `packages:` list, read as a Repo
 * writes it: a block list of quoted or bare globs, indented or not, with
 * comments and blank lines allowed, or a one-line flow list. The list ends at
 * the next top-level key.
 */
const globsOf = (yaml: string): ReadonlyArray<WorkspaceGlob> => {
  const globs: Array<WorkspaceGlob> = [];
  let inList = false;
  for (const line of yaml.split(/\r?\n/)) {
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item !== null) {
      if (inList) globs.push(globOf((item[1] ?? "").trim()));
    } else if (/^[^\s#]/.test(line)) {
      const key = /^packages\s*:\s*(?:\[(.*)\])?\s*(?:#.*)?$/.exec(line);
      inList = key !== null && key[1] === undefined;
      const flow = key?.[1]?.trim() ?? "";
      if (flow !== "") globs.push(...flow.split(",").map((glob) => globOf(glob.trim())));
    }
  }
  return globs;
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
  const globs = globsOf(fs.readFileSync(path.join(root, ROOT_MARKER), "utf8"));
  const matching = (kind: WorkspaceGlob["kind"]) =>
    globs.flatMap((glob) => (glob.kind === kind ? [glob.glob] : []));
  const excluded = new Set(packageDirsOf(root, matching("exclude")));
  const members = new Set(
    packageDirsOf(root, matching("include"))
      .filter((dir) => !excluded.has(dir))
      .flatMap((member) => {
        const { name } = listingOf(member);
        return name === undefined ? [] : [name];
      }),
  );
  membersByRoot.set(root, members);
  return members;
};
