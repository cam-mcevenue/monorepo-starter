import { Context, Effect, FileSystem, Layer, Path, Terminal } from "effect";
import { Prompt, TerminalCapabilities } from "effect/cli";
import * as RepoCliError from "../RepoCliError.ts";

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
      select: (options) =>
        run(
          Prompt.Select({
            message: options.message,
            choices: options.choices.map(({ title, value }) => ({ title, value })),
          }),
        ),
      text: (options) =>
        Effect.andThen(
          options.intro ?? Effect.void,
          run(Prompt.String({ message: options.message, validate: options.validate })),
        ),
      confirm: (options) => run(Prompt.Confirm({ message: options.message, initial: false })),
    });
  }),
);

/**
 * Every question fails with `MissingInput`. `given` are the global flags the
 * run was given, such as `--json`, which a command's own usage can't see.
 */
const nonInteractive = (given: ReadonlyArray<string>) => {
  const refuse = ({ unanswerable }: { readonly unanswerable: Unanswerable }) =>
    Effect.fail(
      new RepoCliError.MissingInput({
        ...unanswerable,
        usage: [unanswerable.usage, ...given].join(" "),
      }),
    );
  return Layer.succeed(
    Interaction,
    Interaction.of({ select: refuse, text: refuse, confirm: refuse }),
  );
};

/**
 * Interactive only when someone can answer, `TerminalCapabilities.canPrompt`
 * (stdin and stdout are terminals), and `--no-input` wasn't given. `--json`
 * only chooses the output: a program reading stdout means stdout isn't a
 * terminal, so it never sees a prompt. Both flags, when given, are kept in
 * the command a refusal suggests.
 */
export const layer = (options: { readonly json: boolean; readonly noInput: boolean }) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const { canPrompt } = yield* TerminalCapabilities.TerminalCapabilities;
      const given = [
        ...(options.json ? ["--json"] : []),
        ...(options.noInput ? ["--no-input"] : []),
      ];
      return canPrompt && !options.noInput ? interactive : nonInteractive(given);
    }),
  );
