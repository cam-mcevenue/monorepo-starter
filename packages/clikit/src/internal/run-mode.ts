/**
 * The run mode: how one run behaves whatever its command, whether it prints
 * JSON (`--json`) and whether it may prompt (`--no-input`). This module owns
 * both flags: their names, their registration with Effect's parser, so help
 * lists them and the parser accepts them, and the read of `--no-input` from
 * the raw arguments, which settles whether to prompt before any command runs,
 * since Effect hands parsed flags only to the command it runs.
 */
import { Effect, Option } from "effect";
import { Flag, GlobalFlag, Primitive } from "effect/cli";
import { splitAtEnd } from "./arguments.ts";

const JSON_FLAG = "json";
const NO_INPUT_FLAG = "no-input";

/**
 * `--json`: print the Result as one JSON value on stdout; a failure is still text on stderr.
 *
 * @internal
 */
export const Json = GlobalFlag.Setting(JSON_FLAG)({
  flag: Flag.Boolean(JSON_FLAG).pipe(
    Flag.withDescription(
      "Print the result as one JSON value on stdout; a failure goes to stderr as text (pair with --no-input to never prompt)",
    ),
    Flag.withDefault(false),
  ),
});

/**
 * `--no-input`: never prompt; a question fails with `MissingInput` naming the
 * flag to pass. The one flag that decides prompting, whatever the output
 * (`--json` only chooses the format).
 *
 * @internal
 */
export const NoInput = GlobalFlag.Setting(NO_INPUT_FLAG)({
  flag: Flag.Boolean(NO_INPUT_FLAG).pipe(
    Flag.withDescription("Never prompt: fail naming the flag to pass instead (for agents and CI)"),
    Flag.withDefault(false),
  ),
});

/**
 * Both flags, for `Command.withGlobalFlags`.
 *
 * @internal
 */
export const settings = [Json, NoInput] as const;

/**
 * Whether `--no-input` was given, read from the raw arguments before the
 * command line is parsed: whether anyone may be asked is settled before any
 * command runs. `--json` needs no early read: only a Result is printed as
 * JSON, and Effect hands the flag to the command that prints it.
 *
 * @internal
 */
export const noInput = (args: ReadonlyArray<string>) => {
  const flag = `--${NO_INPUT_FLAG}`;
  const assignment = `${flag}=`;
  return Effect.findFirst(splitAtEnd(args).before, (arg) => {
    if (arg === flag) {
      return Effect.succeed(true);
    }
    return arg.startsWith(assignment)
      ? Primitive.Boolean.parse(arg.slice(assignment.length).toLowerCase()).pipe(
          Effect.orElseSucceed(() => false),
        )
      : Effect.succeed(false);
  }).pipe(Effect.map(Option.isSome));
};
