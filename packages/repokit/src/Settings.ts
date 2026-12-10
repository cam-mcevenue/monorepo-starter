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
 *     "protectedPackages": ["@repo/release-check"]
 *   }
 * }
 * ```
 *
 * @since 1.0.0
 */
import { Schema } from "effect";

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
  /** The `package.json` names of the packages in `packages/` that `pkg rm` refuses, sorted. */
  protectedPackages: Schema.optional(Schema.Array(Schema.String)),
});
/**
 * The decoded settings block.
 *
 * @category models
 * @since 1.0.0
 */
export interface Settings extends Schema.Schema.Type<typeof Settings> {}
