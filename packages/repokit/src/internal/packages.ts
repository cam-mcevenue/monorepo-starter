import { Effect, Path } from "effect";
import type * as Snapshot from "../Snapshot.ts";
import * as Settings from "../Settings.ts";
import * as SettingsBlock from "./settings-block.ts";

/**
 * The directory under the root that packages live in.
 *
 * @internal
 */
export const PACKAGES_DIR = "packages";

/**
 * The directory under the root that apps live in.
 *
 * @internal
 */
export const APPS_DIR = "apps";

/**
 * A member's `package.json`, joined with the platform's `path` service.
 *
 * @internal
 */
export const manifestPath = (options: {
  readonly path: Path.Path;
  readonly member: Snapshot.Member;
}) => options.path.join(options.member.dir, "package.json");

/**
 * Checks whether a member's manifest marks it `private`.
 *
 * @internal
 */
export const isPrivate = (member: Snapshot.Member) => member.manifest.private === true;

/**
 * The Repo's settings, from the root manifest, or `SettingsBlock.empty` when it has
 * no block.
 *
 * @internal
 */
export const settingsOf = (snapshot: Snapshot.Snapshot): Settings.Settings =>
  snapshot.members.find((member) => member.kind === "root")?.manifest[Settings.KEY] ??
  SettingsBlock.empty;

/** @internal */
const packagesWhere = Effect.fnUntraced(function* (
  snapshot: Snapshot.Snapshot,
  keep: (member: Snapshot.Member) => boolean,
) {
  const path = yield* Path.Path;
  const packagesDir = path.join(snapshot.root, PACKAGES_DIR);
  return snapshot.members
    .filter((m) => m.kind === "package" && path.dirname(m.dir) === packagesDir && keep(m))
    .map((m) => path.basename(m.dir))
    .sort();
});

/**
 * The names of the `packages/<name>` members that `pkg make-public` may
 * convert, sorted.
 *
 * @internal
 */
export const privatePackages = (snapshot: Snapshot.Snapshot) => packagesWhere(snapshot, isPrivate);

/**
 * The names of the `packages/<name>` members that `pkg rm` may delete, sorted:
 * every one the settings don't protect.
 *
 * @internal
 */
export const removablePackages = (snapshot: Snapshot.Snapshot) => {
  const settings = settingsOf(snapshot);
  return Effect.map(
    packagesWhere(snapshot, () => true),
    (names) => names.filter((name) => !SettingsBlock.isProtected(settings, name)),
  );
};
