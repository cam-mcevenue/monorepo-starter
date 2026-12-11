import { Effect, FileSystem, Layer, Path, Terminal } from "effect";
import { type Command, Prompt, TerminalCapabilities } from "effect/cli";
import * as CliKitError from "../CliKitError.ts";
import * as Interaction from "../Interaction.ts";
import * as Spacing from "./spacing.ts";

const interactive = Layer.effect(
  Interaction.Interaction,
  Effect.gen(function* () {
    const context = yield* Effect.context<FileSystem.FileSystem | Path.Path | Terminal.Terminal>();
    const spacing = yield* Spacing.Spacing;
    return Interaction.Interaction.of({
      ask: Effect.fn("Interaction.ask")(function* <A, R>(
        prompt: Prompt.Prompt<A>,
        asking: Interaction.Asking<R>,
      ) {
        return yield* spacing.spaced(
          Effect.andThen(
            asking.intro ?? Effect.void,
            Prompt.run(prompt).pipe(
              Effect.provideContext(context),
              Effect.catchTag("QuitError", () => Effect.interrupt),
            ),
          ),
        );
      }),
    });
  }),
);

const nonInteractive = (commandToRun: CommandToRun) =>
  Layer.succeed(
    Interaction.Interaction,
    Interaction.Interaction.of({
      ask: Effect.fn("Interaction.ask")(function* <A, R>(
        _prompt: Prompt.Prompt<A>,
        asking: Interaction.Asking<R>,
      ) {
        const usage = commandToRun(yield* Interaction.CommandTree, asking.flag);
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
