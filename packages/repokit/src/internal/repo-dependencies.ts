/**
 * Repo dependencies: one package of a Repo depending on another of the same
 * Repo through the `workspace:` protocol. Which packages may be named on each
 * side, the entries a manifest lists, editing them, and the cycles builds
 * can't follow.
 */
import { Effect, type Path, Schema } from "effect";
import type * as Manifest from "../Manifest.ts";
import * as RepoError from "../RepoError.ts";
import type * as Snapshot from "../Snapshot.ts";
import * as Dependencies from "./dependencies.ts";
import * as Json from "./json.ts";
import * as Packages from "./packages.ts";

/**
 * The specifier a Repo dependency is written with in each field: exact
 * (`workspace:*`, published as the version itself), since every public
 * package releases on one version; but a range for a peer (`workspace:^`,
 * published as `^<version>`), since the consumer's copy is the one shared.
 *
 * @internal
 */
export const specifierFor = (field: Dependencies.DependencyField) =>
  field === "peerDependencies" ? "workspace:^" : "workspace:*";

/**
 * Whether a specifier resolves inside the Repo.
 *
 * @internal
 */
export const isRepoSpecifier = (specifier: string) => specifier.startsWith("workspace:");

/**
 * A package that can be named on one side of a Repo dependency, with its name.
 *
 * @internal
 */
export interface Candidate {
  readonly member: Snapshot.Member;
  readonly name: string;
}

/**
 * The two sides of a Repo dependency: what can gain one, and what can be one.
 *
 * @internal
 */
export const SIDES = {
  /** A package in `apps/` or `packages/`. */
  target: { dirs: [Packages.APPS_DIR, Packages.PACKAGES_DIR], where: "apps/ or packages/" },
  /** A package in `packages/`. */
  dependency: { dirs: [Packages.PACKAGES_DIR], where: "packages/" },
} as const;

/** One side of a Repo dependency. */
type Side = keyof typeof SIDES;

/**
 * The packages that can be named on `side`, sorted by name: the named members
 * directly inside its directories, so never a template or the root.
 *
 * @internal
 */
export const candidates = (options: {
  readonly snapshot: Snapshot.Snapshot;
  readonly path: Path.Path;
  readonly side: Side;
}): ReadonlyArray<Candidate> => {
  const { snapshot, path, side } = options;
  const parents: ReadonlyArray<string> = SIDES[side].dirs.map((dir) =>
    path.join(snapshot.root, dir),
  );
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
 * The package on `side` whose folder or `package.json` name is `name`. Fails
 * with `AppAsDependency` for an app named as a dependency, with `MissingName`
 * for one without a `package.json` name, and otherwise as `Packages.find` does.
 *
 * @internal
 */
export const find = Effect.fnUntraced(function* (options: {
  readonly snapshot: Snapshot.Snapshot;
  readonly path: Path.Path;
  readonly side: Side;
  readonly name: string;
}) {
  const { snapshot, path, side, name } = options;
  const lookIn = (on: Side) =>
    Packages.find({ snapshot, path, dirs: SIDES[on].dirs, where: SIDES[on].where, input: name });
  const found = yield* lookIn(side).pipe(
    Effect.catchTag("UnknownPackage", (unknown) =>
      side === "dependency"
        ? lookIn("target").pipe(
            Effect.matchEffect({
              onFailure: () => Effect.fail(unknown),
              onSuccess: ({ member }) =>
                Effect.fail(
                  new RepoError.AppAsDependency({ packageName: member.manifest.name ?? name }),
                ),
            }),
          )
        : Effect.fail(unknown),
    ),
  );
  const packageName = found.member.manifest.name;
  if (packageName === undefined) {
    return yield* new RepoError.MissingName({
      path: Packages.manifestPath({ path, member: found.member }),
    });
  }
  return { member: found.member, name: packageName } satisfies Candidate;
});

/**
 * Every entry a manifest lists for `name`, in field order.
 *
 * @internal
 */
export const entriesFor = (options: {
  readonly manifest: Manifest.Manifest;
  readonly name: string;
}): ReadonlyArray<{ readonly field: Dependencies.DependencyField; readonly specifier: string }> =>
  Dependencies.ALL_DEPENDENCY_FIELDS.flatMap((field) => {
    const specifier = options.manifest[field]?.[options.name];
    return specifier === undefined ? [] : [{ field, specifier }];
  });

const isDependencyField = Schema.is(Dependencies.DependencyField);

/**
 * `json` without `name` in any dependency field. A field left empty is
 * dropped, so the manifest reads as if it never had one.
 *
 * @internal
 */
export const withoutEntry = (options: {
  readonly json: Manifest.JsonObject;
  readonly name: string;
}): Manifest.JsonObject => {
  const { name } = options;
  const result: Record<string, Schema.Json> = {};
  for (const [key, value] of Object.entries(options.json)) {
    if (!isDependencyField(key) || !Json.isObject(value) || !(name in value)) {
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
  readonly json: Manifest.JsonObject;
  readonly name: string;
  readonly field: Dependencies.DependencyField;
  readonly specifier: string;
}): Manifest.JsonObject => {
  const { name, field, specifier } = options;
  const json = withoutEntry(options);
  const current = json[field];
  const entries = { ...(Json.isObject(current) ? current : {}), [name]: specifier };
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
  return candidates({ snapshot, path, side: "dependency" })
    .filter(({ name }) => name !== target.name && !(name in listed))
    .map(({ member }) => Packages.listed({ path, member }));
});

/**
 * What `dep rm` offers to remove from `target`: its Repo dependencies, in any
 * field, sorted, each with the package it names when there is one.
 *
 * @internal
 */
export const removeChoices = Effect.fnUntraced(function* (options: {
  readonly snapshot: Snapshot.Snapshot;
  readonly path: Path.Path;
  readonly target: string;
}) {
  const { snapshot, path } = options;
  const target = yield* find({ ...options, side: "target", name: options.target });
  const names = Dependencies.workspaceEntries(target.member.manifest).map(({ name }) => name);
  const packages = candidates({ snapshot, path, side: "dependency" });
  return [...new Set(names)].sort().map((name): Packages.Listed => ({
    packageName: name,
    packagePath: packages.find((candidate) => candidate.name === name)?.member.dir,
  }));
});
