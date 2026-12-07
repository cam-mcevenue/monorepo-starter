import {
  Config,
  Console,
  Data,
  Effect,
  Exit,
  Option,
  Path,
  Predicate,
  Runtime,
  Schema,
  Stdio,
} from "effect";
import { CliConfig, CliError, CliOutput, GlobalFlag, TerminalCapabilities } from "effect/cli";
import * as CliKitError from "../CliKitError.ts";
import * as Message from "../Message.ts";
import * as RunMode from "./run-mode.ts";

/**
 * How the CLI prints. A command returns its result; this prints it, once, at
 * the edge: as text, or under `--json` as one JSON value, the result itself
 * or the error. stdout carries the answer, stderr the commentary. A failure
 * is printed the same way, then reaches the runtime as `Reported`, which
 * carries only the exit code. Paths stay absolute in JSON; in text they
 * render relative to the current directory.
 */

/** A failure already printed. `runMain` exits with its code and logs nothing more. */
export class Reported extends Data.TaggedError("Reported")<{
  readonly exitCode: number;
  /** What was printed, kept for tests and debugging. */
  readonly error: unknown;
}> {
  override get [Runtime.errorExitCode]() {
    return this.exitCode;
  }
  override get [Runtime.errorReported]() {
    return false;
  }
}

/** Text for each stream. */
export interface Lines {
  readonly stdout: ReadonlyArray<Message.Message>;
  readonly stderr: ReadonlyArray<Message.Message>;
}

/** How text mode shows a command's result. */
export type Text<A> = (result: A) => Lines;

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
const colorOnStderr = Effect.gen(function* () {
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
const fromCurrentDirectory = Effect.map(Path.Path, (path): Message.Relative => {
  const cwd = path.resolve();
  return (absolute) => path.relative(cwd, absolute);
});

const printJson = (value: unknown) => Console.log(JSON.stringify(value, null, 2));

const printLines = Effect.fnUntraced(function* (lines: Lines) {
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

/** Commentary on stderr, such as what a prompt is about to ask. */
export const note = (message: Message.Message) => printLines({ stdout: [], stderr: [message] });

/**
 * An error's sentence, the first it has: a CliKit error's styled `text`, then
 * Effect's `[CliError.userMessage]`, then its `message`.
 */
const sentence = (error: unknown): Message.Message => {
  if (CliKitError.isCliKitError(error)) {
    return error.text;
  }
  const userMessage = Predicate.isObject(error) ? CliError.getUserMessage(error) : undefined;
  if (userMessage !== undefined) {
    return Message.msg`${userMessage}`;
  }
  return Message.msg`${Predicate.isError(error) ? error.message : String(error)}`;
};

/**
 * An error as `--json` prints it: encoded with its own class when that class
 * is a `Schema`, so every field is kept and nothing registers errors;
 * otherwise, or when that encoding fails, only its `_tag`, never its fields.
 * `message` is its sentence.
 */
const encodeError = Effect.fnUntraced(function* (error: unknown, message: string) {
  const own = Predicate.isObject(error) ? error.constructor : undefined;
  if (Schema.isSchema(own)) {
    // Typed as needing no services, which `isSchema` can't tell: an error class
    // encodes from its own fields. Stated here once, rather than leaving
    // `unknown` in every command's requirements. When the claim is wrong, as
    // for a field whose encoding needs a service the run lacks, the encoding
    // fails and the error falls back to its tag below.
    const codec = Schema.make<Schema.Codec<unknown, unknown>>(own.ast);
    const encoded = yield* Effect.exit(Schema.encodeUnknownEffect(codec)(error));
    if (Exit.isSuccess(encoded) && Predicate.isObject(encoded.value)) {
      return { ...encoded.value, message };
    }
  }
  return Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag)
    ? { _tag: error._tag, message }
    : { message };
});

/**
 * Print a failure, as text on stderr or as one JSON value on stdout, and end
 * the run with its code: Effect's own `Runtime.errorExitCode`, 1 when it has none.
 */
export const fail = Effect.fnUntraced(function* (
  error: unknown,
  context: { readonly json: boolean },
) {
  const text = sentence(error);
  if (context.json) {
    yield* printJson(yield* encodeError(error, Message.plain(text)));
  } else if (CliKitError.isCliKitError(error) && error.kind === "cancelled") {
    // Nothing went wrong: the person stopped it.
    yield* Console.error(Message.plain(text));
  } else {
    if (CliKitError.hasPartialResult(error)) {
      yield* printLines({ stdout: error[CliKitError.partialResult], stderr: [] });
    }
    const relative = yield* fromCurrentDirectory;
    const stderrColor = yield* colorOnStderr;
    const heading = stderrColor ? "\x1b[1m\x1b[31mERROR\x1b[0m" : "ERROR";
    yield* Console.error(
      `\n${heading}\n  ${Message.render(text, { colors: stderrColor, relative })}`,
    );
  }
  return yield* new Reported({ exitCode: Runtime.getErrorExitCode(error), error });
});

/**
 * Run a command's handler and print what it returns: under `--json` the
 * result alone, encoded with `result`. Its typed failures are printed too,
 * whoever raised them; defects pass through untouched.
 */
export const command =
  <S extends Schema.Top>(options: { readonly result: S; readonly text: Text<S["Type"]> }) =>
  <E, R>(handler: Effect.Effect<S["Type"], E, R>) =>
    Effect.gen(function* () {
      const json = yield* RunMode.Json;
      const result = yield* handler.pipe(Effect.catch((error) => fail(error, { json })));
      if (json) {
        return yield* printJson(
          yield* Schema.encodeUnknownEffect(options.result)(result).pipe(Effect.orDie),
        );
      }
      yield* printLines(options.text(result));
    });

/**
 * Effect's CLI output, routed by the stdout rule: a requested `--help` or
 * `--version` is the answer, so stdout; a bad command line's help and errors
 * are commentary, so stderr, and under `--json` nothing, since the error
 * printed as JSON carries the failure.
 */
export const presenter = (options: { readonly json: boolean }) =>
  CliOutput.layerPresenter({
    present: (event) =>
      event._tag === "Version" || (event._tag === "Help" && event.reason === "Requested")
        ? CliOutput.defaultPresenter.present(event)
        : options.json
          ? Effect.void
          : Effect.gen(function* () {
              const stderrColor = yield* colorOnStderr;
              const formatter = CliOutput.defaultFormatter({ colors: stderrColor });
              yield* Console.error(formatter.formatHelpDoc(event.helpDoc));
              if (event._tag === "InvalidInvocation") {
                yield* Console.error(formatter.formatErrors(event.errors));
              }
            }),
  });

/** Effect's built-in global flags this CLI offers: no `--wizard`, no `--log-level`. */
export const builtIns = CliConfig.layer({
  builtIns: [GlobalFlag.Help, GlobalFlag.Version, GlobalFlag.Completions],
});
