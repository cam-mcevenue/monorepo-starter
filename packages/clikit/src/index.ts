/**
 * CliKit, the base a command-line tool is built on: how a run starts, prints,
 * prompts and fails, whatever its commands do. Each module is also importable
 * on its own, as `@camocado/clikit/<Module>`.
 *
 * @since 1.0.0
 */

/**
 * The run mode flags, the services every CliKit CLI has, and the layer that
 * provides them.
 *
 * @since 1.0.0
 */
export * as CliKit from "./CliKit.ts";

/**
 * CliKit's own errors, which Effect's `Command.run` prints like its own.
 *
 * @since 1.0.0
 */
export * as CliKitError from "./CliKitError.ts";

/**
 * Asking the person running the CLI for a value, or failing with the command
 * to run instead when nobody can answer.
 *
 * @since 1.0.0
 */
export * as Interaction from "./Interaction.ts";

/**
 * Printing a command's Result, as JSON under `--json` and as text otherwise.
 *
 * @since 1.0.0
 */
export * as Output from "./Output.ts";

/**
 * Styling Result text by meaning, coloured only when the terminal can show it.
 *
 * @since 1.0.0
 */
export * as Style from "./Style.ts";
