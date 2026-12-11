/**
 * The command a failure suggests running instead, built from the run itself
 * so no command spells out its own usage.
 */
import { Context, Effect, Option } from "effect";
import { Command, CommandSpec, Param } from "effect/cli";
import * as Arguments from "./arguments.ts";

/**
 * When a command asks for a flag or argument: `ifMissing`, whenever it wasn't
 * given, or `conditionally`, only when the handler decides to.
 *
 * @internal
 */
export type AskWhen = "ifMissing" | "conditionally";

/**
 * Marks a flag or argument with when its command asks for it. Set by
 * `Ask.ifMissing` and `Ask.conditionally`, read from `CommandSpec`: the
 * command to run names an `ifMissing` one as a placeholder whenever it is
 * missing, and a `conditionally` one only when it is the one asked.
 *
 * @internal
 */
export const AskWhen = Context.Service<never, AskWhen>("@camocado/clikit/Ask/AskWhen");

/**
 * Marks a flag whose given value is replaced in the suggested command when
 * the handler asks for it, as when `--auto-confirm` was given as false.
 *
 * @internal
 */
export const ReplaceWhenAsked = Context.Service<never, true>(
  "@camocado/clikit/Ask/ReplaceWhenAsked",
);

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
  readonly replaced?: ReadonlyArray<number>;
  readonly missing?: ReadonlyArray<string>;
}): string => {
  const { before, after } = Arguments.splitAtEnd(options.args);
  const omitted = new Set([...options.reading.pathPositions, ...(options.replaced ?? [])]);
  return [
    options.invocation,
    ...options.reading.commandPath.slice(1),
    ...before.filter((_, index) => !omitted.has(index)),
    ...(options.missing ?? []),
    ...after,
  ].join(" ");
};

/**
 * A parameter by its name, as Effect's `CommandSpec` gives it, and whether it
 * is a flag or an argument.
 *
 * @internal
 */
export interface Named {
  readonly name: string;
  readonly kind: Param.ParamKind;
}

/**
 * How a question names a parameter: `--name` for a flag, `<name>` for an
 * argument.
 *
 * @internal
 */
export const spell = (named: Named): string =>
  named.kind === Param.flagKind ? `--${named.name}` : `<${named.name}>`;

/** A flag from Effect's `CommandSpec`, by its name. */
const flagNamed = (flag: Pick<CommandSpec.Flag, "name">): Named => ({
  name: flag.name,
  kind: Param.flagKind,
});

/** An argument from Effect's `CommandSpec`, by its name. */
const argumentNamed = (argument: Pick<CommandSpec.Argument, "name">): Named => ({
  name: argument.name,
  kind: Param.argumentKind,
});

const isSame = (a: Named, b: Named) => a.name === b.name && a.kind === b.kind;

/**
 * The name of a command made only to hold one parameter, so Effect's
 * `CommandSpec` can be read for that parameter's names.
 */
const SINGLE_PARAM_COMMAND = "param";

/**
 * Every name `param` has. Read the way Effect reads a command's, from its
 * `CommandSpec`, so a parameter built from several (`orElse`) has several.
 */
const names = (param: Param.Any): ReadonlyArray<Named> =>
  Option.match(
    CommandSpec.resolve(Command.make(SINGLE_PARAM_COMMAND, { param }), [SINGLE_PARAM_COMMAND], {
      builtIns: [],
    }),
    {
      onNone: () => [],
      onSome: (spec) => [...spec.arguments.map(argumentNamed), ...spec.flags.map(flagNamed)],
    },
  );

/**
 * The one name `param` has; a defect naming every name it has when that isn't
 * one.
 *
 * @internal
 */
export const onlyName = (param: Param.Any): Effect.Effect<Named> => {
  const all = names(param);
  const [only, ...more] = all;
  if (only === undefined) {
    return Effect.die(new Error("asked for a parameter with no name"));
  }
  return more.length === 0
    ? Effect.succeed(only)
    : Effect.die(
        new Error(
          `asked for ${all.map(spell).join(" or ")}, one parameter with ${all.length} names`,
        ),
      );
};

const isSuggested = (param: { readonly annotations: Context.Context<never> }) =>
  Option.contains(Context.getOption(param.annotations, AskWhen), "ifMissing");

/**
 * `--flag <metavar>`, or `--flag` for a boolean. A repeatable flag ends in
 * `...`, as a usage line marks what may repeat: Effect's help has no mark of
 * its own for a flag.
 */
const flagPlaceholder = (flag: CommandSpec.Flag) => {
  const spelled = spell(flagNamed(flag));
  if (flag.type._tag === "Boolean") {
    return spelled;
  }
  const placeholder = `${spelled} <${flag.metavar ?? flag.name}>`;
  return flag.variadic === undefined ? placeholder : `${placeholder}...`;
};

/** `<name>`, or `<name...>` for a variadic argument, as Effect's usage line writes it. */
const argumentPlaceholder = (argument: CommandSpec.Argument) =>
  argument.variadic === undefined ? spell(argumentNamed(argument)) : `<${argument.name}...>`;

/**
 * The command to run instead of answering the question `asked` names: the
 * invocation, the command path, the arguments as given, then a
 * placeholder for every suggested parameter not given, and for `asked` when
 * it isn't one. A given flag marked `ReplaceWhenAsked` is replaced when it
 * is `asked`. A placeholder for a parameter that repeats says so, as
 * `<name...>` or `--flag <metavar>...`. `undefined` when the arguments don't
 * choose a command, or the command has no parameter `asked`.
 *
 * @internal
 */
export const toRun = Effect.fnUntraced(function* (options: {
  readonly invocation: string;
  /** The root command, with its global flags. */
  readonly root: Command.Command.Any;
  readonly builtIns: Arguments.BuiltIns;
  readonly args: ReadonlyArray<string>;
  readonly asked: Named;
}) {
  const reading = yield* Arguments.read(options);
  if (Option.isNone(reading)) {
    return undefined;
  }
  const { flags, positionals, spec } = reading.value;
  const isAsked = (named: Named) => isSame(named, options.asked);
  const replace = spec.flags.find(
    (flag) =>
      isAsked(flagNamed(flag)) &&
      Option.isSome(Context.getOption(flag.annotations, ReplaceWhenAsked)),
  );
  const parameters = [
    ...spec.arguments.map((argument, index) => ({
      named: argumentNamed(argument),
      placeholder: argumentPlaceholder(argument),
      given: index < positionals,
      suggested: isSuggested(argument),
    })),
    ...spec.flags.map((flag) => ({
      named: flagNamed(flag),
      placeholder: flagPlaceholder(flag),
      given: flag !== replace && flags.has(flag.name),
      suggested: isSuggested(flag),
    })),
  ];
  if (!parameters.some((parameter) => isAsked(parameter.named))) {
    return undefined;
  }
  return make({
    invocation: options.invocation,
    reading: reading.value,
    args: options.args,
    replaced: replace === undefined ? [] : (flags.get(replace.name) ?? []),
    missing: parameters
      .filter((parameter) => !parameter.given && (parameter.suggested || isAsked(parameter.named)))
      .map((parameter) => parameter.placeholder),
  });
});
