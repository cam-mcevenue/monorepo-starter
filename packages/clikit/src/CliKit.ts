/**
 * CliKit on Effect's own `Command.run`: two global flags and a layer.
 *
 * Effect prints every error that sets `userMessage`, and owns help, parse
 * errors, exit codes and interruption. CliKit adds what Effect can't: the run
 * mode (`--json` and `--no-input`), prompts that fail with the command to run
 * instead when nobody can answer, and paths shown relative to a root.
 *
 * The CLI's own services go on the root command with `Command.provide`, which
 * reaches every subcommand: a failure building them then happens inside the
 * handler, where Effect prints it like any other.
 *
 * **Example** (Starting a CLI)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Command } from "effect/cli"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * declare const cli: Command.Command<"rk", {}, {}, never, never>
 *
 * const program = Command.run(CliKit.withRunMode(cli), { version: "1.0.0" }).pipe(
 *   Effect.provide(CliKit.layer({ invocation: "vpr rk", rootMarker: "pnpm-workspace.yaml" }))
 * )
 * ```
 *
 * @since 1.0.0
 */
import { Context, Effect, Layer, Stdio } from "effect";
import { Command, Param } from "effect/cli";
import * as BuiltIns from "./internal/built-ins.ts";
import * as CommandToRun from "./internal/command-to-run.ts";
import * as Formatter from "./internal/formatter.ts";
import * as Interaction from "./Interaction.ts";
import * as InteractionLayer from "./internal/interaction.ts";
import * as RootSearch from "./internal/root.ts";
import * as RunMode from "./internal/run-mode.ts";
import * as Spacing from "./internal/spacing.ts";
import * as Style from "./Style.ts";

/**
 * The words a person types to start the tool, such as `vpr rk`.
 *
 * **When to use**
 *
 * Read it to suggest a command of the CLI's own in a message, so the
 * suggestion runs as typed.
 *
 * **Details**
 *
 * `layer` provides it from its `invocation` option. CliKit puts it at the
 * start of every command to run it builds.
 *
 * **Example** (Suggesting a command)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * const hint = Effect.map(CliKit.Invocation, (invocation) => `run ${invocation} pkg sync`)
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Invocation extends Context.Service<Invocation, string>()(
  "@camocado/clikit/CliKit/Invocation",
) {}

/**
 * The directory a CLI that works on files shows paths relative to, as a real
 * path.
 *
 * **When to use**
 *
 * Read it to show a path in a Result's text the way CliKit shows paths in
 * errors. Keep paths absolute in JSON.
 *
 * **Details**
 *
 * Provided only when `layer` is given a `rootMarker`: the nearest directory at
 * or above the current one holding the marker, or the current directory when
 * none does. CliKit strips it from the error messages Effect prints.
 *
 * **Example** (Showing a path relative to the root)
 *
 * ```ts
 * import { Effect, Path } from "effect"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * const show = Effect.fn("show")(function* (file: string) {
 *   const path = yield* Path.Path
 *   return path.relative(yield* CliKit.Root, file)
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Root extends Context.Service<Root, string>()("@camocado/clikit/CliKit/Root") {}

/**
 * A file or directory that marks a root, such as `pnpm-workspace.yaml`.
 *
 * The common ones are suggested by the editor, and any other name is accepted.
 *
 * @category models
 * @since 1.0.0
 */
export type RootMarker =
  | "package.json"
  | "pnpm-workspace.yaml"
  | "tsconfig.json"
  | "vite.config.ts"
  | ".git"
  // `& {}` keeps the names above as suggestions: a bare `string` would absorb them.
  | (string & {});

