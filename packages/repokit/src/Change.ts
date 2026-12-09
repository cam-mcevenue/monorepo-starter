import { Schema } from "effect";

/**
 * A plan's steps and findings as results and errors report them: paths
 * absolute, file contents left out. Its own module so both the error module
 * and the result contract can use it without importing each other.
 */

export const Change = Schema.Union([
  Schema.TaggedStruct("Copy", { from: Schema.String, to: Schema.String }),
  Schema.TaggedStruct("Remove", { path: Schema.String }),
  Schema.TaggedStruct("Write", { path: Schema.String }),
]).pipe(Schema.toTaggedUnion("_tag"));
export type Change = typeof Change.Type;

export const Finding = Schema.Struct({
  /** The file the finding is about, absolute. */
  path: Schema.String,
  /** Plain text, saying what to do about it. */
  problem: Schema.String,
  /** `pkg sync` repairs it; otherwise it needs a decision made by hand. */
  fixable: Schema.Boolean,
});
export interface Finding extends Schema.Schema.Type<typeof Finding> {}
