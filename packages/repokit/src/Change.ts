/**
 * A plan's steps and findings as Results and errors report them: paths absolute,
 * file contents left out.
 *
 * @since 1.0.0
 */
import { Schema } from "effect";

/**
 * One step of a plan: a copy, a file created or updated, or a removal.
 *
 * **Details**
 *
 * A tagged union, so `Change.match` and `Change.guards` cover every step. A
 * created or updated file names only its path: the contents stay in the plan.
 * A file is updated when the Repo had it before the command, and created
 * otherwise, inside a copy too.
 *
 * **Example** (Reporting a step)
 *
 * ```ts
 * import * as Change from "@camocado/repokit/Change"
 *
 * const describe = Change.Change.match({
 *   Copy: (step) => `copy ${step.from} to ${step.to}`,
 *   Create: (step) => `create ${step.path}`,
 *   Update: (step) => `update ${step.path}`,
 *   Remove: (step) => `remove ${step.path}`
 * })
 * ```
 *
 * @category schemas
 * @since 1.0.0
 */
export const Change = Schema.Union([
  Schema.TaggedStruct("Copy", {
    /** The file copied, absolute. */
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
 * One step of a plan: a copy, a file created or updated, or a removal.
 *
 * @category models
 * @since 1.0.0
 */
export type Change = typeof Change.Type;

/**
 * Something `pkg sync` found out of place in the Repo.
 *
 * **Details**
 *
 * A fixable finding is one `pkg sync` repairs. Any other needs a decision made
 * by hand, which `problem` describes.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Finding = Schema.Struct({
  /** The file the finding is about, absolute. */
  path: Schema.String,
  /** Plain text, saying what to do about it. */
  problem: Schema.String,
  /** `pkg sync` repairs it; otherwise it needs a decision made by hand. */
  fixable: Schema.Boolean,
});
/**
 * Something `pkg sync` found out of place in the Repo.
 *
 * @category models
 * @since 1.0.0
 */
export interface Finding extends Schema.Schema.Type<typeof Finding> {}
