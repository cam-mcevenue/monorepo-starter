import { Effect, FileSystem, Layer, Path, Terminal } from "effect";
import { type Command, type Param, Prompt as EffectPrompt, TerminalCapabilities } from "effect/cli";
import * as CliKitError from "../CliKitError.ts";
import * as Ask from "../Ask.ts";
import * as CommandToRun from "./command-to-run.ts";
import * as Spacer from "./spacing.ts";

/**
 * The parameter a question names, and the command to run instead of asking
 * it; a defect when the parameter hasn't one name or the command being run
 * lacks it, whether or not anyone could answer.
 */
const resolveAsked = (buildCommandToRun: BuildCommandToRun) =>
  Effect.fnUntraced(function* (param: Param.Any) {
    const named = yield* CommandToRun.onlyName(param);
    const usage = yield* buildCommandToRun(yield* Ask.CommandTree, named);
    if (usage === undefined) {
      return yield* Effect.die(
        new Error(`asked for ${CommandToRun.spell(named)}, which the command lacks`),
      );
    }
    return { named, usage };
  });

const interactive = (buildCommandToRun: BuildCommandToRun) =>
  Layer.effect(
    Ask.Ask,
    Effect.gen(function* () {
      const context = yield* Effect.context<
        FileSystem.FileSystem | Path.Path | Terminal.Terminal
      >();
      const spacer = yield* Spacer.Spacer;
      const resolve = resolveAsked(buildCommandToRun);
      return Ask.Ask.of({
        check: (param) => Effect.asVoid(resolve(param)),
        ask: Effect.fn("Ask.ask")(function* <A, R>(options: Ask.PromptOptions<A, R>) {
          yield* resolve(options.param);
          return yield* spacer.spaced(
            Effect.andThen(
              options.intro ?? Effect.void,
              EffectPrompt.run(options.prompt).pipe(
                Effect.provideContext(context),
                Effect.catchTag("QuitError", () => Effect.interrupt),
              ),
            ),
          );
        }),
      });
    }),
  );

const nonInteractive = (buildCommandToRun: BuildCommandToRun) => {
  const resolve = resolveAsked(buildCommandToRun);
  return Layer.succeed(
    Ask.Ask,
    Ask.Ask.of({
      check: (param) => Effect.asVoid(resolve(param)),
      ask: Effect.fn("Ask.ask")(function* <A, R>(
        options: Ask.PromptOptions<A, R> & { readonly available?: ReadonlyArray<string> },
      ) {
        const { named, usage } = yield* resolve(options.param);
        return yield* new CliKitError.MissingInput({
          param: named.name,
          kind: named.kind,
          usage,
          ...(options.available === undefined ? {} : { available: options.available }),
        });
      }),
    }),
  );
};

/**
 * Builds the command to run instead of answering the question `asked` names,
 * from `root`.
 *
 * @internal
 */
export type BuildCommandToRun = (
  root: Command.Command.Any,
  asked: CommandToRun.Named,
) => Effect.Effect<string | undefined>;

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
  readonly buildCommandToRun: BuildCommandToRun;
}) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const { canPrompt } = yield* TerminalCapabilities.TerminalCapabilities;
      return canPrompt && !options.noInput
        ? interactive(options.buildCommandToRun)
        : nonInteractive(options.buildCommandToRun);
    }),
  );
