/**
 * Repo dependencies: one package of a Repo depending on another of the same
 * Repo through the `workspace:` protocol. Which packages may be named on each
 * side, the entries a manifest lists, editing them, and the cycles builds
 * can't follow.
 */
import { Effect, type Path, type Schema } from "effect";
import type * as Manifest from "../Manifest.ts";
import * as RepoError from "../RepoError.ts";
import type * as Snapshot from "../Snapshot.ts";
import * as Dependencies from "./dependencies.ts";
import * as Packages from "./packages.ts";

/**
 * The directory under the root that apps live in.
 *
 * @internal
 */
export const APPS_DIR = "apps";

/**
 * The specifier a Repo dependency is written with.
 *
 * @internal
 */
export const SPECIFIER = "workspace:*";

/**
 * Whether a specifier resolves inside the Repo.
 *
 * @internal
 */
export const isRepoSpecifier = (specifier: string) => specifier.startsWith("workspace:");

/**
 * A member that can be named on one side of a Repo dependency, with its name.
 *
 * @internal
 */
export interface Named {
  readonly member: Snapshot.Member;
  readonly name: string;
}

/** The named packages directly inside one of `dirs`, sorted by name. */
const namedIn = (options: {
  readonly snapshot: Snapshot.Snapshot;
  readonly path: Path.Path;
  readonly dirs: ReadonlyArray<string>;
}): ReadonlyArray<Named> => {
  const { snapshot, path, dirs } = options;
  const parents = dirs.map((dir) => path.join(snapshot.root, dir));
  return snapshot.members
    .flatMap((member) => {
      const name = member.manifest.name;
      return member.kind === "package" &&
        name !== undefined &&
        parents.includes(path.dirname(member.dir))
        ? [{ member, name }]
        : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
};

/**
 * The two sides of a Repo dependency: what can gain one, and what can be one.
 *
 * @internal
 */
export const SIDES = {
  /** A package in `apps/` or `packages/`. */
  target: { dirs: [APPS_DIR, Packages.PACKAGES_DIR], where: "apps/ or packages/" },
  /** A package in `packages/`. */
  dependency: { dirs: [Packages.PACKAGES_DIR], where: "packages/" },
} as const;

/**
 * The packages that can be named on `side`, sorted by name.
 *
 * @internal
 */
export const namedOn = (options: {
  readonly snapshot: Snapshot.Snapshot;
  readonly path: Path.Path;
  readonly side: keyof typeof SIDES;
}) => namedIn({ ...options, dirs: SIDES[options.side].dirs });

/**
 * The package named `name` on `side`, or `UnknownPackage` listing the names
 * it could have been.
 *
 * @internal
 */
export const find = (options: {
  readonly snapshot: Snapshot.Snapshot;
  readonly path: Path.Path;
  readonly side: keyof typeof SIDES;
  readonly name: string;
}): Effect.Effect<Named, RepoError.UnknownPackage> => {
  const named = namedOn(options);
  const found = named.find((candidate) => candidate.name === options.name);
  return found === undefined
    ? Effect.fail(
        new RepoError.UnknownPackage({
          packageName: options.name,
          where: SIDES[options.side].where,
          available: named.map((candidate) => candidate.name),
        }),
      )
    : Effect.succeed(found);
};

/**
 * Every entry a manifest lists for `name`, in field order.
 *
 * @internal
 */
export const entriesFor = (
  manifest: Manifest.Manifest,
  name: string,
): ReadonlyArray<{ readonly field: Dependencies.DependencyField; readonly specifier: string }> =>
  Dependencies.ALL_DEPENDENCY_FIELDS.flatMap((field) => {
    const specifier = manifest[field]?.[name];
    return specifier === undefined ? [] : [{ field, specifier }];
  });

/**
 * The names of the Repo dependencies a manifest lists, in any field, sorted.
 *
 * @internal
 */
export const repoDependencyNames = (manifest: Manifest.Manifest): ReadonlyArray<string> =>
  [...new Set(Dependencies.workspaceEntries(manifest).map(({ name }) => name))].sort();

const isJsonObject = (value: Schema.Json | undefined): value is Schema.JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `json` without `name` in any dependency field. A field left empty is
 * dropped, so the manifest reads as if it never had one.
 *
 * @internal
 */
export const withoutEntry = (json: Schema.JsonObject, name: string): Schema.JsonObject => {
  const result: Record<string, Schema.Json> = {};
  for (const [key, value] of Object.entries(json)) {
    const isField = (Dependencies.ALL_DEPENDENCY_FIELDS as ReadonlyArray<string>).includes(key);
    if (!isField || !isJsonObject(value) || !(name in value)) {
      result[key] = value;
      continue;
    }
    const { [name]: _removed, ...rest } = value;
    if (Object.keys(rest).length > 0) {
      result[key] = rest;
    }
  }
  return result;
};

/**
 * `json` with `name` at `specifier` in `field` alone, its entries sorted by
 * name as package managers write them.
 *
 * @internal
 */
export const withEntry = (options: {
  readonly json: Schema.JsonObject;
  readonly name: string;
  readonly field: Dependencies.DependencyField;
  readonly specifier: string;
}): Schema.JsonObject => {
  const { name, field, specifier } = options;
  const json = withoutEntry(options.json, name);
  const current = json[field];
  const entries = { ...(isJsonObject(current) ? current : {}), [name]: specifier };
  const sorted = Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)));
  return { ...json, [field]: sorted };
};

