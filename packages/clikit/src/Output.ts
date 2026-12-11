/**
 * How a command prints its Result.
 *
 * A command returns its Result, and this prints it once, at the edge: under
 * `--json` as one JSON value, the Result itself, and otherwise as the
 * command's text. Both go to stdout, which carries only the Result. Advice,
 * such as what to run next, is a function of the Result too: this prints it
 * on stderr after the Result, so a command never prints it out of order.
 *
 * Failures pass on untouched, for Effect to print. A failure is never a
 * Result, so under `--json` it goes to stderr as text like any other.
 *
 * @since 1.0.0
 */
import { Console, Effect, Schema } from "effect";
import * as RunMode from "./internal/run-mode.ts";
import * as Spacer from "./internal/spacing.ts";

/**
 * Lines a command shows for its Result: its text for stdout in text mode, or
 * its advice for stderr in both modes.
 *
 * **Details**
 *
 * It returns an effect, so it can read `Style` and whatever else the command
 * provides.
 *
 * @category models
 * @since 1.0.0
 */
export type Text<A, R = never> = (result: A) => Effect.Effect<ReadonlyArray<string>, never, R>;

/**
 * Runs a command's handler and prints what it returns.
 *
 * **When to use**
 *
 * Pipe every command handler that has a Result through it, so `--json` works
 * the same on every command.
 *
 * **Details**
 *
 * Under `--json` it prints the Result alone, encoded with `result`, and
 * otherwise the lines `text` returns. Then, in both modes, it prints the lines
 * `advice` returns on stderr, so what to do next always follows the Result it
 * is about, and stdout keeps the Result alone. The handler's failures pass on
 * untouched, with no advice, so the command's type keeps their tags, and
 * Effect prints them.
 *
 * **Example** (A command with a Result)
 *
 * ```ts
 * import { Effect, Schema } from "effect"
 * import * as Output from "@camocado/clikit/Output"
 *
 * const Greeting = Schema.Struct({ name: Schema.String })
 *
 * const handler = Effect.succeed({ name: "widget" }).pipe(
 *   Output.command({
 *     result: Greeting,
 *     text: (greeting) => Effect.succeed([`Hello, ${greeting.name}`]),
 *     advice: (greeting) => Effect.succeed([`Next: greet ${greeting.name} again`])
 *   })
 * )
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const command =
  <S extends Schema.Top, RT = never, RA = never>(options: {
    readonly result: S;
    readonly text: Text<S["Type"], RT>;
    /** Lines for stderr after the Result, such as what to do next; none when omitted. */
    readonly advice?: Text<S["Type"], RA>;
  }) =>
  <E, R>(handler: Effect.Effect<S["Type"], E, R>) =>
    Effect.gen(function* () {
      const json = yield* RunMode.Json;
      const result = yield* handler;
      const spacer = yield* Spacer.Spacer;
      yield* spacer.separate;
      if (json) {
        const encoded = yield* Schema.encodeUnknownEffect(options.result)(result).pipe(
          Effect.orDie,
        );
        yield* Console.log(JSON.stringify(encoded, null, 2));
      } else {
        for (const line of yield* options.text(result)) {
          yield* Console.log(line);
        }
      }
      for (const line of options.advice === undefined ? [] : yield* options.advice(result)) {
        yield* Console.error(line);
      }
    });
