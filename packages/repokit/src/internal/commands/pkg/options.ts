import { Argument, Command, Flag } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";

/** The arguments and flags the `pkg` commands share, and their examples. */

/**
 * How this repo starts repokit: the `rk` task, then the root command. Every
 * command repokit suggests starts with it, its help examples included, so
 * each runs as printed.
 */
export const INVOCATION = "vpr rk";

export const nameArgument = Argument.String("name").pipe(
  Argument.withDescription("Package name, without the scope (prompts when omitted)"),
  Argument.optional,
  CliKit.prompted,
);

export const dryRunFlag = Flag.Boolean("dry-run").pipe(
  Flag.withDescription("Print what would change, and change nothing"),
  Flag.withDefault(false),
);

export const installFlag = Flag.Boolean("install").pipe(
  Flag.withDescription(
    "Run `vp install` afterwards to relink the repo's packages (on by default; `--no-install` skips it)",
  ),
  Flag.withDefault(true),
);

/** Asked for only when a package goes public in a repo with no scope, so not prompted. */
export const publicScopeFlag = Flag.String("public-scope").pipe(
  Flag.withMetavar("scope"),
  Flag.withDescription(
    "Scope public packages publish under, recorded in the repo's settings when it has none yet",
  ),
  Flag.optional,
);

/** Examples from the command path, starting with the invocation in place of the root's name. */
export const examples = (
  list: ReadonlyArray<{ readonly args: string; readonly description: string }>,
) =>
  Command.withExamples(({ commandPath }) =>
    list.map(({ args, description }) => ({
      command: [INVOCATION, ...commandPath.slice(1), args].filter((part) => part !== "").join(" "),
      description,
    })),
  );

/** How a command that applies a plan was asked to: `--dry-run`, and `--install` or not. */
export interface ApplyOptions {
  readonly dryRun: boolean;
  readonly install: boolean;
}
