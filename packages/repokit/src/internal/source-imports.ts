/**
 * The `imports` entry every package carries, so its own tests reach any module
 * in `src/`, internal ones included, as `#src/<path>`. A package's `imports`
 * apply only to its own files, so the `exports` map still decides what other
 * packages reach; public packages publish the field empty.
 */
import type { Schema } from "effect";
import { isObject } from "./json.ts";

/** @internal */
export const SOURCE_PATTERN = "#src/*";

/** @internal */
export const SOURCE_TARGET = "./src/*.ts";

/**
 * A manifest with `#src/*` in its `imports`, keeping every other key where it
 * was, and `imports` right after `exports` when it is new. A member without
 * `exports`, such as a folder of docs, has no modules to reach and is left
 * alone.
 *
 * @internal
 */
export const withSourceImports = (json: Schema.JsonObject): Schema.JsonObject => {
  const current = json["imports"];
  if (!("exports" in json) || (isObject(current) && current[SOURCE_PATTERN] === SOURCE_TARGET)) {
    return json;
  }
  const imports = { ...(isObject(current) ? current : {}), [SOURCE_PATTERN]: SOURCE_TARGET };
  if ("imports" in json) {
    return { ...json, imports };
  }
  return Object.fromEntries(
    Object.entries(json).flatMap(([key, value]) =>
      key === "exports"
        ? [
            [key, value],
            ["imports", imports],
          ]
        : [[key, value]],
    ),
  );
};
