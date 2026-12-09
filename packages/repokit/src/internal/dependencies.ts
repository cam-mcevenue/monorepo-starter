import type * as Manifest from "../Manifest.ts";

/**
 * A manifest field that lists dependencies.
 *
 * @internal
 */
export type DependencyField = "dependencies" | "peerDependencies" | "devDependencies";

/**
 * The fields whose `workspace:` entries the build needs: devDependencies only
 * reach tests.
 *
 * @internal
 */
export const BUILD_DEPENDENCY_FIELDS: ReadonlyArray<DependencyField> = [
  "dependencies",
  "peerDependencies",
];

/**
 * Every field that lists dependencies.
 *
 * @internal
 */
export const ALL_DEPENDENCY_FIELDS: ReadonlyArray<DependencyField> = [
  "dependencies",
  "peerDependencies",
  "devDependencies",
];

/**
 * The names of the dependencies a manifest lists in `fields`.
 *
 * @internal
 */
export const dependencyNames = (
  manifest: Manifest.Manifest,
  fields: ReadonlyArray<DependencyField>,
) => fields.flatMap((field) => Object.keys(manifest[field] ?? {}));
