/**
 * A command's `--auto-confirm` flag and its confirmation question, which a dry
 * run skips.
 *
 * @since 1.0.0
 */
import { Effect } from "effect";
import { Flag, Param } from "effect/cli";
import * as Ask from "./Ask.ts";
import { DryRun } from "./DryRun.ts";
import { ReplaceWhenAsked } from "./internal/command-to-run.ts";

/**
 * The `--auto-confirm` flag to include in a command that confirms before acting.
 *
 * @category constants
 * @since 1.0.0
 */
export const flag = Flag.Boolean("auto-confirm").pipe(
  Flag.withDescription("Skip the confirmation prompt"),
  Flag.withDefault(false),
  Param.annotate(ReplaceWhenAsked, true),
  Ask.ifMissing,
);

/**
 * The chosen question and its options. The command's `--auto-confirm` flag
 * or a dry run answers it without asking.
 *
 * @category models
 * @since 1.0.0
 */
export interface ConfirmOptions<R = never> extends Pick<
  Ask.ConfirmOptions<R>,
  "provided" | "message" | "intro" | "theme"
> {
  /** The confirmation to ask, such as `Ask.Confirm`, `Ask.ConfirmToggle` or `Ask.ConfirmTyped`. */
  readonly question: typeof Ask.Confirm<R>;
}

/**
 * Returns `true` during a dry run or under `--auto-confirm`, and asks otherwise.
 *
 * **Details**
 *
 * The command declares `flag` and passes its parsed value as `provided`. It
 * requires `DryRun`: `DryRun.provide` supplies it from the command's
 * `--dry-run` flag, and a command with no dry run provides it as `false`.
 * When nobody can answer, fails with `MissingInput` naming `--auto-confirm`.
 *
 * **Example** (Confirming a removal)
 *
 * ```ts
 * import { Command } from "effect/cli"
 * import { Ask, Confirmation, DryRun } from "@camocado/clikit"
 *
 * const remove = Command.make(
 *   "rm",
 *   { autoConfirm: Confirmation.flag, dryRun: DryRun.flag },
 *   ({ autoConfirm }) =>
 *     Confirmation.confirm({ question: Ask.Confirm, provided: autoConfirm, message: "Remove it?" })
 * ).pipe(DryRun.provide)
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const confirm = Effect.fn("Confirmation.confirm")(function* <R = never>({
  question,
  ...options
}: ConfirmOptions<R>) {
  if (yield* DryRun) {
    return true;
  }
  return yield* question({ ...options, param: flag });
});