/**
 * The cycle that a new Repo dependency from `target` on `dependency` would
 * close through the fields builds follow, as names from `target` back to it,
 * or `undefined` when there is none.
 *
 * @internal
 */
export const cycleThrough = (options: {
  readonly snapshot: Snapshot.Snapshot;
  readonly target: string;
  readonly dependency: string;
}): ReadonlyArray<string> | undefined => {
  const { snapshot, target, dependency } = options;
  const edges = new Map(
    snapshot.members.flatMap((member) =>
      member.manifest.name === undefined
        ? []
        : [
            [
              member.manifest.name,
              Dependencies.workspaceEntries(member.manifest)
                .filter(({ field }) => Dependencies.BUILD_DEPENDENCY_FIELDS.includes(field))
                .map(({ name }) => name),
            ] as const,
          ],
    ),
  );
  // Breadth first from the dependency, so the cycle reported is a shortest one.
  const cameFrom = new Map<string, string>([[dependency, target]]);
  const queue = [dependency];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    if (next === target) {
      const back: Array<string> = [target];
      for (let at = cameFrom.get(target); at !== undefined && at !== target;) {
        back.push(at);
        at = cameFrom.get(at);
      }
      return [target, ...back.slice(1).reverse(), target];
    }
    for (const onward of edges.get(next) ?? []) {
      if (!cameFrom.has(onward)) {
        cameFrom.set(onward, next);
        queue.push(onward);
      }
    }
  }
  return undefined;
};

/**
 * What `dep add` offers as the dependency of `target` in `field`: every
 * package in `packages/` but the target and those already in that field.
 * Those it would refuse stay, so the refusal can say why.
 *
 * @internal
 */
export const addChoices = Effect.fnUntraced(function* (options: {
  readonly snapshot: Snapshot.Snapshot;
  readonly path: Path.Path;
  readonly target: string;
  readonly field: Dependencies.DependencyField;
}) {
  const { snapshot, path, field } = options;
  const target = yield* find({ snapshot, path, side: "target", name: options.target });
  const listed = target.member.manifest[field] ?? {};
  return namedOn({ snapshot, path, side: "dependency" })
    .map(({ name }) => name)
    .filter((name) => name !== target.name && !(name in listed));
});

/**
 * What `dep rm` offers to remove from `target`: its Repo dependencies.
 *
 * @internal
 */
export const removeChoices = Effect.fnUntraced(function* (options: {
  readonly snapshot: Snapshot.Snapshot;
  readonly path: Path.Path;
  readonly target: string;
}) {
  const target = yield* find({ ...options, side: "target", name: options.target });
  return repoDependencyNames(target.member.manifest);
});
