/**
 * A command's `--dry-run` flag and the run's dry-run mode.
 *
 * @since 1.0.0
 */
import { Context } from "effect";
import { Command, Flag } from "effect/cli";

/**
 * Whether the current run previews its changes.
 *
 * **Details**
 *
 * `provide` supplies it from a command's `--dry-run` flag, and `Check.provide`
 * from `--fix`. A command with no
 * dry run that calls code reading it provides it as `false`.
 *
 * @category services
 * @since 1.0.0
 */
export class DryRun extends Context.Service<DryRun, boolean>()("@camocado/clikit/DryRun") {}

/**
 * The `--dry-run` flag to declare as `dryRun` in a command's config.
 *
 * @category constants
 * @since 1.0.0
 */
export const flag = Flag.Boolean("dry-run").pipe(
  Flag.withDescription("Print what would change, and change nothing"),
  Flag.withDefault(false),
);

/**
 * Provides `DryRun` to the command handler from its parsed `dryRun` flag.
 *
 * **Example** (Previewing an update)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Command } from "effect/cli"
 * import * as DryRun from "@camocado/clikit/DryRun"
 *
 * declare const preview: Effect.Effect<void>
 * declare const update: Effect.Effect<void>
 *
 * const sync = Command.make("sync", { dryRun: DryRun.flag }, () =>
 *   Effect.flatMap(DryRun.DryRun, (dryRun) => dryRun ? preview : update)
 * ).pipe(DryRun.provide)
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const provide = <
  Name extends string,
  Input extends { readonly dryRun: boolean },
  ContextInput,
  E,
  R,
>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
) => Command.provideSync(command, DryRun, (input) => input.dryRun);
