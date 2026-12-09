/**
 * A plan's steps and findings as Results and errors report them: paths absolute,
 * file contents left out.
 *
 * @since 1.0.0
 */
import { Schema } from "effect";

/**
 * One step of a plan: a copy, a removal or a write.
 *
 * **Details**
 *
 * A tagged union, so `Change.match` and `Change.guards` cover every step. A
 * write names only its path: the contents stay in the plan.
 *
 * **Example** (Reporting a step)
 *
 * ```ts
 * import * as Change from "@camocado/repokit/Change"
 *
 * const describe = Change.Change.match({
 *   Copy: (step) => `copy ${step.from} to ${step.to}`,
 *   Remove: (step) => `remove ${step.path}`,
 *   Write: (step) => `write ${step.path}`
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
  Schema.TaggedStruct("Remove", {
    /** The file or directory removed, absolute. */
    path: Schema.String,
  }),
  Schema.TaggedStruct("Write", {
    /** The file written, absolute. */
    path: Schema.String,
  }),
]).pipe(Schema.toTaggedUnion("_tag"));
/**
 * One step of a plan: a copy, a removal or a write.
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
