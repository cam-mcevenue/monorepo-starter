import { Context, Effect, FileSystem, Layer, Option, Path, Terminal } from "effect";
import { Prompt, TerminalCapabilities } from "effect/cli";
import * as CliKitError from "./CliKitError.ts";

/**
 * The capability to ask the person running the CLI for something, and the
 * only way a command prompts (ADR-0001). Commands ask through this and never
 * check the terminal themselves: `CliKit.run` provides the interactive
 * implementation when someone can answer, and otherwise one that fails every
 * question with `MissingInput`, naming the flag that answers it and the whole
 * command to run instead.
 *
 * Every question names the one flag or argument that answers it, as `--tag`
 * or `<name>`. Mark the parameters a command may ask for with
 * `CliKit.prompted`, so a refusal names every one still missing.
 */

/**
 * A question nobody can answer. A quit at a prompt is no failure: it
 * interrupts the run, as Effect's own prompts do, and the run exits 130.
 */
export type Failure = CliKitError.MissingInput;

export interface Choice<A> {
  readonly title: string;
  readonly value: A;
}

export interface Select<A> {
  readonly message: string;
  /** The flag or argument that answers this, as `--flag` or `<name>`. */
  readonly flag: string;
  readonly choices: ReadonlyArray<Choice<A>>;
}

export interface Text<R = never> {
  readonly message: string;
  /** The flag or argument that answers this, as `--flag` or `<name>`. */
  readonly flag: string;
  /** Fails with the sentence to show, and the question is asked again. */
  readonly validate?: (value: string) => Effect.Effect<string, string>;
  /** Runs before the question, and only when it is asked. */
  readonly intro?: Effect.Effect<void, never, R>;
}

export interface Confirm {
  readonly message: string;
  /** The flag that answers this, as `--flag`. */
  readonly flag: string;
}

export interface Service {
  readonly select: <A>(question: Select<A>) => Effect.Effect<A, Failure>;
  readonly text: <R = never>(question: Text<R>) => Effect.Effect<string, Failure, R>;
  readonly confirm: (question: Confirm) => Effect.Effect<boolean, Failure>;
  /** A parameter's value when it was given, and otherwise its answer to `question`. */
  readonly orAsk: <R = never>(
    value: Option.Option<string>,
    question: Text<R>,
  ) => Effect.Effect<string, Failure, R>;
}

export class Interaction extends Context.Service<Interaction, Service>()(
  "@camocado/clikit/Interaction",
) {}

/** The service from its three questions, with `orAsk` asking `text`. */
const make = (questions: Omit<Service, "orAsk">): Service => ({
  ...questions,
  orAsk: Effect.fn("Interaction.orAsk")(function* <R>(
    value: Option.Option<string>,
    question: Text<R>,
  ) {
    return Option.isSome(value) ? value.value : yield* questions.text(question);
  }),
});

/** Effect's prompts, with a quit (Ctrl-C, or the end of input) as an interruption. */
const interactive = Layer.effect(
  Interaction,
  Effect.gen(function* () {
    const context = yield* Effect.context<FileSystem.FileSystem | Path.Path | Terminal.Terminal>();
    const run = <A>(prompt: Prompt.Prompt<A>) =>
      Prompt.run(prompt).pipe(
        Effect.provideContext(context),
        Effect.catchTag("QuitError", () => Effect.interrupt),
      );
    return Interaction.of(
      make({
        select: Effect.fn("Interaction.select")(function* <A>(question: Select<A>) {
          return yield* run(
            Prompt.Select({
              message: question.message,
              choices: question.choices.map(({ title, value }) => ({ title, value })),
            }),
          );
        }),
        text: Effect.fn("Interaction.text")(function* <R>(question: Text<R>) {
          if (question.intro !== undefined) {
            yield* question.intro;
          }
          return yield* run(
            Prompt.String({
              message: question.message,
              ...(question.validate === undefined ? {} : { validate: question.validate }),
            }),
          );
        }),
        confirm: Effect.fn("Interaction.confirm")(function* (question: Confirm) {
          return yield* run(Prompt.Confirm({ message: question.message, initial: false }));
        }),
      }),
    );
  }),
);

/**
 * Every question fails with `MissingInput`, with `commandToRun` building the
 * command to run instead from the flag the question names. `undefined` from
 * it means the command asked for a parameter it doesn't have: a bug.
 */
const nonInteractive = (commandToRun: (flag: string) => string | undefined) => {
  /** A refusal under the method's own span, so a trace shows which question it was. */
  const refuse = (method: "select" | "text" | "confirm") =>
    Effect.fn(`Interaction.${method}`)(function* (question: {
      readonly flag: string;
      readonly choices?: ReadonlyArray<Choice<unknown>>;
    }) {
      const usage = commandToRun(question.flag);
      if (usage === undefined) {
        return yield* Effect.die(new Error(`asked for ${question.flag}, which the command lacks`));
      }
      return yield* new CliKitError.MissingInput({
        flags: [question.flag],
        usage,
        ...(question.choices === undefined
          ? {}
          : { available: question.choices.map((choice) => choice.title) }),
      });
    });
  return Layer.succeed(
    Interaction,
    Interaction.of(
      make({ select: refuse("select"), text: refuse("text"), confirm: refuse("confirm") }),
    ),
  );
};

/**
 * Interactive only when someone can answer, `TerminalCapabilities.canPrompt`
 * (stdin and stdout are terminals), and `--no-input` wasn't given. `--json`
 * only chooses the output: a program reading stdout means stdout isn't a
 * terminal, so it never sees a prompt.
 */
export const layer = (options: {
  readonly noInput: boolean;
  readonly commandToRun: (flag: string) => string | undefined;
}) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const { canPrompt } = yield* TerminalCapabilities.TerminalCapabilities;
      return canPrompt && !options.noInput ? interactive : nonInteractive(options.commandToRun);
    }),
  );

/**
 * A value given, or one picked from `choices` when it wasn't: fails with
 * `EmptyChoices` when there is nothing to pick, naming `what` was looked
 * for, whether or not anyone could pick, and with `MissingInput` when nobody
 * can pick.
 */
export const resolveChoice = Effect.fnUntraced(function* <E, R>(options: {
  readonly provided: Option.Option<string>;
  /** The flag or argument that answers this, as `--flag` or `<name>`. */
  readonly flag: string;
  readonly message: string;
  readonly choices: Effect.Effect<ReadonlyArray<string>, E, R>;
  readonly what: string;
}) {
  if (Option.isSome(options.provided)) {
    return options.provided.value;
  }
  const available = yield* options.choices;
  if (available.length === 0) {
    return yield* new CliKitError.EmptyChoices({ what: options.what });
  }
  const interaction = yield* Interaction;
  return yield* interaction.select({
    message: options.message,
    flag: options.flag,
    choices: available.map((choice) => ({ title: choice, value: choice })),
  });
});
