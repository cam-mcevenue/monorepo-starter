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
 * A new package's name as a person may give it: its folder name, or its full
 * name in a scope.
 *
 * @category models
 * @since 1.0.0
 */
export interface NewPackageName {
  /** The scope it was given in, if any. */
  readonly scope: Settings.Scope | undefined;
  /** The name without its scope, which is its directory under `packages/`. */
  readonly name: PackageName;
}

/**
 * Decodes a new package's name as a person typed it: `widget`, or
 * `@acme/widget`, split into its scope and its directory name.
 *
 * **Details**
 *
 * The input is trimmed first. Fails with `RepoError.InvalidName`, which names
 * the input as given, when the scope or the name isn't valid.
 *
 * **Example** (A name in a scope)
 *
 * ```ts
 * import * as Model from "@camocado/repokit/Model"
 *
 * const named = Model.decodeNewPackageName("@acme/widget")
 * // succeeds with { scope: "@acme", name: "widget" }
 * ```
 *
 * @category decoding
 * @since 1.0.0
 */
export const decodeNewPackageName = (
  input: string,
): Effect.Effect<NewPackageName, RepoError.InvalidName> => {
  const trimmed = input.trim();
  const invalid = () => new RepoError.InvalidName({ input });
  if (!trimmed.startsWith("@")) {
    return Effect.map(decodePackageName(trimmed), (name) => ({ scope: undefined, name }));
  }
  const slash = trimmed.indexOf("/");
  return Effect.all({
    scope: Schema.decodeEffect(Settings.Scope)(slash === -1 ? trimmed : trimmed.slice(0, slash)),
    name: Schema.decodeEffect(PackageName)(slash === -1 ? "" : trimmed.slice(slash + 1)),
  }).pipe(Effect.mapError(invalid));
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
