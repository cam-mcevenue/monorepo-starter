import { Context, Effect, Layer } from "effect";
import { Command, Param } from "effect/cli";
import * as CommandToRun from "./internal/command-to-run.ts";
import * as Formatter from "./internal/formatter.ts";
import * as Help from "./internal/help.ts";
import * as Interaction from "./Interaction.ts";
import * as RootModule from "./internal/root.ts";
import * as RunMode from "./RunMode.ts";
import * as Style from "./Style.ts";

/**
 * Running a CLI: `run` takes the root command and runs it through Effect's
 * own `Command.runWith`, which prints its errors and sets its exit code.
 */

/**
 * The invocation the run was started with: the words a person types to start
 * the tool, such as `vpr rk`. A command reads it to suggest a command of its
 * own; CliKit already puts it at the start of every command it suggests, and
 * of every help example.
 */
export class Invocation extends Context.Service<Invocation, string>()(
  "@camocado/clikit/CliKit/Invocation",
) {}

/**
 * The directory the CLI's output shows paths relative to, as its real path,
 * or none, the default: then every path is shown as given. When a CLI
 * provides it around `run`, CliKit strips it from the error messages Effect
 * prints, and the CLI's own commands read it to show their Results the same
 * way, keeping paths absolute in JSON.
 */
export const Root = RootModule.Root;

/**
 * `Root` from the nearest ancestor of the current directory holding `marker`,
 * such as `pnpm-workspace.yaml`, `package.json` or `tsconfig.json`; when none
 * holds it, the directory the CLI was run in.
 */
export const layerRoot = RootModule.layer;

/**
 * Marks a flag or argument as a prompted parameter: one its command may ask
 * for through `Interaction` when it wasn't given. When nobody can answer,
 * every prompted parameter still missing is a placeholder in the command to
 * run instead. Leave unmarked a parameter asked only sometimes, such as one
 * an earlier answer calls for: it is named only when it is the one asked.
 */
export const prompted = <Kind extends Param.ParamKind, A>(
  self: Param.Param<Kind, A>,
): Param.Param<Kind, A> => Param.annotate(self, CommandToRun.Prompted, true);

/**
 * Run `command` on `args`, with `layer` for the services its commands need.
 * Installs the run mode (`--json`, `--no-input`), the presenter, the built-in
 * flags, `Style` and the interaction service. Every outcome is Effect's:
 *
 * - a result, printed by the command through `Output.command`;
 * - an error that sets `userMessage`, printed by Effect under its `ERROR`
 *   heading on stderr, under `--json` too, and exiting with the error's own
 *   `Runtime.errorExitCode`, or 1;
 * - a command line that doesn't parse, its help and errors on stderr, exit 1;
 * - a group run without a subcommand, its help, exit 0;
 * - an interruption, such as a quit at a prompt, exit 130;
 * - any other failure or defect, left to the runtime to report, exit 1.
 *
 * `layer` is provided to the command's handler, so a failure building it is
 * printed as one from a command. With `Root` provided around the run, error
 * messages show paths relative to it.
 */
export const run = <Name extends string, Input, ContextInput, E, R, ROut, LE, RIn>(options: {
  readonly command: Command.Command<Name, Input, ContextInput, E, R>;
  /**
   * The words a person types to start the tool, such as `vpr rk`. Every
   * command the CLI suggests begins with it. Defaults to the root command's name.
   */
  readonly invocation?: string;
  readonly version: string;
  readonly args: ReadonlyArray<string>;
  readonly layer: Layer.Layer<ROut, LE, RIn>;
}) => {
  const invocation = options.invocation ?? options.command.name;
  const root = options.command.pipe(
    Command.provide(options.layer),
    Command.withGlobalFlags(RunMode.settings),
  );
  const services = Layer.mergeAll(
    Help.presenter({ root: options.command.name, invocation }),
    Layer.succeed(Invocation, invocation),
    Help.builtIns,
    Formatter.layer,
    Style.layer,
    Interaction.layer({
      noInput: RunMode.noInput(options.args),
      commandToRun: (asked) =>
        CommandToRun.toRun({
          invocation,
          root,
          builtIns: Help.builtInFlags,
          args: options.args,
          asked,
        }),
    }),
  );
  return Command.runWith(root, { version: options.version })(options.args).pipe(
    Effect.provide(services),
  );
};
