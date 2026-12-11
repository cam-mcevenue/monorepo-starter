/**
 * How a CLI's questions stand apart from what's around them, set once for the
 * whole CLI.
 *
 * Every question gets `questionSpacing` blank lines before it, or before its
 * intro when it has one. Once a run has asked anything, `resultSeparator`
 * follows the last answer, before the Result or the error, so what the person
 * answered reads apart from what the command did. Both go to stderr: stdout
 * carries only the Result. A run that asks nothing prints neither.
 *
 * A CLI that sets nothing gets `defaults`: one blank line, and `---`. Set it
 * as Effect's own `CliConfig` is set, by providing `layer` to the program
 * `Command.run` returns.
 *
 * @since 1.0.0
 */
import { Context, Layer, Option } from "effect";

/**
 * The shape of `Spacing`.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Blank lines before each question, or before its intro; none when less than 1. */
  readonly questionSpacing: number;
  /** The line after the last answer, before the Result or the error; none when `Option.none()`. */
  readonly resultSeparator: Option.Option<string>;
}

/**
 * The spacing a CLI sets nothing gets: one blank line before each question,
 * and `---` after the last answer.
 *
 * @category constants
 * @since 1.0.0
 */
export const defaults: Service = {
  questionSpacing: 1,
  resultSeparator: Option.some("---"),
};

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
 * **Example** (No separator)
 *
 * ```ts
 * import { Option } from "effect"
 * import * as Spacing from "@camocado/clikit/Spacing"
 *
 * Spacing.make({ resultSeparator: Option.none() }).questionSpacing // => 1
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = (options?: Partial<Service>): Service => ({ ...defaults, ...options });

/**
 * Sets the CLI's spacing: `defaults`, with the settings given in their place.
 *
 * **Example** (Two blank lines, and `===` after the answers)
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
 *   Effect.provide(Spacing.layer({ questionSpacing: 2, resultSeparator: Option.some("===") }))
 * )
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (options?: Partial<Service>): Layer.Layer<never> =>
  Layer.succeed(Spacing, make(options));
