import { Console, Data, Effect, Exit, Option, Predicate, Ref, Runtime, Schema } from "effect";
import { CliConfig, CliError, CliOutput, GlobalFlag, HelpDoc } from "effect/cli";
import * as CliKitError from "../CliKitError.ts";
import * as Message from "../Message.ts";
import * as Print from "./print.ts";

/**
 * How `CliKit.run` reports what a command didn't print: a failure, as text on
 * stderr or as one JSON value on stdout, and Effect's own help and version
 * output. A failure then reaches the runtime as `Reported`, which carries
 * only the exit code.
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

/** Print a failure, as text on stderr or as one JSON value on stdout, and end the run with `exitCode`. */
export const fail = Effect.fnUntraced(function* (
  error: unknown,
  context: { readonly json: boolean; readonly exitCode: number },
) {
  const text = sentence(error);
  if (context.json) {
    yield* Print.json(yield* encodeError(error, Message.plain(text)));
  } else if (CliKitError.isCliKitError(error) && error.kind === "cancelled") {
    // Nothing went wrong: the person stopped it.
    yield* Console.error(Message.plain(text));
  } else {
    if (CliKitError.hasPartialResult(error)) {
      yield* Print.lines({ stdout: error[CliKitError.partialResult], stderr: [] });
    }
    const relative = yield* Print.fromCurrentDirectory;
    const stderrColor = yield* Print.colorOnStderr;
    const heading = stderrColor ? "\x1b[1m\x1b[31mERROR\x1b[0m" : "ERROR";
    yield* Console.error(
      `\n${heading}\n  ${Message.render(text, { colors: stderrColor, relative })}`,
    );
  }
  return yield* new Reported({ exitCode: context.exitCode, error });
});

/**
 * Help Effect showed without being asked, held until `CliKit.run` knows why:
 * Effect shows the same implicit help for a command line that doesn't parse
 * and for a command chosen without a handler.
 */
export type HeldHelp = Ref.Ref<Option.Option<HelpDoc.HelpDoc>>;

/** A command's help, and any parse errors, on stderr: commentary on a failure. */
const printHelp = Effect.fnUntraced(function* (options: {
  readonly helpDoc: HelpDoc.HelpDoc;
  readonly errors: ReadonlyArray<CliError.NonShowHelpErrors>;
}) {
  const stderrColor = yield* Print.colorOnStderr;
  const formatter = CliOutput.defaultFormatter({ colors: stderrColor });
  yield* Console.error(formatter.formatHelpDoc(options.helpDoc));
  if (options.errors.length > 0) {
    yield* Console.error(formatter.formatErrors(options.errors));
  }
});

/**
 * Effect's CLI output, routed by the stdout rule: a requested `--help` or
 * `--version` is the answer, so stdout; any other help is commentary, so
 * stderr, and under `--json` nothing, since the error printed as JSON
 * carries the failure. Implicit help is held rather than printed, for
 * `printHeldHelp`.
 */
export const presenter = (options: { readonly json: boolean; readonly heldHelp: HeldHelp }) =>
  CliOutput.layerPresenter({
    present: (event) =>
      event._tag === "Version" || (event._tag === "Help" && event.reason === "Requested")
        ? CliOutput.defaultPresenter.present(event)
        : options.json
          ? Effect.void
          : event._tag === "Help"
            ? Ref.set(options.heldHelp, Option.some(event.helpDoc))
            : printHelp({ helpDoc: event.helpDoc, errors: event.errors }),
  });

/** The held help on stderr, for a command line that didn't parse: it shows what's accepted. */
export const printHeldHelp = (heldHelp: HeldHelp) =>
  Ref.get(heldHelp).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.void,
        onSome: (helpDoc) => printHelp({ helpDoc, errors: [] }),
      }),
    ),
  );

/** Effect's built-in global flags this CLI offers: no `--wizard`, no `--log-level`. */
export const builtInFlags = [GlobalFlag.Help, GlobalFlag.Version, GlobalFlag.Completions];

/** Configures Effect with `builtInFlags`. */
export const builtIns = CliConfig.layer({ builtIns: builtInFlags });
