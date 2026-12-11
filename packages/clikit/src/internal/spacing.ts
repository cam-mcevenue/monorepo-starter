/**
 * Spaces one run's questions as the CLI's `Spacing` sets: blank lines on
 * stderr before each question, and, once a run has asked anything, the
 * separator on stderr after the last answer, before the Result or the error.
 * It reads `Spacing` as it prints, so a CLI provides its own anywhere around
 * `Command.run`.
 */
import { Cause, Console, Context, Effect, Exit, Layer, Option, Ref } from "effect";
import * as Spacing from "../Spacing.ts";

/** The shape of `Spacer`. */
interface Service {
  /** Runs `question` after the CLI's blank lines, and marks the separator as owed after it. */
  readonly spaced: <A, E, R>(question: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
  /** Prints the CLI's separator when a question was answered since it last did. */
  readonly separate: Effect.Effect<void>;
}

/**
 * One run's spacer.
 *
 * A reference, so it adds no requirement to the public types that read it
 * (`Output.command`, `CliKit.withRunMode`): `CliKit.layer` provides the one
 * that spaces, and without it nothing is spaced.
 *
 * @internal
 */
export class Spacer extends Context.Reference<Service>("@camocado/clikit/internal/Spacer", {
  defaultValue: () => ({ spaced: (question) => question, separate: Effect.void }),
}) {}

/**
 * A spacer for one run, owing no separator until a question is answered.
 *
 * @internal
 */
export const make = Effect.gen(function* () {
  const owed = yield* Ref.make(false);
  return Spacer.of({
    spaced: Effect.fn("Spacer.spaced")(function* <A, E, R>(question: Effect.Effect<A, E, R>) {
      const { questionSpacing } = yield* Spacing.Spacing;
      for (let line = 0; line < questionSpacing; line++) {
        yield* Console.error("");
      }
      const answer = yield* question;
      yield* Ref.set(owed, true);
      return answer;
    }),
    separate: Effect.gen(function* () {
      const { resultSeparator } = yield* Spacing.Spacing;
      if ((yield* Ref.getAndSet(owed, false)) && Option.isSome(resultSeparator)) {
        yield* Console.error(resultSeparator.value);
      }
    }),
  });
});

/**
 * `make`, as a layer.
 *
 * @internal
 */
export const layer = Layer.effect(Spacer, make);

/**
 * Prints the separator when a handler fails after a question, before Effect
 * prints the failure. For the root command's `Command.provide`, whose scope
 * closes with the handler, before `Command.run` reports what it failed with.
 * An interruption, such as a quit at a prompt, prints nothing.
 *
 * @internal
 */
export const separateOnFailure = Layer.effectDiscard(
  Effect.gen(function* () {
    const spacer = yield* Spacer;
    yield* Effect.addFinalizer((exit) =>
      Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause) ? spacer.separate : Effect.void,
    );
  }),
);
