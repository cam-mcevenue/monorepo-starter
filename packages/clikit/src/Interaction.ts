import { Context, Effect, FileSystem, Layer, Option, Path, Terminal } from "effect";
import { type Command, Prompt, TerminalCapabilities } from "effect/cli";
import * as CliKitError from "./CliKitError.ts";

/**
 * The capability to ask the person running the CLI for something, and the
 * only way a command prompts (ADR-0001). Commands ask through this and never
 * check the terminal themselves: `CliKit.layer` provides the interactive
 * implementation when someone can answer, and otherwise one that fails every
 * question with `MissingInput`, naming the flag that answers it and the whole
 * command to run instead.
 *
 * Asking needs the CLI's `CommandTree`, which `CliKit.withRunMode` provides:
 * a command that asks doesn't compile until the root command has it.
 *
 * Every question names the one flag or argument that answers it, as `--tag`
 * or `<name>`. Mark the parameters a command may ask for with
 * `CliKit.prompted`, so a refusal names every one still missing. A quit at a
 * prompt (Ctrl-C, or the end of input) interrupts the run, which exits 130.
 */

/**
 * The root command, with the run mode's flags, as `CliKit.withRunMode` gives
 * it to every handler. Effect hands a handler only its own input; the command
 * to run instead is read from the whole tree.
 */
export class CommandTree extends Context.Service<CommandTree, Command.Command.Any>()(
  "@camocado/clikit/Interaction/CommandTree",
) {}

/** How a question is asked, whatever its prompt. */
export interface Asking<R = never> {
  /** The flag or argument that answers it, as `--flag` or `<name>`. */
  readonly flag: string;
  /** The values to list when nobody can answer, for a choice. */
  readonly available?: ReadonlyArray<string>;
  /** Runs before the prompt, and only when it is asked, such as an explainer on stderr. */
  readonly intro?: Effect.Effect<void, never, R>;
}

export interface Service {
  /** Ask `prompt` when someone can answer; otherwise fail with `MissingInput`. */
  readonly ask: <A, R = never>(
    prompt: Prompt.Prompt<A>,
    asking: Asking<R>,
  ) => Effect.Effect<A, CliKitError.MissingInput, R | CommandTree>;
}

export class Interaction extends Context.Service<Interaction, Service>()(
  "@camocado/clikit/Interaction",
) {}

/** Effect's prompts, with a quit as an interruption. */
const interactive = Layer.effect(
  Interaction,
  Effect.gen(function* () {
    const context = yield* Effect.context<FileSystem.FileSystem | Path.Path | Terminal.Terminal>();
    return Interaction.of({
      ask: Effect.fn("Interaction.ask")(function* <A, R>(
        prompt: Prompt.Prompt<A>,
        asking: Asking<R>,
      ) {
        if (asking.intro !== undefined) {
          yield* asking.intro;
        }
        return yield* Prompt.run(prompt).pipe(
          Effect.provideContext(context),
          Effect.catchTag("QuitError", () => Effect.interrupt),
        );
      }),
    });
  }),
);

/**
 * Every question fails with `MissingInput`, with `commandToRun` building the
 * command to run instead from the tree and the flag the question names.
 * `undefined` from it means the command asked for a parameter it doesn't
 * have: a bug.
 */
const nonInteractive = (commandToRun: CommandToRun) =>
  Layer.succeed(
    Interaction,
    Interaction.of({
      ask: Effect.fn("Interaction.ask")(function* <A, R>(
        _prompt: Prompt.Prompt<A>,
        asking: Asking<R>,
      ) {
        const usage = commandToRun(yield* CommandTree, asking.flag);
        if (usage === undefined) {
          return yield* Effect.die(new Error(`asked for ${asking.flag}, which the command lacks`));
        }
        return yield* new CliKitError.MissingInput({
          flags: [asking.flag],
          usage,
          ...(asking.available === undefined ? {} : { available: asking.available }),
        });
      }),
    }),
  );

/**
 * Interactive only when someone can answer, `TerminalCapabilities.canPrompt`
 * (stdin and stdout are terminals), and `--no-input` wasn't given. `--json`
 * only chooses the output: a program reading stdout means stdout isn't a
 * terminal, so it never sees a prompt.
 */
/** The command to run instead of answering the question `flag` names, built from `root`. */
export type CommandToRun = (root: Command.Command.Any, flag: string) => string | undefined;

export const layer = (options: {
  readonly noInput: boolean;
  readonly commandToRun: CommandToRun;
}) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const { canPrompt } = yield* TerminalCapabilities.TerminalCapabilities;
      return canPrompt && !options.noInput ? interactive : nonInteractive(options.commandToRun);
    }),
  );

/** A question for a text parameter, as `orAsk` asks it. */
export interface Question<R = never> {
  readonly message: string;
  /** The flag or argument that answers it, as `--flag` or `<name>`. */
  readonly flag: string;
  /** Fails with the sentence to show, and the question is asked again. */
  readonly validate?: (value: string) => Effect.Effect<string, string>;
  /** Runs before the question, and only when it is asked. */
  readonly intro?: Effect.Effect<void, never, R>;
}

/** A text parameter's value when it was given, and otherwise its answer to `question`. */
export const orAsk = Effect.fn("Interaction.orAsk")(function* <R = never>(
  value: Option.Option<string>,
  question: Question<R>,
) {
  if (Option.isSome(value)) {
    return value.value;
  }
  const interaction = yield* Interaction;
  return yield* interaction.ask(
    Prompt.String({
      message: question.message,
      ...(question.validate === undefined ? {} : { validate: question.validate }),
    }),
    {
      flag: question.flag,
      ...(question.intro === undefined ? {} : { intro: question.intro }),
    },
  );
});

/**
 * A choice's value when it was given, and otherwise one picked from
 * `choices`: fails with `EmptyChoices` when there is nothing to pick, naming
 * `what` was looked for, whether or not anyone could pick, and with
 * `MissingInput`, listing the choices, when nobody can pick.
 */
export const orChoose = Effect.fn("Interaction.orChoose")(function* <E, R>(options: {
  readonly provided: Option.Option<string>;
  /** The flag or argument that answers this, as `--flag` or `<name>`. */
  readonly flag: string;
  readonly message: string;
  readonly choices: Effect.Effect<ReadonlyArray<string>, E, R>;
  /** What the choices are, such as `templates`, for `EmptyChoices`. */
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
  return yield* interaction.ask(
    Prompt.Select({
      message: options.message,
      choices: available.map((choice) => ({ title: choice, value: choice })),
    }),
    { flag: options.flag, available },
  );
});
