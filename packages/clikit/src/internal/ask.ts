import { Effect, FileSystem, Layer, Path, Terminal } from "effect";
import { type Command, type Param, Prompt, TerminalCapabilities } from "effect/cli";
import * as CliKitError from "../CliKitError.ts";
import * as Ask from "../Ask.ts";
import { type Named, onlyName, spell } from "./command-to-run.ts";
import * as Spacer from "./spacing.ts";

/**
 * The parameter a question names, and the command to run instead of asking
 * it; a defect when the parameter hasn't one name or the command being run
 * lacks it, whether or not anyone could answer.
 */
const checked = (commandToRun: CommandToRun) =>
  Effect.fnUntraced(function* (param: Param.Any) {
    const named = yield* onlyName(param);
    const usage = commandToRun(yield* Ask.CommandTree, named);
    if (usage === undefined) {
      return yield* Effect.die(new Error(`asked for ${spell(named)}, which the command lacks`));
    }
    return { named, usage };
  });

const interactive = (commandToRun: CommandToRun) =>
  Layer.effect(
    Ask.Ask,
    Effect.gen(function* () {
      const context = yield* Effect.context<
        FileSystem.FileSystem | Path.Path | Terminal.Terminal
      >();
      const spacer = yield* Spacer.Spacer;
      return Ask.Ask.of({
        ask: Effect.fn("Ask.ask")(function* <A, R>(options: Ask.PromptOptions<A, R>) {
          yield* checked(commandToRun)(options.param);
          return yield* spacer.spaced(
            Effect.andThen(
              options.intro ?? Effect.void,
              Prompt.run(options.prompt).pipe(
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
    Ask.Ask,
    Ask.Ask.of({
      ask: Effect.fn("Ask.ask")(function* <A, R>(
        options: Ask.PromptOptions<A, R> & { readonly available?: ReadonlyArray<string> },
      ) {
        const { named, usage } = yield* checked(commandToRun)(options.param);
        return yield* new CliKitError.MissingInput({
          param: named.name,
          kind: named.kind,
          usage,
          ...(options.available === undefined ? {} : { available: options.available }),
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
export type CommandToRun = (root: Command.Command.Any, asked: Named) => string | undefined;

/**
 * The `Ask` service for this run.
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
      return canPrompt && !options.noInput
        ? interactive(options.commandToRun)
        : nonInteractive(options.commandToRun);
    }),
  );
