/**
 * CliKit, the base a command-line tool is built on: how a run starts, prints,
 * prompts and fails, whatever its commands do. Each module is also importable
 * on its own, as `@camocado/clikit/<Module>`.
 *
 * @since 1.0.0
 */

/**
 * Asking the person running the CLI for a value at one of Effect's prompts,
 * or failing with the command to run instead when nobody can answer.
 *
 * @since 1.0.0
 */
export * as Ask from "./Ask.ts";

/**
 * One change to files, as a command's Result reports it.
 *
 * @since 1.0.0
 */
export * as Change from "./Change.ts";

/**
 * A command that checks: the `--fix` flag, a dry run without it, and the
 * failure listing what was found.
 *
 * @since 1.0.0
 */
export * as Check from "./Check.ts";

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
 * The `--auto-confirm` flag and the helper for a command's chosen confirmation question.
 *
 * @since 1.0.0
 */
export * as Confirmation from "./Confirmation.ts";

/**
 * The Draft: the changes a command has made to files but not yet written,
 * committed or shown by a dry run, and printed as a Result. The contract
 * every Draft layer meets.
 *
 * @since 1.0.0
 */
export * as Draft from "./Draft.ts";

/**
 * The `--dry-run` flag and the dry-run mode available to a command's handler.
 *
 * @since 1.0.0
 */
export * as DryRun from "./DryRun.ts";

/**
 * What a check finds out of place, and the service a command reports to.
 *
 * @since 1.0.0
 */
export * as Findings from "./Findings.ts";

/**
 * A run's held changes, which every Draft layer shares: a layer supplies how
 * it reads and changes its files.
 *
 * @since 1.0.0
 */
export * as HeldChanges from "./HeldChanges.ts";

/**
 * Printing a command's Result, as JSON under `--json` and as text otherwise.
 *
 * @since 1.0.0
 */
export * as Output from "./Output.ts";

/**
 * How a CLI's questions stand apart from what's around them: blank lines
 * before each question, and a separator after the last answer.
 *
 * @since 1.0.0
 */
export * as Spacing from "./Spacing.ts";

/**
 * Styling Result text by meaning, coloured only when the terminal can show it.
 *
 * @since 1.0.0
 */
export * as Style from "./Style.ts";

/**
 * Running an Effect child process while keeping stdout for the CLI's Result.
 *
 * @since 1.0.0
 */
export * as Subprocess from "./Subprocess.ts";
