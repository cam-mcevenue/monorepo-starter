import type { Schema } from "effect";
import { isObject } from "./json.ts";

/** @internal */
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

/** @internal */
const MANIFEST_EXPORT = "./package.json";

/** @internal */
const withManifestExport = (exports: Schema.Json | undefined): Schema.JsonObject => {
  const map: Schema.JsonObject = isObject(exports) ? exports : {};
  return MANIFEST_EXPORT in map ? map : { [MANIFEST_EXPORT]: MANIFEST_EXPORT, ...map };
};

/** @internal */
const mergeFragment = (
  target: Schema.JsonObject,
  fragment: Schema.JsonObject,
  atRoot: boolean,
): Schema.JsonObject => {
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
 * @internal
 */
export const withPublishFields = (
  json: Schema.JsonObject,
  fragment: Schema.JsonObject,
): Schema.JsonObject => {
  const merged = mergeFragment(json, fragment, true);
  const exports = withManifestExport(merged["exports"]);
  const bin = merged["bin"];
  const existing = merged["publishConfig"];
  const derived: Schema.JsonObject = {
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
