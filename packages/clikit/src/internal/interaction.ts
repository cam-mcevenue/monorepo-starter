import { Effect, FileSystem, Layer, Path, Terminal } from "effect";
import { type Command, type Param, Prompt, TerminalCapabilities } from "effect/cli";
import * as CliKitError from "../CliKitError.ts";
import * as Interaction from "../Interaction.ts";
import { spellings } from "./command-to-run.ts";
import * as Spacer from "./spacing.ts";

/**
 * The parameter a question names, as `--flag` or `<name>`; a defect naming
 * every name it has when that isn't one, however the question is asked.
 */
const onlySpelling = (param: Param.Any) => {
  const names = spellings(param);
  const [only, ...more] = names;
  if (only === undefined) {
    return Effect.die(new Error("asked for a parameter with no name"));
  }
  return more.length === 0
    ? Effect.succeed(only)
    : Effect.die(
        new Error(`asked for ${names.join(" or ")}, one parameter with ${names.length} names`),
      );
};

const interactive = Layer.effect(
  Interaction.Interaction,
  Effect.gen(function* () {
    const context = yield* Effect.context<FileSystem.FileSystem | Path.Path | Terminal.Terminal>();
    const spacer = yield* Spacer.Spacer;
    return Interaction.Interaction.of({
      ask: Effect.fn("Interaction.ask")(function* <A, R>(
        prompt: Prompt.Prompt<A>,
        asking: Interaction.Asking<R>,
      ) {
        yield* onlySpelling(asking.param);
        return yield* spacer.spaced(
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
        const spelling = yield* onlySpelling(asking.param);
        const usage = commandToRun(yield* Interaction.CommandTree, spelling);
        if (usage === undefined) {
          return yield* Effect.die(new Error(`asked for ${spelling}, which the command lacks`));
        }
        return yield* new CliKitError.MissingInput({
          flags: [spelling],
          usage,
          ...(asking.available === undefined ? {} : { available: asking.available }),
        });
      }),
    }),
  );

/**
 * Builds the command to run instead of answering the question `asked` names,
 * from `root`.
 *
 * @internal
 */
export type CommandToRun = (root: Command.Command.Any, asked: string) => string | undefined;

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
