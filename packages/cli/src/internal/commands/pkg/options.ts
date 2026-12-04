import { Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";

/** The arguments and flags the `pkg` commands share, and the commands they suggest. */

export const nameArgument = Argument.String("name").pipe(
  Argument.withDescription("Package name, without the scope (prompts when omitted)"),
  Argument.optional,
);

export const dryRunFlag = Flag.Boolean("dry-run").pipe(
  Flag.withDescription("Print what would change, and change nothing"),
  Flag.withDefault(false),
);

export const installFlag = Flag.Boolean("install").pipe(
  Flag.withDescription(
    "Run `vp install` afterwards to relink the workspace (on by default; `--no-install` skips it)",
  ),
  Flag.withDefault(true),
);

export const npmScopeFlag = Flag.String("npm-scope").pipe(
  Flag.withDescription(
    "npm scope for public packages, recorded in the root package.json when the repo has none yet",
  ),
  Flag.optional,
);

/** How people and agents run the CLI: the repo's `cli` task, then the command path. */
export const examples = (
  list: ReadonlyArray<{ readonly args: string; readonly description: string }>,
) =>
  Command.withExamples(({ commandPath }) =>
    list.map(({ args, description }) => ({
      command: ["vpr", ...commandPath, args].filter((part) => part !== "").join(" "),
      description,
    })),
  );

/**
 * `vpr cli pkg <command>` and its parts, skipping the ones not given. Error
 * messages build the whole command to run from it, so an agent can copy it.
 */
export const invocation = (command: string, parts: ReadonlyArray<string | undefined>) =>
  ["vpr cli pkg", command, ...parts.filter((part) => part !== undefined)].join(" ");

/** `--dry-run` and `--no-install`, as given to a command that applies a plan. */
export const applyFlags = (options: { readonly dryRun: boolean; readonly install: boolean }) => [
  options.dryRun ? "--dry-run" : undefined,
  options.install ? undefined : "--no-install",
];

/** `--npm-scope` as given, or as a placeholder when the command needs one and it wasn't. */
export const scopeFlag = (options: {
  readonly provided: Option.Option<string>;
  readonly needsScope: boolean;
}) =>
  Option.match(options.provided, {
    onNone: () => (options.needsScope ? "--npm-scope <scope>" : undefined),
    onSome: (scope) => `--npm-scope ${scope}`,
  });
