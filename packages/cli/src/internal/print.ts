import { Config, Console, Effect, Option, Path, Stdio } from "effect";
import { TerminalCapabilities } from "effect/cli";
import * as Message from "../Message.ts";

/** Printing for `Output` and `report`: colour per stream, and paths from the current directory. */

/** Text for each stream. */
export interface Lines {
  readonly stdout: ReadonlyArray<Message.Message>;
  readonly stderr: ReadonlyArray<Message.Message>;
}

/** An environment variable, empty when unset or unreadable. */
const env = Effect.fnUntraced(
  function* (name: string) {
    return yield* Config.String(name).pipe(Config.withDefault(""));
  },
  Effect.orElseSucceed(() => ""),
);

/**
 * Colour for what goes to stderr, decided for stderr itself: Effect's
 * `canColor` decides for stdout, so `… | jq` would lose colour on a terminal
 * stderr. The same rules as Effect's, which aren't exported: `TERM=dumb` and
 * `NO_COLOR` turn it off, a truthy `FORCE_COLOR` turns it on, and otherwise
 * stderr must be a terminal. `Stdio` is read optionally, since Effect's
 * presenter can't require services.
 */
export const colorOnStderr = Effect.gen(function* () {
  if ((yield* env("TERM")) === "dumb" || (yield* env("NO_COLOR")) !== "") {
    return false;
  }
  const force = (yield* env("FORCE_COLOR")).toLowerCase();
  if (force !== "" && force !== "0" && force !== "false") {
    return true;
  }
  const stdio = yield* Effect.serviceOption(Stdio.Stdio);
  return Option.isSome(stdio) && (yield* stdio.value.stderrIsTerminal);
});

/** How text shows an absolute path: relative to the current directory. */
export const fromCurrentDirectory = Effect.map(Path.Path, (path): Message.Relative => {
  const cwd = path.resolve();
  return (absolute) => path.relative(cwd, absolute);
});

export const printJson = (value: unknown) => Console.log(JSON.stringify(value, null, 2));

export const printLines = Effect.fnUntraced(function* (lines: Lines) {
  const relative = yield* fromCurrentDirectory;
  const stdoutColor = (yield* TerminalCapabilities.TerminalCapabilities).canColor;
  const stderrColor = yield* colorOnStderr;
  for (const line of lines.stdout) {
    yield* Console.log(Message.render(line, { colors: stdoutColor, relative }));
  }
  for (const line of lines.stderr) {
    yield* Console.error(Message.render(line, { colors: stderrColor, relative }));
  }
});
