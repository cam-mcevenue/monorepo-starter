/**
 * Reading and writing `package.json`.
 *
 * A manifest is kept twice: its exact contents as JSON, which is what gets
 * written back, so keys repokit doesn't know survive in their order, and the
 * fields repokit reads, decoded from those contents.
 *
 * @since 1.0.0
 */
import { Effect, Schema } from "effect";
import * as RepoError from "./RepoError.ts";
import * as Settings from "./Settings.ts";

const Dependencies = Schema.optional(Schema.Record(Schema.String, Schema.String));

/**
 * A field of `package.json` that lists dependencies.
 *
 * @category schemas
 * @since 1.0.0
 */
export const DependencyField = Schema.Literals([
  "dependencies",
  "peerDependencies",
  "devDependencies",
  "optionalDependencies",
]);
/**
 * A field of `package.json` that lists dependencies.
 *
 * @category models
 * @since 1.0.0
 */
export type DependencyField = typeof DependencyField.Type;

/**
 * The fields of `package.json` repokit reads.
 *
 * **Details**
 *
 * A Struct, so unknown keys are dropped from this view and stay in the JSON. A
 * known field of the wrong shape fails the decode.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Manifest = Schema.Struct({
  /** The package's name, scope included. */
  name: Schema.optional(Schema.String),
  /** `true` for a package that is never published. */
  private: Schema.optional(Schema.Boolean),
  /** Dependencies the package needs at run time. */
  dependencies: Dependencies,
  /** Dependencies the package's consumer provides. */
  peerDependencies: Dependencies,
  /** Dependencies only the package's own tests and tools need. */
  devDependencies: Dependencies,
  /** Dependencies the package runs without, when they fail to install. */
  optionalDependencies: Dependencies,
  /** The fields npm replaces when it publishes, such as `exports` mapped to `dist`. */
  publishConfig: Schema.optional(Schema.JsonObject),
  /** The Repo's settings for repokit, on the root manifest; npm and pnpm ignore them. */
  [Settings.KEY]: Schema.optional(Settings.Settings),
});
/**
 * The fields of `package.json` repokit reads.
 *
 * @category models
 * @since 1.0.0
 */
export interface Manifest extends Schema.Schema.Type<typeof Manifest> {}

/**
 * A JSON object, as manifests are read and written.
 *
 * @category models
 * @since 1.0.0
 */
export type JsonObject = Schema.JsonObject;

/**
 * A manifest as both its exact contents and the fields repokit reads.
 *
 * @category models
 * @since 1.0.0
 */
export interface Decoded {
  /** The exact contents, which is what gets written back. */
  readonly json: JsonObject;
  /** The fields repokit reads, decoded from `json`. */
  readonly manifest: Manifest;
}

/**
 * Decodes a manifest already parsed, such as one built in a test or by a merge.
 *
 * **Details**
 *
 * Fails with `RepoError.InvalidManifest`, naming `path`, when a known field has
 * the wrong shape.
 *
 * @category decoding
 * @since 1.0.0
 */
export const decodeJson = (
  json: JsonObject,
  path: string,
): Effect.Effect<Decoded, RepoError.InvalidManifest> =>
  Schema.decodeEffect(Manifest)(json).pipe(
    Effect.map((manifest) => ({ json, manifest })),
    Effect.mapError((error) => new RepoError.InvalidManifest({ path, issue: error.message })),
  );

/**
 * Decodes `package.json` text.
 *
 * **Details**
 *
 * Fails with `RepoError.InvalidManifest`, naming `path`, on text that isn't a
 * JSON object, or a known field of the wrong shape.
 *
 * **Example** (Reading a manifest)
 *
 * ```ts
 * import * as Manifest from "@camocado/repokit/Manifest"
 *
 * const decoded = Manifest.decodeText(`{ "name": "@repo/widget", "private": true }`, "package.json")
 * // succeeds with { json: { name: "@repo/widget", private: true }, manifest: { name: "@repo/widget", private: true } }
 * ```
 *
 * @category decoding
 * @since 1.0.0
 */
export const decodeText = (
  text: string,
  path: string,
): Effect.Effect<Decoded, RepoError.InvalidManifest> =>
  Schema.decodeEffect(Schema.fromJsonString(Schema.JsonObject))(text).pipe(
    Effect.mapError((error) => new RepoError.InvalidManifest({ path, issue: error.message })),
    Effect.flatMap((json) => decodeJson(json, path)),
  );
