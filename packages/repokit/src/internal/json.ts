import type { Schema } from "effect";

/**
 * A JSON object, as manifests and the settings block are read and written.
 * Shared by `Manifest` and `Settings`, which can't import each other.
 */

/** `Schema.JsonObject`, restated: lint reads that name as the schema value and flags spreads. */
export interface JsonObject {
  readonly [key: string]: Schema.Json;
}

export const isObject = (value: Schema.Json | undefined): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);
