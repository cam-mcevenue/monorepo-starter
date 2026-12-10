import { Effect } from "effect";
import { Argument, Command, Flag, Prompt } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Interaction from "@camocado/clikit/Interaction";

/** @internal */
export const nameArgument = Argument.String("name").pipe(
  Argument.withDescription(
    "The package's package.json name, scope included, e.g. @repo/widget (prompts when omitted)",
  ),
  Argument.optional,
  CliKit.prompted,
);

/** @internal */
export const namesArgument = Argument.String("name").pipe(
  Argument.withDescription(
    "Each package's package.json name, scope included, e.g. @repo/widget (prompts when omitted)",
  ),
  Argument.variadic(),
  CliKit.prompted,
);

/**
 * Skips a command's confirmation; asked for when nobody passed it and someone can answer.
 *
 * @internal
 */
export const yesFlag = Flag.Boolean("yes").pipe(
  Flag.withDescription("Skip the confirmation prompt"),
  Flag.withAlias("y"),
  Flag.withDefault(false),
  CliKit.prompted,
);

/**
 * Whether to go ahead with a change the operator confirms first: yes under
 * `--yes` or `--dry-run`, which changes nothing, and otherwise their answer
 * to `message`, no by default.
 *
 * @internal
 */
export const confirmed = Effect.fnUntraced(function* (options: {
  readonly yes: boolean;
  readonly dryRun: boolean;
  /** The question, such as `Delete @repo/widget (packages/widget)?`. */
  readonly message: string;
}) {
  if (options.yes || options.dryRun) {
    return true;
  }
  const interaction = yield* Interaction.Interaction;
  return yield* interaction.ask(Prompt.Confirm({ message: options.message, initial: false }), {
    flag: "--yes",
  });
});

/** @internal */
export const dryRunFlag = Flag.Boolean("dry-run").pipe(
  Flag.withDescription("Print what would change, and change nothing"),
  Flag.withDefault(false),
);

/** @internal */
export const installFlag = Flag.Boolean("install").pipe(
  Flag.withDescription(
    "Run `vp install` afterwards to relink the repo's packages (on by default; `--no-install` skips it)",
  ),
  Flag.withDefault(true),
);

/**
 * Asked for only when a package goes public in a repo with no scope, so not prompted.
 *
 * @internal
 */
export const publicScopeFlag = Flag.String("public-scope").pipe(
  Flag.withMetavar("scope"),
  Flag.withDescription(
    "Scope public packages publish under, recorded in the repo's settings when it has none yet",
  ),
  Flag.optional,
);

/**
 * Examples from the command path; CliKit prints them starting with the invocation.
 *
 * @internal
 */
export const examples = (
  list: ReadonlyArray<{ readonly args: string; readonly description: string }>,
) =>
  Command.withExamples(({ commandPath }) =>
    list.map(({ args, description }) => ({
      command: [...commandPath, args].filter((part) => part !== "").join(" "),
      description,
    })),
  );

/**
 * How a command that applies a plan was asked to: `--dry-run`, and `--install` or not.
 *
 * @internal
 */
export interface ApplyOptions {
  /** Report the plan, and write nothing. */
  readonly dryRun: boolean;
  /** Relink the Repo's packages after applying. */
  readonly install: boolean;
}
