/**
 * The Repo's settings for repokit, in the `repokit` block of the root
 * manifest: the scopes packages are named under, and the packages `pkg rm`
 * refuses.
 *
 * **Example** (The block in the root `package.json`)
 *
 * ```json
 * {
 *   "repokit": {
 *     "privateScope": "@repo",
 *     "publicScope": "@acme",
 *     "protectedPackages": ["release-check"]
 *   }
 * }
 * ```
 *
 * @since 1.0.0
 */
import { Schema } from "effect";
import { isObject } from "./internal/json.ts";

/**
 * The root manifest's key the settings live under.
 *
 * @category constants
 * @since 1.0.0
 */
export const KEY = "repokit";

/**
 * An npm scope, `@` included, such as `@acme`.
 *
 * **When to use**
 *
 * Decode a scope a person typed with `Model.decodeScope`, which adds a missing
 * `@` first.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Scope = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^@[a-z0-9][a-z0-9._~-]*$/)),
  Schema.brand("Scope"),
);
/**
 * An npm scope, `@` included, such as `@acme`.
 *
 * @category models
 * @since 1.0.0
 */
export type Scope = typeof Scope.Type;

/**
 * The private scope of a Repo whose settings name none.
 *
 * @category constants
 * @since 1.0.0
 */
export const DEFAULT_PRIVATE_SCOPE = Scope.make("@repo");

/**
 * The decoded settings block.
 *
 * **Details**
 *
 * A Struct, so unknown keys are dropped from this view and stay in the file. A
 * value of the wrong shape fails the manifest's decode.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Settings = Schema.Struct({
  /** The scope private packages are named under; `DEFAULT_PRIVATE_SCOPE` when unset. */
  privateScope: Schema.optional(Scope),
  /** The scope public packages publish under. */
  publicScope: Schema.optional(Scope),
  /** The directory names under `packages/` that `pkg rm` refuses. */
  protectedPackages: Schema.optional(Schema.Array(Schema.String)),
});
/**
 * The decoded settings block.
 *
 * @category models
 * @since 1.0.0
 */
export interface Settings extends Schema.Schema.Type<typeof Settings> {}

/**
 * No settings at all: what a Repo without the block has.
 *
 * @category constants
 * @since 1.0.0
 */
export const empty: Settings = {};

/**
 * The scope private packages are named under.
 *
 * **Example** (A Repo with no settings)
 *
 * ```ts
 * import * as Settings from "@camocado/repokit/Settings"
 *
 * Settings.privateScope(Settings.empty) // => "@repo"
 * ```
 *
 * @category getters
 * @since 1.0.0
 */
export const privateScope = (settings: Settings): Scope =>
  settings.privateScope ?? DEFAULT_PRIVATE_SCOPE;

/**
 * The scope public packages publish under, when one is set.
 *
 * @category getters
 * @since 1.0.0
 */
export const publicScope = (settings: Settings): Scope | undefined => settings.publicScope;

/**
 * Checks whether `pkg rm` refuses `packages/<name>`, whatever depends on it.
 *
 * @category getters
 * @since 1.0.0
 */
export const isProtected = (settings: Settings, name: string): boolean =>
  settings.protectedPackages?.includes(name) ?? false;

/**
 * The settings a command records when it uses one that is unset.
 *
 * @category models
 * @since 1.0.0
 */
export interface Recorded {
  /** The private scope the command used. */
  readonly privateScope?: Scope;
  /** The public scope the command used. */
  readonly publicScope?: Scope;
}

/**
 * Returns the root manifest's exact contents with `recorded` added to the
 * settings block.
 *
 * **When to use**
 *
 * Use when a command has used a setting the Repo didn't have, such as a public
 * scope given with `--public-scope`, so the next run doesn't need it again.
 *
 * **Details**
 *
 * The block is created when it is missing. Every other key, in the block and
 * around it, is kept where it was.
 *
 * **Example** (Recording a public scope)
 *
 * ```ts
 * import { Schema } from "effect"
 * import * as Settings from "@camocado/repokit/Settings"
 *
 * const root = Settings.record(
 *   { name: "my-repo" },
 *   { publicScope: Schema.decodeSync(Settings.Scope)("@acme") }
 * )
 * // => { name: "my-repo", repokit: { publicScope: "@acme" } }
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const record = (root: Schema.JsonObject, recorded: Recorded): Schema.JsonObject => {
  const current = root[KEY];
  const block: Schema.JsonObject = isObject(current) ? current : {};
  return { ...root, [KEY]: { ...block, ...recorded } };
};

/**
 * One setting as it reads in the root manifest.
 *
 * **When to use**
 *
 * Use in a message that tells a person which setting to change.
 *
 * **Example** (Naming a setting)
 *
 * ```ts
 * import * as Settings from "@camocado/repokit/Settings"
 *
 * Settings.asWritten("publicScope", "@acme") // => '"repokit": { "publicScope": "@acme" }'
 * ```
 *
 * @category formatting
 * @since 1.0.0
 */
export const asWritten = (key: keyof Settings, value?: string): string => {
  const shown = value === undefined ? `"${key}"` : `"${key}": ${JSON.stringify(value)}`;
  return `"${KEY}": { ${shown} }`;
};

/**
 * One setting as written, and where.
 *
 * **When to use**
 *
 * Use in a message read away from the root manifest, such as an error.
 *
 * @category formatting
 * @since 1.0.0
 */
export const asWrittenInRoot = (key: keyof Settings, value?: string): string =>
  `${asWritten(key, value)} in the root package.json`;
