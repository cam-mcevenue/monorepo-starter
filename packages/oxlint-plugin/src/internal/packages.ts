/**
 * Which package a file belongs to, and what that package's `package.json`
 * says. A package is the nearest directory with a `package.json`, so a
 * package nested in another, such as a template, is its own. Both are read
 * once per directory for the whole lint run.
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
 * What the rules read of a `package.json`: its name, whether it is published,
 * and the packages it lists, by whether they install with it.
 *
 * @internal
 */
export interface PackageListing {
  /** The package's name, when its manifest has one. */
  readonly name: string | undefined;
  /** False for `"private": true`, which npm never publishes, so nobody installs it. */
  readonly published: boolean;
  /** Packages that install with it: `dependencies`, `peerDependencies` and `optionalDependencies`. */
  readonly shipped: ReadonlySet<string>;
  /** Packages only in `devDependencies`, which install for its own development alone. */
  readonly devOnly: ReadonlySet<string>;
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
  const keysOf = (...names: ReadonlyArray<string>) =>
    new Set(
      names.flatMap((field) => {
        const dependencies = fields[field];
        return isRecord(dependencies) ? Object.keys(dependencies) : [];
      }),
    );
  const shipped = keysOf("dependencies", "peerDependencies", "optionalDependencies");
  const listing: PackageListing = {
    name: typeof name === "string" ? name : undefined,
    published: fields["private"] !== true,
    shipped,
    devOnly: new Set([...keysOf("devDependencies")].filter((dev) => !shipped.has(dev))),
  };
  listings.set(dir, listing);
  return listing;
};

/**
 * Whether `filename`, in the package at `owner`, is part of what that package
 * ships: a module in the `src/` of a package npm publishes. Tests and config
 * files outside `src/` aren't, nor is anything in a `"private": true` package.
 *
 * @internal
 */
export const ships = (options: {
  readonly owner: string;
  readonly listing: PackageListing;
  readonly filename: string;
}): boolean =>
  options.listing.published &&
  path.relative(options.owner, options.filename).startsWith(`src${path.sep}`);

/**
 * Whether the package at `owner` resolves `name` to a private package: the
 * `package.json` in its `node_modules`, where pnpm links every package it
 * lists in any field, has `"private": true`. False when nothing is linked
 * under that name.
 *
 * @internal
 */
export const linksPrivate = (options: {
  readonly owner: string;
  readonly name: string;
}): boolean => {
  const dir = path.join(options.owner, "node_modules", options.name);
  return fs.existsSync(path.join(dir, "package.json")) && !listingOf(dir).published;
};
