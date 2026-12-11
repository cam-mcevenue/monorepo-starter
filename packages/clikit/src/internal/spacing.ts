/**
 * Spaces one run's questions as the CLI's `Spacing` sets, as one block on
 * stderr: padding before the first question, a gap before each later one,
 * and, once a run has asked anything, the block closed after the last answer,
 * before the Result or the error, with padding, the separator, and padding
 * below it. It reads `Spacing` as it prints, so a CLI provides its own
 * anywhere around `Command.run`.
 */
import { Cause, Console, Context, Data, Effect, Exit, Layer, Option, Ref } from "effect";
import * as Spacing from "../Spacing.ts";

/** The shape of `Spacer`. */
interface Service {
  /** Runs `question` after the padding or gap before it, leaving the block open after it. */
  readonly spaced: <A, E, R>(question: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
  /** Closes the block when it is open: its bottom padding, the separator, and the padding below it. */
  readonly close: Effect.Effect<void>;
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
  defaultValue: () => ({ spaced: (question) => question, close: Effect.void }),
}) {}

/** Where a run's question block is: not begun, open after an answer, or closed. */
type Block = Data.TaggedEnum<{
  NotBegun: {};
  Open: {};
  Closed: {};
}>;
const Block = Data.taggedEnum<Block>();

/** `count` blank lines on stderr. */
const blankLines = Effect.fnUntraced(function* (count: number) {
  for (let line = 0; line < count; line++) {
    yield* Console.error("");
  }
});

/**
 * A spacer for one run, its block not begun.
 *
 * @internal
 */
export const make = Effect.gen(function* () {
  const block = yield* Ref.make<Block>(Block.NotBegun());
  return Spacer.of({
    spaced: Effect.fn("Spacer.spaced")(function* <A, E, R>(question: Effect.Effect<A, E, R>) {
      const spacing = yield* Spacing.Spacing;
      yield* blankLines(
        Block.$is("NotBegun")(yield* Ref.get(block))
          ? spacing.questionTopPadding
          : spacing.questionGap,
      );
      const answer = yield* question;
      yield* Ref.set(block, Block.Open());
      return answer;
    }),
    close: Effect.gen(function* () {
      if (!Block.$is("Open")(yield* Ref.getAndSet(block, Block.Closed()))) {
        return;
      }
      const spacing = yield* Spacing.Spacing;
      yield* blankLines(spacing.questionBottomPadding);
      if (Option.isSome(spacing.resultSeparator)) {
        yield* Console.error(spacing.resultSeparator.value);
        yield* blankLines(spacing.resultSeparatorBottomPadding);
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
 * Closes the block when a handler fails after a question, before Effect
 * prints the failure. For the root command's `Command.provide`, whose scope
 * closes with the handler, before `Command.run` reports what it failed with.
 * An interruption, such as a quit at a prompt, prints nothing.
 *
 * @internal
 */
export const closeOnFailure = Layer.effectDiscard(
  Effect.gen(function* () {
    const spacer = yield* Spacer;
    yield* Effect.addFinalizer((exit) =>
      Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause) ? spacer.close : Effect.void,
    );
  }),
);
