import { Cause, Console, Context, Effect, Layer, Option, Ref, Runtime, Schema } from "effect";
import { CliError, Command, CommandSpec, HelpDoc, Param } from "effect/cli";
import * as CliKitError from "./CliKitError.ts";
import * as Arguments from "./internal/arguments.ts";
import * as CommandToRun from "./internal/command-to-run.ts";
import { tagOf } from "./internal/unknown-error.ts";
import * as Help from "./internal/help.ts";
import * as Interaction from "./Interaction.ts";
import * as RunMode from "./RunMode.ts";
import * as Report from "./internal/report.ts";
import * as Style from "./Style.ts";

/**
 * Running a CLI: `run` takes the root command and turns every outcome into
 * one printed result and one exit code.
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

type TagOf<E> = E extends { readonly _tag: infer Tag extends string } ? Tag : never;

/**
 * Exit kinds for some of a command's errors, by `_tag`. The keys are the tags
 * of the command's error type, which `withSubcommands` merges up from nested
 * groups, minus CliKit's own errors.
 */
type ExitKindsFor<E> = {
  readonly [Tag in TagOf<Exclude<E, CliKitError.CliKitError>>]?: CliKitError.ExitKind;
};

/** `run`'s `exitKinds` for a root command. */
export type ExitKinds<C> =
  C extends Command.Command<infer _Name, infer _Input, infer _Context, infer E, infer _R>
    ? ExitKindsFor<E>
    : never;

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
 * The defect a failed run names. Effect turns every typed failure in a cause
 * that also has a defect into one more defect, unmarked, so the first defect
 * that isn't a tagged error is the one that broke; failing that, the first.
 */
const defectOf = (cause: Cause.Cause<unknown>): unknown => {
  const defects = cause.reasons.filter(Cause.isDieReason).map((reason) => reason.defect);
  return defects.find((defect) => tagOf(defect) === undefined) ?? defects[0] ?? Cause.squash(cause);
};

/**
 * Run `command` on `args`, with `layer` for the services its commands need.
 * Installs the run mode (`--json`, `--no-input`), the presenter, the built-in
 * flags, `Style` and the interaction service, and reports every outcome:
 *
 * - a result, printed by the command through `Output.command`;
 * - a typed failure, with the first code that applies: its kind in
 *   `exitKinds`, then its own `Runtime.errorExitCode`, then 1;
 * - a command line that doesn't parse, as `InvalidUsage`;
 * - a group run without a subcommand, as `MissingSubcommand`;
 * - a defect, as `Unexpected`, with the stack on stderr;
 * - an interruption, as `Cancelled`.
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
  readonly exitKinds?: ExitKindsFor<E>;
}) => {
  const mode = RunMode.read(options.args);
  const { json } = mode;
  const invocation = options.invocation ?? options.command.name;
  const exitKinds: Partial<Record<string, CliKitError.ExitKind>> = options.exitKinds ?? {};
  const exitCode = (error: unknown) => {
    const tag = tagOf(error);
    // Own keys only: an error tagged `constructor` must not find `Object`'s.
    const kind = tag !== undefined && Object.hasOwn(exitKinds, tag) ? exitKinds[tag] : undefined;
    return kind === undefined ? Runtime.getErrorExitCode(error) : CliKitError.exitCodes[kind];
  };
  const report = (error: unknown) => Report.fail(error, { json, exitCode: exitCode(error) });
  const root = options.command.pipe(Command.withGlobalFlags(RunMode.settings));
  /**
   * Effect's answer to a command chosen without a handler is help, reason
   * `"Implicit"`, which goes unprinted. A group's is a missing subcommand; a
   * leaf's is a bug in the CLI.
   */
  const withoutHandler = Effect.fnUntraced(function* (commandPath: ReadonlyArray<string>) {
    const subcommands = Option.match(CommandSpec.resolve(options.command, commandPath), {
      onNone: () => [],
      onSome: (spec) => spec.subcommands,
    });
    if (subcommands.length === 0) {
      return yield* Effect.die(
        new Error(`${commandPath.join(" ")} has neither a handler nor subcommands`),
      );
    }
    const reading = Arguments.read({ root, args: options.args, builtIns: Help.builtInFlags });
    if (Option.isNone(reading)) {
      return yield* Effect.die(new Error(`the arguments don't read as ${commandPath.join(" ")}`));
    }
    return yield* new CliKitError.MissingSubcommand({
      usage: CommandToRun.make({
        invocation,
        reading: reading.value,
        args: options.args,
        next: ["<command>"],
      }),
      // As help lists them: an unlisted subcommand still runs, but isn't offered.
      available: subcommands
        .filter((subcommand) => !subcommand.unlisted)
        .map((subcommand) => subcommand.name),
    });
  });
  /** Effect's help shown unasked: a command line that doesn't parse, or a command without a handler. */
  const showHelp = Effect.fnUntraced(function* (help: CliError.ShowHelp, heldHelp: Help.HeldHelp) {
    if (help.errors.length === 0) {
      return yield* withoutHandler(help.commandPath);
    }
    yield* Help.printHeldHelp(heldHelp);
    return yield* new CliKitError.InvalidUsage({ errors: help.errors });
  });
  // Errors are CliKit's to print, so Effect renders none: a command line
  // that doesn't parse arrives as `ShowHelp` with its errors, and a command
  // chosen without a handler as `ShowHelp` with none.
  return Effect.gen(function* () {
    const heldHelp: Help.HeldHelp = yield* Ref.make(Option.none<HelpDoc.HelpDoc>());
    const services = Layer.mergeAll(
      options.layer,
      Help.presenter({ json, heldHelp, root: options.command.name, invocation }),
      Layer.succeed(Invocation, invocation),
      Help.builtIns,
      Style.layer,
      Interaction.layer({
        noInput: mode.noInput,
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
    return yield* Command.runWith(root, { version: options.version, renderErrors: false })(
      options.args,
    ).pipe(
      Effect.catchIf(Schema.is(CliError.ShowHelp), (help) => showHelp(help, heldHelp)),
      Effect.provide(services),
    );
  }).pipe(
    Effect.catchCause((cause) => {
      if (Cause.hasInterruptsOnly(cause)) {
        return report(new CliKitError.Cancelled());
      }
      if (Cause.hasFails(cause) && !Cause.hasDies(cause)) {
        return report(Cause.squash(cause));
      }
      return Console.error(Cause.pretty(cause)).pipe(
        Effect.andThen(
          report(
            new CliKitError.Unexpected({
              cause: defectOf(cause),
            }),
          ),
        ),
      );
    }),
  );
};
