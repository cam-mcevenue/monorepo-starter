import { Context, Option } from "effect";
import { type Command, CommandSpec } from "effect/cli";

/**
 * The command a failure suggests running instead, built from the run itself
 * so no command spells out its own usage.
 */

/**
 * Marks a flag or argument as a prompted parameter: one its command may ask
 * for, and so names as a placeholder when nobody can answer. Set by
 * `CliKit.prompted`, read from `CommandSpec`.
 */
export const Prompted = Context.Service<never, true>("@repo/cli/CliKit/Prompted");

/**
 * The invocation in place of the root command's name, the rest of the command
 * path, `next` (such as a `<command>` placeholder), then the arguments as
 * given with the path's words taken out, so `--json` and `--no-input` carry
 * over wherever they were typed, then `missing`, ahead of any bare `--` so
 * flags stay flags.
 *
 * The path's words are taken out in order, each at its first match before a
 * bare `--`. A flag value equal to a later path word, typed before that word,
 * would be taken in its place; no command here has such a value.
 */
export const make = (options: {
  readonly invocation: string;
  /** The command path as Effect reports it, root name first. */
  readonly commandPath: ReadonlyArray<string>;
  readonly args: ReadonlyArray<string>;
  readonly next?: ReadonlyArray<string>;
  readonly missing?: ReadonlyArray<string>;
}): string => {
  const path = options.commandPath.slice(1);
  const end = options.args.indexOf("--");
  const before: Array<string> = [];
  let matched = 0;
  for (const arg of end === -1 ? options.args : options.args.slice(0, end)) {
    if (arg === path[matched]) {
      matched += 1;
    } else {
      before.push(arg);
    }
  }
  const after = end === -1 ? [] : options.args.slice(end);
  return [
    options.invocation,
    ...path,
    ...(options.next ?? []),
    ...before,
    ...(options.missing ?? []),
    ...after,
  ].join(" ");
};

/** What the raw arguments gave the command they chose. */
interface Given {
  /** The command path, root name first, as Effect's parser chooses it. */
  readonly commandPath: ReadonlyArray<string>;
  /** The names of the flags given, at any level. */
  readonly flags: ReadonlySet<string>;
  /** How many positional arguments the chosen command was given. */
  readonly positionals: number;
}

/** Effect's built-in global flags a CLI offers, as `CliConfig` sets them. */
type BuiltIns = NonNullable<CommandSpec.ResolveOptions["builtIns"]>;

/**
 * What a boolean flag takes as its value from the next argument, as in
 * `--yes true`: Effect's own true and false literals, which it doesn't export.
 */
const BOOLEAN_LITERALS: ReadonlySet<string> = new Set([
  ...["true", "yes", "on", "1", "y"],
  ...["false", "no", "off", "0", "n"],
]);

/** Effect's lexer reads these as values, not options. */
const NEGATIVE_NUMBER = /^-(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

const isValue = (arg: string) => !arg.startsWith("-") || arg === "-" || NEGATIVE_NUMBER.test(arg);

/** Whether `flag`, given without an inline value, takes `next` as its value, as Effect's parser does. */
const takesNext = (flag: CommandSpec.Flag, next: string | undefined) => {
  if (next === undefined || !isValue(next) || flag.optionalValue !== undefined) {
    return false;
  }
  return flag.type._tag === "Boolean" ? BOOLEAN_LITERALS.has(next) : true;
};

/** The flags an option token names, and whether it carries its value inline. */
const optionToken = (arg: string, flags: ReadonlyArray<CommandSpec.Flag>) => {
  const equals = arg.indexOf("=");
  const body = equals === -1 ? arg : arg.slice(0, equals);
  const named = arg.startsWith("--")
    ? flags.filter(
        (flag) =>
          flag.name === body.slice(2) ||
          flag.negation === body.slice(2) ||
          flag.aliases.includes(body.slice(2)),
      )
    : Array.from(body.slice(1)).flatMap((alias) =>
        flags.filter((flag) => flag.aliases.includes(alias)),
      );
  return { named, inline: equals !== -1 };
};

/**
 * Read the raw arguments against the command tree, as Effect's parser does,
 * which a handler can't ask it: the first value at a level opens a
 * subcommand when it names one, a flag that takes a value consumes the next
 * one, and everything after a bare `--` is positional.
 */
const scan = (options: {
  readonly root: Command.Command.Any;
  readonly args: ReadonlyArray<string>;
  readonly builtIns: BuiltIns;
}): Option.Option<Given & { readonly spec: CommandSpec.Spec }> => {
  const resolve = (path: ReadonlyArray<string>) =>
    CommandSpec.resolve(options.root, path, { builtIns: options.builtIns });
  const end = options.args.indexOf("--");
  const tokens = end === -1 ? options.args : options.args.slice(0, end);
  const commandPath = [options.root.name];
  let spec = resolve(commandPath);
  const flags = new Set<string>();
  let positionals = 0;
  let valueOf: CommandSpec.Flag | undefined;
  for (const [index, arg] of tokens.entries()) {
    if (Option.isNone(spec)) {
      break;
    }
    if (valueOf !== undefined) {
      // The value of the flag before it.
      valueOf = undefined;
      continue;
    }
    if (isValue(arg)) {
      const subcommand =
        positionals === 0
          ? spec.value.subcommands.find((sub) => sub.name === arg || sub.alias === arg)
          : undefined;
      if (subcommand === undefined) {
        positionals += 1;
      } else {
        commandPath.push(subcommand.name);
        spec = resolve(commandPath);
      }
      continue;
    }
    const { named, inline } = optionToken(arg, spec.value.flags);
    for (const flag of named) {
      flags.add(flag.name);
    }
    const last = named.at(-1);
    if (last !== undefined && !inline && takesNext(last, tokens[index + 1])) {
      valueOf = last;
    }
  }
  const trailing = end === -1 ? 0 : options.args.length - end - 1;
  return Option.map(spec, (resolved) => ({
    commandPath,
    flags,
    positionals: positionals + trailing,
    spec: resolved,
  }));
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
  readonly builtIns: BuiltIns;
  readonly args: ReadonlyArray<string>;
  readonly asked: string;
}): string | undefined => {
  const given = scan(options);
  if (Option.isNone(given)) {
    return undefined;
  }
  const { commandPath, flags, positionals, spec } = given.value;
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
    commandPath,
    args: options.args,
    missing: parameters
      .filter((parameter) => !parameter.given && (parameter.prompted || isAsked(parameter.spelled)))
      .map((parameter) => parameter.placeholder),
  });
};
