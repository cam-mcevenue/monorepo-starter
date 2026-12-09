import type { Schema } from "effect";

export type JsonObject = Schema.JsonObject;

export const isObject = (value: Schema.Json | undefined): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);
