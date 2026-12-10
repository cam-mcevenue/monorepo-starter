import type { Schema } from "effect";
import * as Settings from "../Settings.ts";
import { isObject } from "./json.ts";

/**
 * No settings at all: what a Repo without the block has.
 *
 * @internal
 */
export const empty: Settings.Settings = {};

/**
 * The scope private packages are named under.
 *
 * @internal
 */
export const privateScope = (settings: Settings.Settings): Settings.Scope =>
  settings.privateScope ?? Settings.DEFAULT_PRIVATE_SCOPE;

/**
 * The scope public packages publish under, when one is set.
 *
 * @internal
 */
export const publicScope = (settings: Settings.Settings): Settings.Scope | undefined =>
  settings.publicScope;

/**
 * The package names `pkg rm` refuses, as the settings list them.
 *
 * @internal
 */
export const protectedPackages = (settings: Settings.Settings): ReadonlyArray<string> =>
  settings.protectedPackages ?? [];

/**
 * Checks whether `pkg rm` refuses the package named `packageName`, whatever
 * depends on it.
 *
 * @internal
 */
export const isProtected = (settings: Settings.Settings, packageName: string): boolean =>
  protectedPackages(settings).includes(packageName);

/**
 * Returns the root manifest's exact contents with `protectedPackages` set to
 * `names`, sorted, or without the key when `names` is empty. The key stays
 * where it was, or comes last in the block when it is new, and every other
 * key, in the block and around it, is kept where it was.
 *
 * @internal
 */
export const withProtectedPackages = (
  root: Schema.JsonObject,
  names: ReadonlyArray<string>,
): Schema.JsonObject => {
  const current = root[Settings.KEY];
  const block: Schema.JsonObject = isObject(current) ? current : {};
  const sorted = [...new Set(names)].sort();
  if (sorted.length > 0) {
    // Spreading keeps an existing key in its place while its value changes.
    return { ...root, [Settings.KEY]: { ...block, protectedPackages: sorted } };
  }
  const { protectedPackages: _removed, ...rest } = block;
  return { ...root, [Settings.KEY]: rest };
};

/**
 * The settings a command records when it uses one that is unset.
 *
 * @internal
 */
export interface Recorded {
  /** The private scope the command used. */
  readonly privateScope?: Settings.Scope;
  /** The public scope the command used. */
  readonly publicScope?: Settings.Scope;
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
 * @internal
 */
export const record = (root: Schema.JsonObject, recorded: Recorded): Schema.JsonObject => {
  const current = root[Settings.KEY];
  const block: Schema.JsonObject = isObject(current) ? current : {};
  return { ...root, [Settings.KEY]: { ...block, ...recorded } };
};

/**
 * One setting as it reads in the root manifest.
 *
 * **When to use**
 *
 * Use in a message that tells a person which setting to change.
 *
 * @internal
 */
export const asWritten = (key: keyof Settings.Settings, value?: string): string => {
  const shown = value === undefined ? `"${key}"` : `"${key}": ${JSON.stringify(value)}`;
  return `"${Settings.KEY}": { ${shown} }`;
};

/**
 * One setting as written, and where.
 *
 * **When to use**
 *
 * Use in a message read away from the root manifest, such as an error.
 *
 * @internal
 */
export const asWrittenInRoot = (key: keyof Settings.Settings, value?: string): string =>
  `${asWritten(key, value)} in the root package.json`;
