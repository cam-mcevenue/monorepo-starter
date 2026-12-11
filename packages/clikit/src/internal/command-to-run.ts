/**
 * The command a failure suggests running instead, built from the run itself
 * so no command spells out its own usage.
 */
import { Context, Option } from "effect";
import { Command, CommandSpec, type Param } from "effect/cli";
import * as Arguments from "./arguments.ts";

/**
 * Marks a flag or argument as a prompted parameter: one its command may ask
 * for, and so names as a placeholder when nobody can answer. Set by
 * `CliKit.prompted`, read from `CommandSpec`.
 *
 * @internal
 */
export const Prompted = Context.Service<never, true>("@camocado/clikit/CliKit/Prompted");

/**
 * The invocation in place of the root command's name, the rest of the command
 * path, then the arguments as
 * given without the path's words, so `--json` and `--no-input` carry over
 * wherever they were typed, then `missing`, ahead of any bare `--` so flags
 * stay flags. The path's words are dropped where `reading` found them, so a
 * flag value spelled like one stays.
 *
 * @internal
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

/** A flag as a question names it, `--name`. */
const flagSpelling = (flag: CommandSpec.Flag) => `--${flag.name}`;

/** An argument as a question names it, `<name>`. */
const argumentSpelling = (argument: CommandSpec.Argument) => `<${argument.name}>`;

/** The name of the one-parameter command `spellings` reads a parameter from. */
const PARAM_HOLDER = "param";

/**
 * Every name `param` has, as a question names it: `--name` for a flag,
 * `<name>` for an argument. Read the way Effect reads a command's, from its
 * `CommandSpec`, so a parameter built from several (`orElse`) has several.
 *
 * @internal
 */
export const spellings = (param: Param.Any): ReadonlyArray<string> =>
  Option.match(
    CommandSpec.resolve(Command.make(PARAM_HOLDER, { param }), [PARAM_HOLDER], { builtIns: [] }),
    {
      onNone: () => [],
      onSome: (spec) => [...spec.arguments.map(argumentSpelling), ...spec.flags.map(flagSpelling)],
    },
  );

const isPrompted = (param: { readonly annotations: Context.Context<never> }) =>
  Option.isSome(Context.getOption(param.annotations, Prompted));

/**
 * `--flag <metavar>`, or `--flag` for a boolean. A repeatable flag ends in
 * `...`, as a usage line marks what may repeat: Effect's help has no mark of
 * its own for a flag.
 */
const flagPlaceholder = (flag: CommandSpec.Flag) => {
  if (flag.type._tag === "Boolean") {
    return flagSpelling(flag);
  }
  const placeholder = `--${flag.name} <${flag.metavar ?? flag.name}>`;
  return flag.variadic === undefined ? placeholder : `${placeholder}...`;
};

/** `<name>`, or `<name...>` for a variadic argument, as Effect's usage line writes it. */
const argumentPlaceholder = (argument: CommandSpec.Argument) =>
  argument.variadic === undefined ? `<${argument.name}>` : `<${argument.name}...>`;

/**
 * The command to run instead of answering the question `asked` names (`--flag`
 * or `<name>`): the invocation, the command path, the arguments exactly as
 * given, then a placeholder for every prompted parameter not given, and for
 * `asked` when it isn't one. A placeholder for a parameter that repeats says
 * so, as `<name...>` or `--flag <metavar>...`. `undefined` when the arguments don't choose a
 * command, or the command has no parameter `asked`.
 *
 * @internal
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
      spelled: argumentSpelling(argument),
      placeholder: argumentPlaceholder(argument),
      given: index < positionals,
      prompted: isPrompted(argument),
    })),
    ...spec.flags.map((flag) => ({
      spelled: flagSpelling(flag),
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
