/**
 * What a check finds out of place, and the service a command reports to.
 *
 * A command reports only what needs a decision. What it can fix itself it
 * holds in the Draft instead, and `Check.failOnFindings` lists each held change as
 * a fixable Finding, so the list and what `--fix` writes can't disagree.
 *
 * @since 1.0.0
 */
import { Context, Effect, Ref, Schema } from "effect";

/**
 * Something a check found out of place.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Finding = Schema.Struct({
  /**
   * Where it is, as a person reads it in brackets: a file, a file with its
   * line and column, a package. A path is absolute, and prints relative to
   * `CliKit.Root`.
   */
  location: Schema.String,
  /**
   * Plain text: what's wrong, and for one that needs a decision, what to do
   * about it. Later lines print indented under the first.
   */
  problem: Schema.String,
  /** Whether the command's `--fix` fixes it; otherwise it needs a decision. */
  fixable: Schema.Boolean,
});
/**
 * Something a check found out of place.
 *
 * @category models
 * @since 1.0.0
 */
export interface Finding extends Schema.Schema.Type<typeof Finding> {}

/**
 * The shape of the `Findings` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Reports a Finding that needs a decision. */
  readonly report: (finding: Omit<Finding, "fixable">) => Effect.Effect<void>;
  /** Every Finding reported so far, in order. */
  readonly reported: Effect.Effect<ReadonlyArray<Finding>>;
}

/**
 * The run's Findings that need a decision.
 *
 * **Details**
 *
 * `Check.failOnFindings` provides it to a command's handler, so one that
 * reports a Finding nothing would print doesn't compile.
 *
 * **Example** (Reporting a Finding)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as Findings from "@camocado/clikit/Findings"
 *
 * const noOwner = Effect.flatMap(Findings.Findings, (findings) =>
 *   findings.report({ location: "/repo/owners.txt", problem: "has no owner; name one" })
 * )
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Findings extends Context.Service<Findings, Service>()("@camocado/clikit/Findings") {}

/**
 * A `Findings` with nothing reported yet.
 *
 * **When to use**
 *
 * Use to run code that reports outside a checking command, and read what it
 * reported. A command gets its own from `Check.failOnFindings`.
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = Effect.gen(function* () {
  const reported = yield* Ref.make<ReadonlyArray<Finding>>([]);
  return Findings.of({
    report: ({ location, problem }) =>
      Ref.update(reported, (all) => [...all, { location, problem, fixable: false }]),
    reported: Ref.get(reported),
  });
});