/**
 * Marks a flag or argument as one its command may ask for through
 * `Interaction` when it wasn't given.
 *
 * **When to use**
 *
 * Mark every parameter a command always asks for when it is missing.
 *
 * **Details**
 *
 * When nobody can answer, every marked parameter still missing is a
 * placeholder in the command to run instead, so one refusal names them all.
 *
 * **Gotchas**
 *
 * Leave unmarked a parameter asked only sometimes, such as one an earlier
 * answer calls for. It is named only when it is the one asked.
 *
 * **Example** (A flag the command may ask for)
 *
 * ```ts
 * import { Flag } from "effect/cli"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * const template = Flag.String("template").pipe(Flag.optional, CliKit.prompted)
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const prompted = <Kind extends Param.ParamKind, A>(
  self: Param.Param<Kind, A>,
): Param.Param<Kind, A> => Param.annotate(self, CommandToRun.Prompted, true);

/**
 * Adds the run mode to the root command: the `--json` and `--no-input` flags,
 * and the root command itself as `Interaction.CommandTree`.
 *
 * **When to use**
 *
 * Apply it once, last, on the root command. A command that asks doesn't
 * compile without it, since asking needs the `CommandTree`.
 *
 * **Details**
 *
 * Effect's parser then accepts both flags on every command, and its help
 * lists them. A question reads the `CommandTree` to build the command to run
 * instead when nobody can answer.
 *
 * **Example** (The root command)
 *
 * ```ts
 * import { Command } from "effect/cli"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * declare const pkg: Command.Command<"pkg", {}, {}, never, never>
 *
 * const cli = Command.make("rk").pipe(Command.withSubcommands([pkg]), CliKit.withRunMode)
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const withRunMode = <Name extends string, Input, ContextInput, E, R>(
  self: Command.Command<Name, Input, ContextInput, E, R>,
) => {
  const root = self.pipe(Command.withGlobalFlags(RunMode.settings));
  return root.pipe(
    Command.provide(Spacing.separateOnFailure),
    Command.provideSync(Interaction.CommandTree, root),
  );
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
        InteractionLayer.layer({
          noInput: RunMode.noInput(args),
          commandToRun: (root, asked) =>
            CommandToRun.toRun({
              invocation: options.invocation,
              root,
              builtIns: BuiltIns.flags,
              args,
              asked,
            }),
        }).pipe(Layer.provideMerge(Spacing.layer)),
      );
    }),
  );

const rooted = (options: { readonly invocation: string; readonly rootMarker: RootMarker }) =>
  Layer.unwrap(
    Effect.map(RootSearch.find(options.rootMarker), (root) =>
      Layer.merge(
        Layer.succeed(Root, root),
        Formatter.layer({ invocation: options.invocation, root }),
      ),
    ),
  );

const withoutRoot = (options: { readonly invocation: string }) =>
  Layer.merge(base(options), Formatter.layer(options));

const withRoot = (options: { readonly invocation: string; readonly rootMarker: RootMarker }) =>
  Layer.merge(base(options), rooted(options));

/**
 * CliKit's services, for a root command with `withRunMode`.
 *
 * **When to use**
 *
 * Provide it to the program `Command.run` returns. Pass a `rootMarker` when the
 * CLI works on files, and leave it out when it doesn't.
 *
 * **Details**
 *
 * Provides `Interaction`, `Style` and `Invocation`. Effect's formatter starts
 * help examples with the invocation, and Effect's built-in flags are limited
 * to `--help`, `--version` and `--completions`. It reads the arguments from
 * `Stdio`, as `Command.run` does, to see `--no-input`.
 *
 * With a `rootMarker`, it also provides `Root`, and Effect's formatter shows
 * error paths relative to it. Without one, CliKit leaves paths alone.
 *
 * **Example** (A CLI that works on files)
 *
 * ```ts
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * const layer = CliKit.layer({ invocation: "vpr rk", rootMarker: "pnpm-workspace.yaml" })
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export function layer(options: { readonly invocation: string }): ReturnType<typeof withoutRoot>;
/**
 * CliKit's services, for a root command with `withRunMode`.
 *
 * **When to use**
 *
 * Provide it to the program `Command.run` returns. Pass a `rootMarker` when the
 * CLI works on files, and leave it out when it doesn't.
 *
 * **Details**
 *
 * Provides `Interaction`, `Style` and `Invocation`. Effect's formatter starts
 * help examples with the invocation, and Effect's built-in flags are limited
 * to `--help`, `--version` and `--completions`. It reads the arguments from
 * `Stdio`, as `Command.run` does, to see `--no-input`.
 *
 * With a `rootMarker`, it also provides `Root`, and Effect's formatter shows
 * error paths relative to it. Without one, CliKit leaves paths alone.
 *
 * **Example** (A CLI that works on files)
 *
 * ```ts
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * const layer = CliKit.layer({ invocation: "vpr rk", rootMarker: "pnpm-workspace.yaml" })
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export function layer(options: {
  readonly invocation: string;
  readonly rootMarker: RootMarker;
}): ReturnType<typeof withRoot>;
export function layer(options: { readonly invocation: string; readonly rootMarker?: RootMarker }) {
  return options.rootMarker === undefined
    ? withoutRoot(options)
    : withRoot({ ...options, rootMarker: options.rootMarker });
}
