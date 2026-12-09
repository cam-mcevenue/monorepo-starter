import { Console, Effect, Schema } from "effect";
import * as RunMode from "./internal/run-mode.ts";

/**
 * How a command prints its Result. A command returns its Result; this prints
 * it, once, at the edge: under `--json` as one JSON value, the Result itself,
 * and otherwise as the command's text. Both go to stdout, which carries only
 * the Result: a command prints advice, such as what to run next, on stderr
 * itself with `Console.error`. Failures pass on untouched, for Effect to
 * print: a failure is never a Result, so under `--json` it goes to stderr as
 * text like any other.
 */

/**
 * How text mode shows a command's Result: its lines for stdout. An effect, so
 * it can read `Style` and whatever else the command provides.
 */
export type Text<A, R = never> = (result: A) => Effect.Effect<ReadonlyArray<string>, never, R>;

/**
 * Run a command's handler and print what it returns: under `--json` the
 * Result alone, encoded with `result`, and otherwise its `text`. Its failures
 * pass on untouched, so the command's type keeps their tags, and Effect
 * prints them.
 */
export const command =
  <S extends Schema.Top, RT = never>(options: {
    readonly result: S;
    readonly text: Text<S["Type"], RT>;
  }) =>
  <E, R>(handler: Effect.Effect<S["Type"], E, R>) =>
    Effect.gen(function* () {
      const json = yield* RunMode.Json;
      const result = yield* handler;
      if (json) {
        const encoded = yield* Schema.encodeUnknownEffect(options.result)(result).pipe(
          Effect.orDie,
        );
        return yield* Console.log(JSON.stringify(encoded, null, 2));
      }
      for (const line of yield* options.text(result)) {
        yield* Console.log(line);
      }
    });
