/**
 * One change to files, as a command's Result reports it.
 *
 * @since 1.0.0
 */
import { Schema } from "effect";

/**
 * One change to files, as a Result reports it: a copy, a file created or
 * updated, or a removal. Paths are absolute; contents are left out.
 *
 * **Details**
 *
 * A tagged union, so `Change.match` and `Change.guards` cover every case. A
 * write is `Update` when the file was there before the command, and `Create`
 * otherwise, inside a copy too.
 *
 * **Example** (Describing a change)
 *
 * ```ts
 * import * as Change from "@camocado/clikit/Change"
 *
 * const describe = Change.Change.match({
 *   Copy: (change) => `copy ${change.from} to ${change.to}`,
 *   Create: (change) => `create ${change.path}`,
 *   Update: (change) => `update ${change.path}`,
 *   Remove: (change) => `remove ${change.path}`
 * })
 * ```
 *
 * @category schemas
 * @since 1.0.0
 */
export const Change = Schema.Union([
  Schema.TaggedStruct("Copy", {
    /** The file or directory copied, absolute. */
    from: Schema.String,
    /** Where it is copied to, absolute. */
    to: Schema.String,
  }),
  Schema.TaggedStruct("Create", {
    /** The file created, absolute. */
    path: Schema.String,
  }),
  Schema.TaggedStruct("Update", {
    /** The file written over, absolute. */
    path: Schema.String,
  }),
  Schema.TaggedStruct("Remove", {
    /** The file or directory removed, absolute. */
    path: Schema.String,
  }),
]).pipe(Schema.toTaggedUnion("_tag"));
/**
 * One change to files, as a Result reports it.
 *
 * @category models
 * @since 1.0.0
 */
export type Change = typeof Change.Type;
