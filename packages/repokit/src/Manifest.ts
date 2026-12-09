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
import * as Json from "./internal/json.ts";

const Dependencies = Schema.optional(Schema.Record(Schema.String, Schema.String));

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

/**
 * Checks whether a JSON value is an object, rather than an array, a string or
 * another kind of JSON value.
 *
 * **When to use**
 *
 * Use to branch on a manifest field that can take several shapes, such as
 * `exports`, which is a string or a map of conditions.
 *
 * @category guards
 * @since 1.0.0
 */
export const isObject: (value: Schema.Json | undefined) => value is JsonObject = Json.isObject;

/**
 * Writes a JSON value as a manifest file is written: two-space indents and a
 * final newline.
 *
 * @category encoding
 * @since 1.0.0
 */
export const serialize = (value: Schema.Json) => `${JSON.stringify(value, null, 2)}\n`;

/**
 * A manifest field that lists dependencies.
 *
 * @category models
 * @since 1.0.0
 */
export type DependencyField = "dependencies" | "peerDependencies" | "devDependencies";

/**
 * The fields whose `workspace:` entries the build needs: devDependencies only
 * reach tests.
 *
 * @category constants
 * @since 1.0.0
 */
export const BUILD_DEPENDENCY_FIELDS: ReadonlyArray<DependencyField> = [
  "dependencies",
  "peerDependencies",
];

/**
 * Every field that lists dependencies.
 *
 * @category constants
 * @since 1.0.0
 */
export const ALL_DEPENDENCY_FIELDS: ReadonlyArray<DependencyField> = [
  "dependencies",
  "peerDependencies",
  "devDependencies",
];

/**
 * The names of the dependencies a manifest lists in `fields`.
 *
 * **Example** (The names a build needs)
 *
 * ```ts
 * import * as Manifest from "@camocado/repokit/Manifest"
 *
 * declare const manifest: Manifest.Manifest
 *
 * const names = Manifest.dependencyNames(manifest, Manifest.BUILD_DEPENDENCY_FIELDS)
 * ```
 *
 * @category getters
 * @since 1.0.0
 */
export const dependencyNames = (manifest: Manifest, fields: ReadonlyArray<DependencyField>) =>
  fields.flatMap((field) => Object.keys(manifest[field] ?? {}));

const toPublished = (target: Schema.Json): Schema.Json => {
  if (typeof target === "string") {
    return target.replace(/^\.\/src\//, "./dist/").replace(/\.ts$/, ".js");
  }
  if (isObject(target)) {
    return Object.fromEntries(
      Object.entries(target).map(([key, value]) => [key, toPublished(value)]),
    );
  }
  return target;
};

const MANIFEST_EXPORT = "./package.json";

const withManifestExport = (exports: Schema.Json | undefined): JsonObject => {
  const map: JsonObject = isObject(exports) ? exports : {};
  return MANIFEST_EXPORT in map ? map : { [MANIFEST_EXPORT]: MANIFEST_EXPORT, ...map };
};

const mergeFragment = (target: JsonObject, fragment: JsonObject, atRoot: boolean): JsonObject => {
  const merged: Record<string, Schema.Json> = { ...target };
  for (const [key, value] of Object.entries(fragment)) {
    const existing = target[key];
    if (atRoot && key === "files" && Array.isArray(value)) {
      const current = Array.isArray(existing) ? existing : [];
      merged[key] = [...current, ...value.filter((entry) => !current.includes(entry))];
    } else if (isObject(value) && isObject(existing)) {
      merged[key] = mergeFragment(existing, value, false);
    } else {
      merged[key] = value;
    }
  }
  return merged;
};

/**
 * Adds everything a public manifest must carry.
 *
 * **Details**
 *
 * It merges in the fragment and maps `exports` and `bin` to `dist`. A
 * `publishConfig.bin` is derived, so it goes when `bin` does. Keys already in
 * `publishConfig` keep their place, so a manifest that is already in sync comes
 * back unchanged.
 *
 * @category combinators
 * @since 1.0.0
 */
export const withPublishFields = (json: JsonObject, fragment: JsonObject): JsonObject => {
  const merged = mergeFragment(json, fragment, true);
  const exports = withManifestExport(merged["exports"]);
  const bin = merged["bin"];
  const existing = merged["publishConfig"];
  const derived: JsonObject = {
    ...(isObject(existing) ? existing : {}),
    exports: toPublished(exports),
  };
  const { bin: _stale, ...withoutBin } = derived;
  return {
    ...merged,
    exports,
    publishConfig: bin === undefined ? withoutBin : { ...derived, bin: toPublished(bin) },
  };
};
