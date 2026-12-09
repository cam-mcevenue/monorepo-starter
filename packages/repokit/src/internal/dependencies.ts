import { Schema } from "effect";
import type * as Manifest from "../Manifest.ts";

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
export const ALL_DEPENDENCY_FIELDS = [
  "dependencies",
  "peerDependencies",
  "devDependencies",
  "optionalDependencies",
] as const;

/**
 * A manifest field that lists dependencies.
 *
 * @internal
 */
export const DependencyField = Schema.Literals(ALL_DEPENDENCY_FIELDS);
/** @internal */
export type DependencyField = typeof DependencyField.Type;

/**
 * The names of the dependencies a manifest lists in `fields`.
 *
 * @internal
 */
export const dependencyNames = (
  manifest: Manifest.Manifest,
  fields: ReadonlyArray<DependencyField>,
) => fields.flatMap((field) => Object.keys(manifest[field] ?? {}));

/**
 * The entries a manifest resolves inside the Repo: every one, in any field,
 * whose specifier uses the `workspace:` protocol.
 *
 * @internal
 */
export const workspaceEntries = (
  manifest: Manifest.Manifest,
): ReadonlyArray<{
  readonly field: DependencyField;
  readonly name: string;
  readonly specifier: string;
}> =>
  ALL_DEPENDENCY_FIELDS.flatMap((field) =>
    Object.entries(manifest[field] ?? {}).flatMap(([name, specifier]) =>
      specifier.startsWith("workspace:") ? [{ field, name, specifier }] : [],
    ),
  );
