/**
 * How a CLI's questions stand apart from what's around them, set once for the
 * whole CLI.
 *
 * A run's questions form one block: `questionTopPadding` blank lines before
 * the first question, or before its intro when it has one, and `questionGap`
 * before each later one. Once a run has asked anything, the block closes
 * after the last answer, before the Result or the error, with
 * `questionBottomPadding` blank lines, then `resultSeparator`, then
 * `resultSeparatorBottomPadding` blank lines, so what the person answered
 * reads apart from what the command did. All of it goes to stderr: stdout
 * carries only the Result. A run that asks nothing prints none of it.
 *
 * ```text
 *                          questionTopPadding (1)
 * ✔ Name? … ada
 *                          questionGap (0)
 * ✔ Colour? … red
 *                          questionBottomPadding (0)
 * ---                      resultSeparator ("---")
 *                          resultSeparatorBottomPadding (0)
 * ada red                  the Result
 * ```
 *
 * A CLI that sets nothing gets `defaults`, the numbers above. Set it as
 * Effect's own `CliConfig` is set, by providing `layer` to the program
 * `Command.run` returns.
 *
 * @since 1.0.0
 */
import { Context, Layer, Option, Schema } from "effect";

/**
 * The settings `Spacing` holds. Each padding and gap is a count of blank
 * lines, 0 or a whole number above it.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Service = Schema.Struct({
  /** Blank lines before the run's first question, or its intro. */
  questionTopPadding: Schema.Natural,
  /** Blank lines before each later question, or its intro. */
  questionGap: Schema.Natural,
  /** Blank lines after the last answer. */
  questionBottomPadding: Schema.Natural,
  /** The line after `questionBottomPadding`, or `Option.none()` for none. */
  resultSeparator: Schema.Option(Schema.String),
  /** Blank lines after `resultSeparator`, before the Result or the error; none without a separator. */
  resultSeparatorBottomPadding: Schema.Natural,
});

/**
 * The shape of `Spacing`.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service extends Schema.Schema.Type<typeof Service> {}

/**
 * The spacing a CLI sets nothing gets: one blank line before the first
 * question, none between questions, and `---` directly after the last answer.
 *
 * @category constants
 * @since 1.0.0
 */
export const defaults: Service = Service.make({
  questionTopPadding: 1,
  questionGap: 0,
  questionBottomPadding: 0,
  resultSeparator: Option.some("---"),
  resultSeparatorBottomPadding: 0,
});

/**
 * The spacing of this CLI's questions, `defaults` unless the CLI provides its
 * own.
 *
 * **When to use**
 *
 * Provide `layer` to change it. CliKit reads it as it asks; a command never
 * does.
 *
 * @category references
 * @since 1.0.0
 */
export class Spacing extends Context.Reference<Service>("@camocado/clikit/Spacing", {
  defaultValue: () => defaults,
}) {}

/**
 * Builds a spacing from `defaults`, with the settings given in their place.
 *
 * **Gotchas**
 *
 * Throws when a padding or gap isn't 0 or a whole number above it: a setting
 * written wrong is a mistake in the CLI, found as it starts.
 *
 * **Example** (No separator)
 *
 * ```ts
 * import { Option } from "effect"
 * import * as Spacing from "@camocado/clikit/Spacing"
 *
 * Spacing.make({ resultSeparator: Option.none() }).questionTopPadding // => 1
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = (options?: Partial<Service>): Service =>
  Service.make({ ...defaults, ...options });

/**
 * Sets the CLI's spacing: `defaults`, with the settings given in their place.
 *
 * **Gotchas**
 *
 * A padding or gap that isn't 0 or a whole number above it fails building the
 * layer, as a defect: the run exits 1 before any command runs.
 *
 * **Example** (A blank line between questions, and `===` after them)
 *
 * ```ts
 * import { Effect, Option } from "effect"
 * import { Command } from "effect/cli"
 * import * as CliKit from "@camocado/clikit/CliKit"
 * import * as Spacing from "@camocado/clikit/Spacing"
 *
 * declare const cli: Command.Command<"tool", {}, {}, never, never>
 *
 * const program = Command.run(CliKit.withRunMode(cli), { version: "1.0.0" }).pipe(
 *   Effect.provide(CliKit.layer({ invocation: "tool" })),
 *   Effect.provide(Spacing.layer({ questionGap: 1, resultSeparator: Option.some("===") }))
 * )
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (options?: Partial<Service>): Layer.Layer<never> =>
  Layer.sync(Spacing, () => make(options));
