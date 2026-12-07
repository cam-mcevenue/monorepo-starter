import { Flag, GlobalFlag } from "effect/cli";

/**
 * The run mode: how one run behaves whatever its command, whether it prints
 * JSON (`--json`) and whether it may prompt (`--no-input`). This module owns
 * both flags: their names, their registration with Effect's parser, so help
 * lists them and the parser accepts them, and their read from the raw
 * arguments. The read settles the format and whether to prompt before any
 * command runs, since Effect hands parsed flags only to the command it runs.
 */

const JSON_FLAG = "json";
const NO_INPUT_FLAG = "no-input";

/** `--json`: print one JSON object on stdout, the result or the failure. */
export const Json = GlobalFlag.Setting(JSON_FLAG)({
  flag: Flag.Boolean(JSON_FLAG).pipe(
    Flag.withDescription(
      "Print one JSON object on stdout, the result or the failure (pair with --no-input to never prompt)",
    ),
    Flag.withDefault(false),
  ),
});

/**
 * `--no-input`: never prompt; a question fails with `MissingInput` naming the
 * flag to pass. The one flag that decides prompting, whatever the output
 * (`--json` only chooses the format).
 */
export const NoInput = GlobalFlag.Setting(NO_INPUT_FLAG)({
  flag: Flag.Boolean(NO_INPUT_FLAG).pipe(
    Flag.withDescription("Never prompt: fail naming the flag to pass instead (for agents and CI)"),
    Flag.withDefault(false),
  ),
});

/** Both flags, for `Command.withGlobalFlags`. */
export const settings = [Json, NoInput] as const;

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
export interface RunMode {
  readonly json: boolean;
  readonly noInput: boolean;
}

/** The run mode, read from the raw arguments before the command line is parsed. */
export const read = (args: ReadonlyArray<string>): RunMode => ({
  json: isGiven({ args, name: JSON_FLAG }),
  noInput: isGiven({ args, name: NO_INPUT_FLAG }),
});

/** The flags as given, for a command a refusal suggests: a command's own usage can't see them. */
export const toArguments = (mode: RunMode): ReadonlyArray<string> => [
  ...(mode.json ? [`--${JSON_FLAG}`] : []),
  ...(mode.noInput ? [`--${NO_INPUT_FLAG}`] : []),
];
