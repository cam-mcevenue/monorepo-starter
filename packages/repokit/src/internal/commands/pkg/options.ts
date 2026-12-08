import { Argument, Command, Flag } from "effect/cli";
import * as CliKit from "@repo/clikit/CliKit";
import { commandLine } from "../../invocation.ts";

/** The arguments and flags the `pkg` commands share, and their examples. */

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

/** How people and agents run the CLI: the invocation, then the command path. */
export const examples = (
  list: ReadonlyArray<{ readonly args: string; readonly description: string }>,
) =>
  Command.withExamples(({ commandPath }) =>
    list.map(({ args, description }) => ({
      command: commandLine(commandPath, args),
      description,
    })),
  );

/** How a command that applies a plan was asked to: `--dry-run`, and `--install` or not. */
export interface ApplyOptions {
  readonly dryRun: boolean;
  readonly install: boolean;
}
