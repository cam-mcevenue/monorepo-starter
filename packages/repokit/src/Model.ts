/**
 * The names a person gives repokit: package names, scopes and visibility, and
 * decoding them from what was typed.
 *
 * @since 1.0.0
 */
import { Effect, Schema } from "effect";
import * as RepoError from "./RepoError.ts";
import * as Settings from "./Settings.ts";

/**
 * A package's directory name under `packages/`: lowercase kebab-case, no
 * scope.
 *
 * **When to use**
 *
 * Decode a name a person typed with `decodePackageName`, which trims it first
 * and fails with `RepoError.InvalidName`.
 *
 * @category schemas
 * @since 1.0.0
 */
export const PackageName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  Schema.brand("PackageName"),
);
/**
 * A package's directory name under `packages/`: lowercase kebab-case, no
 * scope.
 *
 * @category models
 * @since 1.0.0
 */
export type PackageName = typeof PackageName.Type;

/**
 * Decodes a package name as a person typed it.
 *
 * **Details**
 *
 * The input is trimmed first, so an argument and a prompt answer accept the same
 * input. Fails with `RepoError.InvalidName`, which names the input as given.
 *
 * **Example** (Decoding a typed name)
 *
 * ```ts
 * import * as Model from "@camocado/repokit/Model"
 *
 * const name = Model.decodePackageName("  widget ") // succeeds with "widget"
 * ```
 *
 * @category decoding
 * @since 1.0.0
 */
export const decodePackageName = (
  input: string,
): Effect.Effect<PackageName, RepoError.InvalidName> =>
  Schema.decodeEffect(PackageName)(input.trim()).pipe(
    Effect.mapError(() => new RepoError.InvalidName({ input })),
  );

/**
 * An existing package as a person names it: its `package.json` name, scope
 * included. Trimmed and never empty; which package has it is for a lookup in
 * the Repo to say.
 *
 * **When to use**
 *
 * Decode what was typed with `decodePackageRef`, which trims it first and
 * fails with `RepoError.InvalidName`.
 *
 * @category schemas
 * @since 1.0.0
 */
export const PackageRef = Schema.String.pipe(
  Schema.check(Schema.isTrimmed(), Schema.isNonEmpty()),
  Schema.brand("PackageRef"),
);
/**
 * An existing package as a person names it: its `package.json` name.
 *
 * @category models
 * @since 1.0.0
 */
export type PackageRef = typeof PackageRef.Type;

/**
 * Decodes an existing package's name as a person typed it.
 *
 * **Details**
 *
 * The input is trimmed first. Fails with `RepoError.InvalidName`, which names
 * the input as given, when nothing is left.
 *
 * **Example** (Naming a package by its package.json name)
 *
 * ```ts
 * import * as Model from "@camocado/repokit/Model"
 *
 * const ref = Model.decodePackageRef(" @acme/widget ") // succeeds with "@acme/widget"
 * ```
 *
 * @category decoding
 * @since 1.0.0
 */
export const decodePackageRef = (input: string): Effect.Effect<PackageRef, RepoError.InvalidName> =>
  Schema.decodeEffect(PackageRef)(input.trim()).pipe(
    Effect.mapError(() => new RepoError.InvalidName({ input })),
  );

/**
 * A new package's name as a person gives it: bare, such as `widget`, or in a
 * scope, such as `@repo/widget`.
 *
 * @category models
 * @since 1.0.0
 */
export interface NewPackageName {
  /**
   * The scope it was given in, which must be the one its visibility names it
   * into; none for a bare name, which is named into that scope.
   */
  readonly scope: Settings.Scope | undefined;
  /** The name without its scope, which is its directory under `packages/`. */
  readonly name: PackageName;
}

/**
 * Decodes a new package's name as a person typed it: `widget`, or
 * `@repo/widget`, split into its scope and its directory name.
 *
 * **Details**
 *
 * The input is trimmed first. A scope npm wouldn't accept fails with
 * `RepoError.InvalidScope`, naming the scope as given; a name that isn't
 * lowercase kebab-case fails with `RepoError.InvalidName`, naming the input.
 *
 * **Example** (A bare name, and one in a scope)
 *
 * ```ts
 * import * as Model from "@camocado/repokit/Model"
 *
 * const bare = Model.decodeNewPackageName("widget")
 * // succeeds with { scope: undefined, name: "widget" }
 * const scoped = Model.decodeNewPackageName("@repo/widget")
 * // succeeds with { scope: "@repo", name: "widget" }
 * ```
 *
 * @category decoding
 * @since 1.0.0
 */
export const decodeNewPackageName = (
  input: string,
): Effect.Effect<NewPackageName, RepoError.InvalidName | RepoError.InvalidScope> => {
  const trimmed = input.trim();
  const invalidName = () => new RepoError.InvalidName({ input });
  const decodeName = (name: string) =>
    Schema.decodeEffect(PackageName)(name).pipe(Effect.mapError(invalidName));
  if (!trimmed.startsWith("@")) {
    return Effect.map(decodeName(trimmed), (name) => ({ scope: undefined, name }));
  }
  const slash = trimmed.indexOf("/");
  const scope = slash === -1 ? trimmed : trimmed.slice(0, slash);
  return Effect.all({
    scope: Schema.decodeEffect(Settings.Scope)(scope).pipe(
      Effect.mapError(() => new RepoError.InvalidScope({ input: scope })),
    ),
    name: decodeName(slash === -1 ? "" : trimmed.slice(slash + 1)),
  });
};

/**
 * Decodes an npm scope as a person typed it.
 *
 * **Details**
 *
 * The input is trimmed, and the `@` is added when it was left off, before it is
 * validated. Fails with `RepoError.InvalidScope`, which names the input as given.
 *
 * **Example** (A scope without its `@`)
 *
 * ```ts
 * import * as Model from "@camocado/repokit/Model"
 *
 * const scope = Model.decodeScope("acme") // succeeds with "@acme"
 * ```
 *
 * @category decoding
 * @since 1.0.0
 */
export const decodeScope = (
  input: string,
): Effect.Effect<Settings.Scope, RepoError.InvalidScope> => {
  const trimmed = input.trim();
  return Schema.decodeEffect(Settings.Scope)(
    trimmed.startsWith("@") ? trimmed : `@${trimmed}`,
  ).pipe(Effect.mapError(() => new RepoError.InvalidScope({ input })));
};

/**
 * Whether a package is published to npm (`public`) or used only inside the
 * Repo (`private`).
 *
 * @category schemas
 * @since 1.0.0
 */
export const Visibility = Schema.Literals(["public", "private"]);
/**
 * Whether a package is published to npm (`public`) or used only inside the
 * Repo (`private`).
 *
 * @category models
 * @since 1.0.0
 */
export type Visibility = typeof Visibility.Type;

/**
 * A package as a command offers it to pick: by the name naming it gives back,
 * with where it is beside it.
 *
 * @category models
 * @since 1.0.0
 */
export interface ListedPackage {
  /** What naming it gives back: its `package.json` name, or its folder without one. */
  readonly packageName: string;
  /** Its directory, absolute; none for a dependency on a name no package has. */
  readonly packagePath: string | undefined;
}
