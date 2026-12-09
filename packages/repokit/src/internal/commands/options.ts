import { Argument, Command, Flag } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";

/** @internal */
export const nameArgument = Argument.String("name").pipe(
  Argument.withDescription(
    "The package's folder name, or its package.json name with its scope (prompts when omitted)",
  ),
  Argument.optional,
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
