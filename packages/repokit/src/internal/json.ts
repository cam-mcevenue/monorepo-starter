import type { Schema } from "effect";

/** @internal */
export const isObject = (value: Schema.Json | undefined): value is Schema.JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Writes a JSON value as a manifest file is written: two-space indents and a
 * final newline.
 *
 * @internal
 */
export const serialize = (value: Schema.Json) => `${JSON.stringify(value, null, 2)}\n`;
