/**
 * The raw arguments read against the command tree the way Effect's parser
 * reads them, which a handler can't ask it: which command they choose, where
 * its path's words are, and which flags and how many positional arguments
 * they give it.
 */
import { Option } from "effect";
import { type Command, CommandSpec } from "effect/cli";

/**
 * The arguments before a bare `--`, and the rest from it on, which are all positional.
 *
 * @internal
 */
export const splitAtEnd = (
  args: ReadonlyArray<string>,
): { readonly before: ReadonlyArray<string>; readonly after: ReadonlyArray<string> } => {
  const end = args.indexOf("--");
  return end === -1
    ? { before: args, after: [] }
    : { before: args.slice(0, end), after: args.slice(end) };
};

/**
 * What the raw arguments gave the command they chose.
 *
 * @internal
 */
export interface Reading {
  /** The command path, root name first, as Effect's parser chooses it. */
  readonly commandPath: ReadonlyArray<string>;
  /** Where each of the path's words after the root's is in the arguments. */
  readonly pathPositions: ReadonlyArray<number>;
  /** A given flag's token positions, including its separate value token when present. */
  readonly flags: ReadonlyMap<string, ReadonlyArray<number>>;
  /** How many positional arguments the chosen command was given. */
  readonly positionals: number;
  /** The chosen command, as Effect describes it. */
  readonly spec: CommandSpec.Spec;
}

/**
 * Effect's built-in global flags a CLI offers, as `CliConfig` sets them.
 *
 * @internal
 */
export type BuiltIns = NonNullable<CommandSpec.ResolveOptions["builtIns"]>;

/**
 * What a boolean flag takes as its value from the next argument, as in
 * `--auto-confirm true`: Effect's own true and false literals, which it doesn't export.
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
 * Read `args` against the tree under `root`: the first value at a level opens
 * a subcommand when it names one, a flag that takes a value consumes the next
 * one, and everything after a bare `--` is positional. `None` when the path
 * read doesn't resolve to a command.
 *
 * @internal
 */
export const read = (options: {
  readonly root: Command.Command.Any;
  readonly args: ReadonlyArray<string>;
  readonly builtIns: BuiltIns;
}): Option.Option<Reading> => {
  const resolve = (path: ReadonlyArray<string>) =>
    CommandSpec.resolve(options.root, path, { builtIns: options.builtIns });
  const { before: tokens, after } = splitAtEnd(options.args);
  const commandPath = [options.root.name];
  const pathPositions: Array<number> = [];
  let spec = resolve(commandPath);
  const flags = new Map<string, ReadonlyArray<number>>();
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
        pathPositions.push(index);
        spec = resolve(commandPath);
      }
      continue;
    }
    const { named, inline } = optionToken(arg, spec.value.flags);
    const last = named.at(-1);
    const consumesNext = last !== undefined && !inline && takesNext(last, tokens[index + 1]);
    for (const flag of named) {
      flags.set(flag.name, consumesNext && flag === last ? [index, index + 1] : [index]);
    }
    if (consumesNext) {
      valueOf = last;
    }
  }
  // Everything after the `--` itself is positional.
  const trailing = Math.max(after.length - 1, 0);
  return Option.map(spec, (resolved) => ({
    commandPath,
    pathPositions,
    flags,
    positionals: positionals + trailing,
    spec: resolved,
  }));
};
