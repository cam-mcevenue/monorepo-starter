import { Context, Effect, FileSystem, Layer, Path, Terminal } from "effect";
import { Flag, GlobalFlag, Prompt, TerminalCapabilities } from "effect/cli";
import * as RepoCliError from "../RepoCliError.ts";
import * as Args from "./args.ts";

/**
 * The capability to ask the person running the CLI for something. Commands
 * ask through this and never check the terminal themselves: `main` provides
 * the interactive implementation when someone can answer, and otherwise one
 * that fails every question with `MissingInput`, naming the flags and the
 * whole command to run instead.
 */

/** What a question becomes when nobody can answer it. */
export type Unanswerable = ConstructorParameters<typeof RepoCliError.MissingInput>[0];

export type Failure = RepoCliError.MissingInput | RepoCliError.Cancelled;

export interface Choice<A> {
  readonly title: string;
  readonly value: A;
}

export interface Service {
  readonly select: <A>(options: {
    readonly message: string;
    readonly choices: ReadonlyArray<Choice<A>>;
    readonly unanswerable: Unanswerable;
  }) => Effect.Effect<A, Failure>;
  /** `intro` runs before the question, and only when it is asked. */
  readonly text: <R = never>(options: {
    readonly message: string;
    readonly validate: (value: string) => Effect.Effect<string, string>;
    readonly unanswerable: Unanswerable;
    readonly intro?: Effect.Effect<void, never, R>;
  }) => Effect.Effect<string, Failure, R>;
  readonly confirm: (options: {
    readonly message: string;
    readonly unanswerable: Unanswerable;
  }) => Effect.Effect<boolean, Failure>;
}

export class Interaction extends Context.Service<Interaction, Service>()("@repo/cli/Interaction") {}

/**
 * `--no-input`: never prompt; a question fails with `MissingInput` naming the
 * flag to pass. The one flag that decides prompting, whatever the output
 * (`--json` only chooses the format). Read from the raw arguments
 * (`Args.read`), since whether anyone can answer is settled before the
 * command line is parsed; this registration lets the parser accept it and
 * help list it.
 */
export const NoInput = GlobalFlag.Setting(Args.NO_INPUT_FLAG)({
  flag: Flag.Boolean(Args.NO_INPUT_FLAG).pipe(
    Flag.withDescription("Never prompt: fail naming the flag to pass instead (for agents and CI)"),
    Flag.withDefault(false),
  ),
});

/** Effect's prompts, with Ctrl-C as `Cancelled`. */
const interactive = Layer.effect(
  Interaction,
  Effect.gen(function* () {
    const context = yield* Effect.context<FileSystem.FileSystem | Path.Path | Terminal.Terminal>();
    const run = <A>(prompt: Prompt.Prompt<A>) =>
      Prompt.run(prompt).pipe(
        Effect.provideContext(context),
        Effect.mapError(() => new RepoCliError.Cancelled()),
      );
    return Interaction.of({
      select: Effect.fn("Interaction.select")(function* <A>(options: {
        readonly message: string;
        readonly choices: ReadonlyArray<Choice<A>>;
      }) {
        return yield* run(
          Prompt.Select({
            message: options.message,
            choices: options.choices.map(({ title, value }) => ({ title, value })),
          }),
        );
      }),
      text: Effect.fn("Interaction.text")(function* <R>(options: {
        readonly message: string;
        readonly validate: (value: string) => Effect.Effect<string, string>;
        readonly intro?: Effect.Effect<void, never, R>;
      }) {
        if (options.intro !== undefined) {
          yield* options.intro;
        }
        return yield* run(Prompt.String({ message: options.message, validate: options.validate }));
      }),
      confirm: Effect.fn("Interaction.confirm")(function* (options: { readonly message: string }) {
        return yield* run(Prompt.Confirm({ message: options.message, initial: false }));
      }),
    });
  }),
);

/**
 * Every question fails with `MissingInput`. `given` are the global flags the
 * run was given, such as `--json`, which a command's own usage can't see.
 */
const nonInteractive = (given: ReadonlyArray<string>) => {
  /** A refusal under the method's own span, so a trace shows which question it was. */
  const refuse = (method: "select" | "text" | "confirm") =>
    Effect.fn(`Interaction.${method}`)(function* (options: {
      readonly unanswerable: Unanswerable;
    }) {
      return yield* new RepoCliError.MissingInput({
        ...options.unanswerable,
        usage: [options.unanswerable.usage, ...given].join(" "),
      });
    });
  return Layer.succeed(
    Interaction,
    Interaction.of({ select: refuse("select"), text: refuse("text"), confirm: refuse("confirm") }),
  );
};

/**
 * Interactive only when someone can answer, `TerminalCapabilities.canPrompt`
 * (stdin and stdout are terminals), and `--no-input` wasn't given. `--json`
 * only chooses the output: a program reading stdout means stdout isn't a
 * terminal, so it never sees a prompt. Both flags, when given, are kept in
 * the command a refusal suggests.
 */
export const layer = (flags: Args.GlobalFlags) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const { canPrompt } = yield* TerminalCapabilities.TerminalCapabilities;
      return canPrompt && !flags.noInput ? interactive : nonInteractive(Args.toArguments(flags));
    }),
  );
