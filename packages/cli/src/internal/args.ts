/**
 * The global flags read from the raw arguments, before the command line is
 * parsed: what to print (`--json`) and whether to ask (`--no-input`) are
 * settled before any command runs, and Effect hands parsed flags only to the
 * command it runs. Each flag's name is spelled once, here; the
 * `GlobalFlag.Setting`s that let the parser accept them use the same names.
 */

export const JSON_FLAG = "json";
export const NO_INPUT_FLAG = "no-input";

/** The values Effect's boolean flags read as true, as in `--json=yes`. */
const TRUE_VALUES: ReadonlySet<string> = new Set(["true", "1", "y", "yes", "on"]);

/** Whether `--<name>` was given before any `--`, read as Effect's boolean flags read it. */
const isGiven = (options: { readonly args: ReadonlyArray<string>; readonly name: string }) => {
  const end = options.args.indexOf("--");
  const flag = `--${options.name}`;
  return (end === -1 ? options.args : options.args.slice(0, end)).some(
    (arg) =>
      arg === flag ||
      (arg.startsWith(`${flag}=`) && TRUE_VALUES.has(arg.slice(flag.length + 1).toLowerCase())),
  );
};

/** How this run was asked to behave, whatever the command. */
export interface GlobalFlags {
  readonly json: boolean;
  readonly noInput: boolean;
}

export const read = (args: ReadonlyArray<string>): GlobalFlags => ({
  json: isGiven({ args, name: JSON_FLAG }),
  noInput: isGiven({ args, name: NO_INPUT_FLAG }),
});

/** The flags as given, for a command a refusal suggests: a command's own usage can't see them. */
export const toArguments = (flags: GlobalFlags): ReadonlyArray<string> => [
  ...(flags.json ? [`--${JSON_FLAG}`] : []),
  ...(flags.noInput ? [`--${NO_INPUT_FLAG}`] : []),
];
