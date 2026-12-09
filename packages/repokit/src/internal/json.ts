import type { Schema } from "effect";

/** Lives here because Settings uses it and can't import Manifest, which imports Settings. */
export type JsonObject = Schema.JsonObject;

export const isObject = (value: Schema.Json | undefined): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);
