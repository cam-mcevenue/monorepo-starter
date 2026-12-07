import { Effect, Schema } from "effect";
import * as Message from "./Message.ts";
import * as Print from "./internal/print.ts";
import * as RunMode from "./internal/run-mode.ts";

/**
 * How a command prints. A command returns its result; this prints it, once,
 * at the edge: as text, or under `--json` as one JSON value, the result
 * itself. stdout carries the answer, stderr the commentary. Paths stay
 * absolute in JSON; in text they render relative to the current directory.
 * Failures pass on to `CliKit.run`, which prints them.
 */

/** Text for each stream. */
export type Lines = Print.Lines;

/** How text mode shows a command's result. */
export type Text<A> = (result: A) => Lines;

/** Commentary on stderr, such as what a prompt is about to ask. */
export const note = (message: Message.Message) =>
  Print.printLines({ stdout: [], stderr: [message] });

/**
 * Run a command's handler and print what it returns: under `--json` the
 * result alone, encoded with `result`. Its failures pass on untouched, so
 * the command's type keeps their tags, and `CliKit.run` prints them.
 */
export const command =
  <S extends Schema.Top>(options: { readonly result: S; readonly text: Text<S["Type"]> }) =>
  <E, R>(handler: Effect.Effect<S["Type"], E, R>) =>
    Effect.gen(function* () {
      const json = yield* RunMode.Json;
      const result = yield* handler;
      if (json) {
        return yield* Print.printJson(
          yield* Schema.encodeUnknownEffect(options.result)(result).pipe(Effect.orDie),
        );
      }
      yield* Print.printLines(options.text(result));
    });
