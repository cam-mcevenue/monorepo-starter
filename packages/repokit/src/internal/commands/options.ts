import { Argument, Command, Flag } from "effect/cli";
import * as Ask from "@camocado/clikit/Ask";

/** @internal */
export const nameArgument = Argument.String("name").pipe(
  Argument.withDescription(
    "The package's package.json name, scope included, e.g. @repo/widget (prompts when omitted)",
  ),
  Argument.optional,
  Ask.ifMissing,
);

/** @internal */
export const installFlag = Flag.Boolean("install").pipe(
  Flag.withDescription(
    "Run `vp install` afterwards to relink the repo's packages (on by default; `--no-install` skips it)",
  ),
  Flag.withDefault(true),
);

/**
 * Asked for conditionally: only when a package goes public in a repo with no scope.
 *
 * @internal
 */
export const publicScopeFlag = Flag.String("public-scope").pipe(
  Flag.withMetavar("scope"),
  Flag.withDescription(
    "Scope public packages publish under, recorded in the repo's settings when it has none yet",
  ),
  Flag.optional,
  Ask.conditionally,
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
