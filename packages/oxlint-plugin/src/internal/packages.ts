import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Which package a file belongs to, and what that package's `package.json`
 * says. A package is the nearest directory with a `package.json`, so a
 * package nested in another, such as a template, is its own. Both are read
 * once per directory for the whole lint run.
 */

/** Directory → the package directory that owns it. */
const owners = new Map<string, string | undefined>();

/** The package directory that owns `dir`, or `undefined` outside any package. */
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

/** What the rules read of a `package.json`: its name, and every package it lists. */
export interface PackageListing {
  readonly name: string | undefined;
  readonly listed: ReadonlySet<string>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const listings = new Map<string, PackageListing>();

/** The listing of the package at `dir`, which must hold a `package.json`. */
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

/** The file that marks a Repo's root. */
const ROOT_MARKER = "pnpm-workspace.yaml";

/** The private scope of a Repo whose settings name none, as repokit has it. */
const DEFAULT_PRIVATE_SCOPE = "@repo";

/** Directory → the Repo root above it. */
const roots = new Map<string, string | undefined>();

/** The Repo root at or above `dir`: the nearest directory with `pnpm-workspace.yaml`. */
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

const scopesByRoot = new Map<string, ReadonlySet<string>>();

/**
 * The scopes a Repo names its own packages under, read from its settings
 * (the `"repokit"` block of the root `package.json`): the private scope,
 * `@repo` unless set, and the public scope once set. Outside any Repo, only
 * the default private scope.
 */
export const workspaceScopesOf = (dir: string): ReadonlySet<string> => {
  const root = rootOf(dir);
  if (root === undefined) return new Set([DEFAULT_PRIVATE_SCOPE]);
  const cached = scopesByRoot.get(root);
  if (cached !== undefined) return cached;
  const manifestFile = path.join(root, "package.json");
  const json: unknown = fs.existsSync(manifestFile)
    ? JSON.parse(fs.readFileSync(manifestFile, "utf8"))
    : {};
  const block = isRecord(json) ? json["repokit"] : undefined;
  const settings = isRecord(block) ? block : {};
  const privateScope = settings["privateScope"];
  const publicScope = settings["publicScope"];
  const scopes = new Set([
    typeof privateScope === "string" ? privateScope : DEFAULT_PRIVATE_SCOPE,
    ...(typeof publicScope === "string" ? [publicScope] : []),
  ]);
  scopesByRoot.set(root, scopes);
  return scopes;
};
