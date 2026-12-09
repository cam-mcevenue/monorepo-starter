/**
 * The capability to ask the person running the CLI for something, and the
 * only way a command prompts (ADR-0001).
 *
 * Commands ask through this and never check the terminal themselves.
 * `CliKit.layer` provides the interactive implementation when someone can
 * answer. Otherwise it provides one that fails every question with
 * `MissingInput`, naming the flag that answers it and the whole command to
 * run instead.
 *
 * Asking needs the CLI's `CommandTree`, which `CliKit.withRunMode` provides:
 * a command that asks doesn't compile until the root command has it.
 *
 * Every question names the one flag or argument that answers it, as `--tag`
 * or `<name>`. Mark the parameters a command may ask for with
 * `CliKit.prompted`, so a refusal names every one still missing. A quit at a
 * prompt (Ctrl-C, or the end of input) interrupts the run, which exits 130.
 *
 * @since 1.0.0
 */
import { Context, Effect, FileSystem, Layer, Option, Path, Terminal } from "effect";
import { type Command, Prompt, TerminalCapabilities } from "effect/cli";
import * as CliKitError from "./CliKitError.ts";

/**
 * The root command, with the run mode's flags, as `CliKit.withRunMode` gives
 * it to every handler.
 *
 * **Details**
 *
 * Effect hands a handler only its own input, so the command to run instead is
 * read from the whole tree. A command never reads it itself: `Interaction`
 * does, when nobody can answer a question.
 *
 * @category services
 * @since 1.0.0
 */
export class CommandTree extends Context.Service<CommandTree, Command.Command.Any>()(
  "@camocado/clikit/Interaction/CommandTree",
) {}

/**
 * How a question is asked, whatever its prompt.
 *
 * @category models
 * @since 1.0.0
 */
export interface Asking<R = never> {
  /** The flag or argument that answers it, as `--flag` or `<name>`. */
  readonly flag: string;
  /** The values to list when nobody can answer, for a choice. */
  readonly available?: ReadonlyArray<string>;
  /** Runs before the prompt, and only when it is asked, such as an explainer on stderr. */
  readonly intro?: Effect.Effect<void, never, R>;
}

/**
 * The shape of the `Interaction` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Ask `prompt` when someone can answer; otherwise fail with `MissingInput`. */
  readonly ask: <A, R = never>(
    prompt: Prompt.Prompt<A>,
    asking: Asking<R>,
  ) => Effect.Effect<A, CliKitError.MissingInput, R | CommandTree>;
}

/**
 * Asks the person running the CLI for a value.
 *
 * **When to use**
 *
 * Use `orAsk` and `orChoose` for a parameter that wasn't given. Use `ask`
 * directly only for a prompt they don't cover.
 *
 * **Example** (Asking for confirmation)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Prompt } from "effect/cli"
 * import * as Interaction from "@camocado/clikit/Interaction"
 *
 * const confirm = Effect.gen(function* () {
 *   const interaction = yield* Interaction.Interaction
 *   return yield* interaction.ask(Prompt.Confirm({ message: "Remove it?" }), { flag: "--yes" })
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Interaction extends Context.Service<Interaction, Service>()(
  "@camocado/clikit/Interaction",
) {}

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
 * Builds the command to run instead of answering the question `flag` names,
 * from `root`.
 *
 * @internal
 */
export type CommandToRun = (root: Command.Command.Any, flag: string) => string | undefined;

/**
 * The `Interaction` for this run.
 *
 * **Details**
 *
 * It is interactive only when someone can answer: stdin and stdout are
 * terminals (`TerminalCapabilities.canPrompt`) and `--no-input` wasn't given.
 * `--json` only chooses the output. A program reading stdout means stdout
 * isn't a terminal, so it never sees a prompt.
 *
 * @internal
 */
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

/**
 * A question for a text parameter, as `orAsk` asks it.
 *
 * @category models
 * @since 1.0.0
 */
export interface Question<R = never> {
  /** The question shown at the prompt. */
  readonly message: string;
  /** The flag or argument that answers it, as `--flag` or `<name>`. */
  readonly flag: string;
  /** Fails with the sentence to show, and the question is asked again. */
  readonly validate?: (value: string) => Effect.Effect<string, string>;
  /** Runs before the question, and only when it is asked. */
  readonly intro?: Effect.Effect<void, never, R>;
}

/**
 * Returns a text parameter's value when it was given, and otherwise asks
 * `question`.
 *
 * **When to use**
 *
 * Use for an optional text flag or argument the command can't run without.
 *
 * **Details**
 *
 * When nobody can answer, it fails with `MissingInput`. A `validate` failure
 * shows its sentence and asks again.
 *
 * **Example** (Asking for a missing name)
 *
 * ```ts
 * import { Option } from "effect"
 * import * as Interaction from "@camocado/clikit/Interaction"
 *
 * declare const given: Option.Option<string>
 *
 * const name = Interaction.orAsk(given, { message: "Package name?", flag: "<name>" })
 * ```
 *
 * @category utils
 * @since 1.0.0
 */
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
 * Returns a choice's value when it was given, and otherwise one picked from
 * `choices`.
 *
 * **When to use**
 *
 * Use for an optional flag whose values are only known when the command runs,
 * such as the templates or packages in the repo.
 *
 * **Details**
 *
 * `choices` runs only when no value was given. When it comes up empty, this
 * fails with `EmptyChoices`, naming `what` was looked for, whether or not
 * anyone could pick. When nobody can pick, it fails with `MissingInput`,
 * listing the choices.
 *
 * **Example** (Choosing a template)
 *
 * ```ts
 * import { Effect, Option } from "effect"
 * import * as Interaction from "@camocado/clikit/Interaction"
 *
 * declare const given: Option.Option<string>
 *
 * const template = Interaction.orChoose({
 *   provided: given,
 *   flag: "--template",
 *   message: "Which template?",
 *   choices: Effect.succeed(["pkg-effect"]),
 *   what: "templates"
 * })
 * ```
 *
 * @category utils
 * @since 1.0.0
 */
export const orChoose = Effect.fn("Interaction.orChoose")(function* <E, R>(options: {
  /** The value given on the command line, if any. */
  readonly provided: Option.Option<string>;
  /** The flag or argument that answers this, as `--flag` or `<name>`. */
  readonly flag: string;
  /** The question shown at the prompt. */
  readonly message: string;
  /** The values to pick from, read only when no value was given. */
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
