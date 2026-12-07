import { Cause, Console, Context, Effect, Layer, Predicate, Runtime, Schema } from "effect";
import { CliError, Command } from "effect/cli";
import * as CliKitError from "./CliKitError.ts";
import * as Interaction from "./internal/interaction.ts";
import * as RunMode from "./internal/run-mode.ts";
import * as Report from "./internal/report.ts";
import * as RepoCliError from "./RepoCliError.ts";

/**
 * Running a CLI: `run` takes the root command and turns every outcome into
 * one printed result and one exit code.
 */

/**
 * The words a person types to start the tool, such as `vpr cli`. Every
 * command the CLI suggests begins with it.
 */
export class Invocation extends Context.Service<Invocation, string>()(
  "@repo/cli/CliKit/Invocation",
) {}

/**
 * CliKit's own errors, whose kinds are its contract, so `exitKinds` can't
 * change them. Some still live in `RepoCliError` until CliKit has a folder
 * of its own.
 */
type OwnError =
  | CliKitError.Unexpected
  | RepoCliError.InvalidUsage
  | RepoCliError.MissingInput
  | RepoCliError.MissingSubcommand
  | RepoCliError.NothingToChoose
  | RepoCliError.Cancelled
  | RepoCliError.FileSystemFailed
  | RepoCliError.ProcessNotStarted
  | RepoCliError.ProcessExited
  | RepoCliError.UnexpectedOutput;

type TagOf<E> = E extends { readonly _tag: infer Tag extends string } ? Tag : never;

/**
 * Exit kinds for some of a command's errors, by `_tag`. The keys are the tags
 * of the command's error type, which `withSubcommands` merges up from nested
 * groups, minus CliKit's own errors.
 */
type ExitKindsFor<E> = {
  readonly [Tag in TagOf<Exclude<E, OwnError>>]?: CliKitError.ExitKind;
};

/** `run`'s `exitKinds` for a root command. */
export type ExitKinds<C> =
  C extends Command.Command<infer _Name, infer _Input, infer _Context, infer E, infer _R>
    ? ExitKindsFor<E>
    : never;

const tagOf = (error: unknown) =>
  Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag) ? error._tag : undefined;

/**
 * Run `command` on `args`, with `layer` for the services its commands need.
 * Installs the run mode (`--json`, `--no-input`), the presenter, the built-in
 * flags and the interaction service, and reports every outcome:
 *
 * - a result, printed by the command through `Output.command`;
 * - a typed failure, with the first code that applies: its kind in
 *   `exitKinds`, then its own `Runtime.errorExitCode`, then 1;
 * - a command line that doesn't parse, as `InvalidUsage`;
 * - a defect, as `Unexpected`, with the stack on stderr;
 * - an interruption, as `Cancelled`.
 */
export const run = <Name extends string, Input, ContextInput, E, R, ROut, LE, RIn>(options: {
  readonly command: Command.Command<Name, Input, ContextInput, E, R>;
  /** Defaults to the root command's name. */
  readonly invocation?: string;
  readonly version: string;
  readonly args: ReadonlyArray<string>;
  readonly layer: Layer.Layer<ROut, LE, RIn>;
  readonly exitKinds?: ExitKindsFor<E>;
}) => {
  const mode = RunMode.read(options.args);
  const { json } = mode;
  const exitKinds: Partial<Record<string, CliKitError.ExitKind>> = options.exitKinds ?? {};
  const exitCode = (error: unknown) => {
    const tag = tagOf(error);
    const kind = tag === undefined ? undefined : exitKinds[tag];
    return kind === undefined ? Runtime.getErrorExitCode(error) : CliKitError.exitCodes[kind];
  };
  const report = (error: unknown) => Report.fail(error, { json, exitCode: exitCode(error) });
  const services = Layer.mergeAll(
    options.layer,
    Report.presenter({ json }),
    Report.builtIns,
    Interaction.layer(mode),
    Layer.succeed(Invocation, options.invocation ?? options.command.name),
  );
  const root = options.command.pipe(Command.withGlobalFlags(RunMode.settings));
  // Errors are CliKit's to print, so Effect renders none, and a command line
  // that doesn't parse arrives as `ShowHelp` with its errors.
  return Command.runWith(root, { version: options.version, renderErrors: false })(
    options.args,
  ).pipe(
    Effect.catchIf(Schema.is(CliError.ShowHelp), (help) =>
      help.errors.length === 0
        ? Effect.void
        : Effect.fail(new RepoCliError.InvalidUsage({ errors: help.errors })),
    ),
    Effect.provide(services),
    Effect.catchCause((cause) => {
      if (Cause.hasInterruptsOnly(cause)) {
        return report(new RepoCliError.Cancelled());
      }
      if (Cause.hasFails(cause) && !Cause.hasDies(cause)) {
        return report(Cause.squash(cause));
      }
      return Console.error(Cause.pretty(cause)).pipe(
        Effect.andThen(report(new CliKitError.Unexpected({ cause: Cause.squash(cause) }))),
      );
    }),
  );
};
