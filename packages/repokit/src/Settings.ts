import { Schema } from "effect";
import * as Message from "@camocado/clikit/Message";
import { type JsonObject, isObject } from "./internal/json.ts";

/**
 * A Repo's settings for repokit: the `"repokit"` block of the root
 * `package.json`, which npm and pnpm ignore. This module owns what the
 * settings are: the key, their shape, their defaults, how a recorded value
 * merges into the block, and how messages name them. When they are read and
 * written belongs to the rest of the pipeline: `Manifest` decodes the block
 * with the root manifest, `Snapshot.settingsOf` hands it out, and the planner
 * records values as plan steps, so `--dry-run` and `apply` cover them too.
 *
 * - `privateScope`: the scope private packages are named under, `@repo`
 *   when unset.
 * - `publicScope`: the scope public packages publish under, recorded the
 *   first time one is given or asked for.
 * - `protectedPackages`: `packages/<name>` directories `pkg rm` refuses
 *   whatever depends on them. Only ever set by hand.
 */

/** The root manifest's key the settings live under. */
export const KEY = "repokit";

/** An npm scope, `@` included. */
export const Scope = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^@[a-z0-9][a-z0-9._~-]*$/)),
  Schema.brand("Scope"),
);
export type Scope = typeof Scope.Type;

/** The private scope of a Repo whose settings name none. */
export const DEFAULT_PRIVATE_SCOPE = Scope.make("@repo");

/**
 * The decoded block. A Struct, so unknown keys are dropped from this view
 * and stay in the file; a value of the wrong shape fails the manifest.
 */
export const Settings = Schema.Struct({
  privateScope: Schema.optional(Scope),
  publicScope: Schema.optional(Scope),
  protectedPackages: Schema.optional(Schema.Array(Schema.String)),
});
export interface Settings extends Schema.Schema.Type<typeof Settings> {}

/** No settings at all: what a Repo without the block has. */
export const empty: Settings = {};

/** The scope private packages are named under. */
export const privateScope = (settings: Settings): Scope =>
  settings.privateScope ?? DEFAULT_PRIVATE_SCOPE;

/** The scope public packages publish under, when one is set. */
export const publicScope = (settings: Settings): Scope | undefined => settings.publicScope;

/** Whether `pkg rm` refuses `packages/<name>` whatever depends on it. */
export const isProtected = (settings: Settings, name: string): boolean =>
  settings.protectedPackages?.includes(name) ?? false;

/** The settings a command records when it uses one that is unset. */
export interface Recorded {
  readonly privateScope?: Scope;
  readonly publicScope?: Scope;
}

/**
 * The root manifest's exact contents with `recorded` added to the block,
 * creating it when missing. Every other key, in the block and around it,
 * is kept where it was.
 */
export const record = (root: JsonObject, recorded: Recorded): JsonObject => {
  const current = root[KEY];
  const block: JsonObject = isObject(current) ? current : {};
  return { ...root, [KEY]: { ...block, ...recorded } };
};

/** One setting as it reads in the root manifest: `"repokit": { "publicScope": "@acme" }`. */
export const asWritten = (key: keyof Settings, value?: string): Message.Message => {
  const shown = value === undefined ? `"${key}"` : `"${key}": ${JSON.stringify(value)}`;
  return Message.msg`${Message.code(`"${KEY}": { ${shown} }`)}`;
};

/** One setting as written, and where: for a message read away from the root manifest. */
export const asWrittenInRoot = (key: keyof Settings, value?: string): Message.Message =>
  Message.msg`${asWritten(key, value)} in the root ${Message.code("package.json")}`;
