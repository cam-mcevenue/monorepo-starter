import { Context, Option } from "effect";
import type { Command, CommandSpec } from "effect/cli";
import * as Arguments from "./arguments.ts";

/**
 * The command a failure suggests running instead, built from the run itself
 * so no command spells out its own usage.
 */

/**
 * Marks a flag or argument as a prompted parameter: one its command may ask
 * for, and so names as a placeholder when nobody can answer. Set by
 * `CliKit.prompted`, read from `CommandSpec`.
 */
export const Prompted = Context.Service<never, true>("@camocado/clikit/CliKit/Prompted");

/**
 * The root command, with its global flags, as `CliKit.withGlobalFlags` gives
 * it to every handler: Effect hands a handler its own input, never the tree,
 * which the command to run is read from.
 */
export const Tree = Context.Service<never, Command.Command.Any>("@camocado/clikit/CliKit/Tree");

/**
 * The invocation in place of the root command's name, the rest of the command
 * path, then the arguments as
 * given without the path's words, so `--json` and `--no-input` carry over
 * wherever they were typed, then `missing`, ahead of any bare `--` so flags
 * stay flags. The path's words are dropped where `reading` found them, so a
 * flag value spelled like one stays.
 */
export const make = (options: {
  readonly invocation: string;
  readonly reading: Pick<Arguments.Reading, "commandPath" | "pathPositions">;
  readonly args: ReadonlyArray<string>;
  readonly missing?: ReadonlyArray<string>;
}): string => {
  const { before, after } = Arguments.splitAtEnd(options.args);
  const pathWords = new Set(options.reading.pathPositions);
  return [
    options.invocation,
    ...options.reading.commandPath.slice(1),
    ...before.filter((_, index) => !pathWords.has(index)),
    ...(options.missing ?? []),
    ...after,
  ].join(" ");
};

const isPrompted = (param: { readonly annotations: Context.Context<never> }) =>
  Option.isSome(Context.getOption(param.annotations, Prompted));

/** A flag as a placeholder: `--flag <metavar>`, `--flag <name>` without one, `--flag` for a boolean. */
const flagPlaceholder = (flag: CommandSpec.Flag) =>
  flag.type._tag === "Boolean" ? `--${flag.name}` : `--${flag.name} <${flag.metavar ?? flag.name}>`;

/**
 * The command to run instead of answering the question `asked` names (`--flag`
 * or `<name>`): the invocation, the command path, the arguments exactly as
 * given, then a placeholder for every prompted parameter not given, and for
 * `asked` when it isn't one. `undefined` when the arguments don't choose a
 * command, or the command has no parameter `asked`.
 */
export const toRun = (options: {
  readonly invocation: string;
  /** The root command, with its global flags. */
  readonly root: Command.Command.Any;
  readonly builtIns: Arguments.BuiltIns;
  readonly args: ReadonlyArray<string>;
  readonly asked: string;
}): string | undefined => {
  const reading = Arguments.read(options);
  if (Option.isNone(reading)) {
    return undefined;
  }
  const { flags, positionals, spec } = reading.value;
  const isAsked = (spelled: string) => spelled === options.asked;
  const parameters = [
    ...spec.arguments.map((argument, index) => ({
      spelled: `<${argument.name}>`,
      placeholder: `<${argument.name}>`,
      given: index < positionals,
      prompted: isPrompted(argument),
    })),
    ...spec.flags.map((flag) => ({
      spelled: `--${flag.name}`,
      placeholder: flagPlaceholder(flag),
      given: flags.has(flag.name),
      prompted: isPrompted(flag),
    })),
  ];
  if (!parameters.some((parameter) => isAsked(parameter.spelled))) {
    return undefined;
  }
  return make({
    invocation: options.invocation,
    reading: reading.value,
    args: options.args,
    missing: parameters
      .filter((parameter) => !parameter.given && (parameter.prompted || isAsked(parameter.spelled)))
      .map((parameter) => parameter.placeholder),
  });
};
