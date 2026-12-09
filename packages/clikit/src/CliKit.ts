import { Context, Effect, Layer, Stdio } from "effect";
import { Command, Param } from "effect/cli";
import * as BuiltIns from "./internal/built-ins.ts";
import * as CommandToRun from "./internal/command-to-run.ts";
import * as Formatter from "./internal/formatter.ts";
import * as Interaction from "./Interaction.ts";
import * as RootSearch from "./internal/root.ts";
import * as RunMode from "./internal/run-mode.ts";
import * as Style from "./Style.ts";

/**
 * CliKit on Effect's own `Command.run`: two global flags and a layer. A CLI
 * starts like this:
 *
 * ```ts
 * Command.run(cli.pipe(Command.provide(appLayer), CliKit.withRunMode), { version }).pipe(
 *   Effect.provide(CliKit.layer({ invocation: "vpr rk", rootMarker: "pnpm-workspace.yaml" })),
 * )
 * ```
 *
 * The CLI's own services go on the root command with `Command.provide`, which
 * reaches every subcommand: a failure building them then happens inside the
 * handler, where Effect prints it like any other. Effect prints every error
 * that sets `userMessage`, and owns help, parse errors, exit codes and
 * interruption.
 */

/**
 * The words a person types to start the tool, such as `vpr rk`. CliKit puts
 * it at the start of every command to run it builds; a command reads it to
 * suggest a command of its own.
 */
export class Invocation extends Context.Service<Invocation, string>()(
  "@camocado/clikit/CliKit/Invocation",
) {}

/**
 * The directory a CLI that works on files shows paths relative to, as a real
 * path: provided only when `layer` is given a `rootMarker`. CliKit strips it
 * from the error messages Effect prints; the CLI's commands read it to show
 * their Results the same way, keeping paths absolute in JSON.
 */
export class Root extends Context.Service<Root, string>()("@camocado/clikit/CliKit/Root") {}

/** A file that marks a root: the common ones, suggested, or any other. */
export type RootMarker =
  | "package.json"
  | "pnpm-workspace.yaml"
  | "tsconfig.json"
  | "vite.config.ts"
  | ".git"
  // `& {}` keeps the names above as suggestions: a bare `string` would absorb them.
  | (string & {});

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
 * The run mode on the root command: `--json` and `--no-input`, which Effect's
 * parser then accepts and its help lists, and the root command itself as
 * `Interaction.CommandTree`, which a question needs to build the command to
 * run instead. Apply it last, on the root command: a command that asks
 * doesn't compile without it.
 */
export const withRunMode = <Name extends string, Input, ContextInput, E, R>(
  self: Command.Command<Name, Input, ContextInput, E, R>,
) => {
  const root = self.pipe(Command.withGlobalFlags(RunMode.settings));
  return root.pipe(Command.provideSync(Interaction.CommandTree, root));
};

/** The services every CliKit CLI has, whatever its root. */
const base = (options: { readonly invocation: string }) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const args = yield* (yield* Stdio.Stdio).args;
      return Layer.mergeAll(
        Layer.succeed(Invocation, options.invocation),
        BuiltIns.layer,
        Style.layer,
        Interaction.layer({
          noInput: RunMode.noInput(args),
          commandToRun: (root, asked) =>
            CommandToRun.toRun({
              invocation: options.invocation,
              root,
              builtIns: BuiltIns.flags,
              args,
              asked,
            }),
        }),
      );
    }),
  );

/** `Root` from `marker`, and Effect's formatter showing error paths relative to it. */
const rooted = (options: { readonly invocation: string; readonly rootMarker: RootMarker }) =>
  Layer.unwrap(
    Effect.map(RootSearch.find(options.rootMarker), (root) =>
      Layer.merge(
        Layer.succeed(Root, root),
        Formatter.layer({ invocation: options.invocation, root }),
      ),
    ),
  );

/** A CLI that leaves paths alone. */
const withoutRoot = (options: { readonly invocation: string }) =>
  Layer.merge(base(options), Formatter.layer(options));

/** A CLI that shows paths relative to the root `rootMarker` finds. */
const withRoot = (options: { readonly invocation: string; readonly rootMarker: RootMarker }) =>
  Layer.merge(base(options), rooted(options));

/**
 * CliKit's services, for a root command with `withRunMode`:
 * `Interaction`, `Style`, the `Invocation`, Effect's formatter starting help
 * examples with the invocation, and Effect's
 * built-in flags limited to `--help`, `--version` and `--completions`. It
 * reads the arguments from `Stdio`, as `Command.run` does, to see
 * `--no-input`.
 *
 * With a `rootMarker`, also `Root`, the nearest directory at or above the
 * current one holding it, falling back to the directory the CLI was run in,
 * and Effect's formatter showing error paths relative to it. Without one,
 * CliKit leaves paths alone: many CLIs don't work on files.
 */
export function layer(options: { readonly invocation: string }): ReturnType<typeof withoutRoot>;
export function layer(options: {
  readonly invocation: string;
  readonly rootMarker: RootMarker;
}): ReturnType<typeof withRoot>;
export function layer(options: { readonly invocation: string; readonly rootMarker?: RootMarker }) {
  return options.rootMarker === undefined
    ? withoutRoot(options)
    : withRoot({ ...options, rootMarker: options.rootMarker });
}
