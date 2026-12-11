/**
 * A command's `--auto-confirm` flag and its confirmation question.
 *
 * @since 1.0.0
 */
import { Effect, Option } from "effect";
import { Flag, Param } from "effect/cli";
import * as Ask from "./Ask.ts";
import { DryRun } from "./DryRun.ts";
import { ReplaceWhenAsked } from "./internal/command-to-run.ts";

/**
 * The `--auto-confirm` flag to include in a command that confirms before acting.
 *
 * @category flags
 * @since 1.0.0
 */
export const flag = Flag.Boolean("auto-confirm").pipe(
  Flag.withDescription("Skip the confirmation prompt"),
  Flag.withDefault(false),
  Param.annotate(ReplaceWhenAsked, true),
  Ask.ifMissing,
);

/**
 * The chosen question and its options, answered by the command's `--auto-confirm` flag.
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
 * The command declares `flag` and passes its parsed value as `provided`.
 * When nobody can answer, fails with `MissingInput` naming `--auto-confirm`.
 *
 * **Example** (Confirming a removal)
 *
 * ```ts
 * import { Command } from "effect/cli"
 * import { Ask, Confirmation } from "@camocado/clikit"
 *
 * const remove = Command.make("rm", { autoConfirm: Confirmation.flag }, ({ autoConfirm }) =>
 *   Confirmation.confirm({ question: Ask.Confirm, provided: autoConfirm, message: "Remove it?" })
 * )
 * ```
 *
 * @category questions
 * @since 1.0.0
 */
export const confirm = Effect.fn("Confirmation.confirm")(function* <R = never>({
  question,
  ...options
}: ConfirmOptions<R>) {
  if (Option.contains(yield* Effect.serviceOption(DryRun), true)) {
    return true;
  }
  return yield* question({ ...options, param: flag });
});
