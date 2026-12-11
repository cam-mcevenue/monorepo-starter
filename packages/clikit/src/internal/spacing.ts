/**
 * How questions stand apart from what's around them: a blank line on stderr
 * before each question, and, once a run has asked anything, `---` on stderr
 * after the last answer, before the Result or the error. stdout never sees
 * either, and a run that asks nothing prints as it would without them.
 */
import { Cause, Console, Context, Effect, Exit, Layer, Ref } from "effect";

/** The shape of `Spacing`. */
interface Service {
  /** Runs `question`, after a blank line, and marks that `---` is owed after it. */
  readonly spaced: <A, E, R>(question: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
  /** Prints `---` when a question was answered since it last did. */
  readonly separate: Effect.Effect<void>;
}

/**
 * The spacing of one run's questions.
 *
 * A reference, so it adds no requirement to the public types that read it
 * (`Output.command`, `CliKit.withRunMode`): `CliKit.layer` provides the one
 * that spaces, and without it nothing is spaced.
 *
 * @internal
 */
export const Spacing = Context.Reference<Service>("@camocado/clikit/internal/Spacing", {
  defaultValue: () => ({ spaced: (question) => question, separate: Effect.void }),
});

/**
 * The spacing for one run, owing no `---` until a question is answered.
 *
 * @internal
 */
export const make = Effect.gen(function* () {
  const owed = yield* Ref.make(false);
  return Spacing.of({
    spaced: (question) =>
      Console.error("").pipe(
        Effect.andThen(question),
        Effect.tap(() => Ref.set(owed, true)),
      ),
    separate: Effect.flatMap(Ref.getAndSet(owed, false), (isOwed) =>
      isOwed ? Console.error("---") : Effect.void,
    ),
  });
});

/**
 * `make`, as a layer.
 *
 * @internal
 */
export const layer = Layer.effect(Spacing, make);

/**
 * Prints `---` when a handler fails after a question, before Effect prints
 * the failure. For the root command's `Command.provide`, whose scope closes
 * with the handler, before `Command.run` reports what it failed with.
 * An interruption, such as a quit at a prompt, prints nothing.
 *
 * @internal
 */
export const separateOnFailure = Layer.effectDiscard(
  Effect.gen(function* () {
    const spacing = yield* Spacing;
    yield* Effect.addFinalizer((exit) =>
      Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause) ? spacing.separate : Effect.void,
    );
  }),
);
