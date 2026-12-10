/**
 * The Repo's own tools, as the CLI calls them: pnpm to list the Repo's packages,
 * Vite+ to format and install, and the Effect-patched compiler `vpr check`
 * typechecks with.
 *
 * A service, so tests can stand in a fixed member list rather than spawning
 * pnpm.
 *
 * @since 1.0.0
 */
import { Context, Effect, Layer, Schema, Stdio } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Process from "./internal/process.ts";
import * as RepoError from "./RepoError.ts";

/**
 * The shape of the `Toolchain` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Absolute paths of the repo's packages, as pnpm resolves pnpm-workspace.yaml. */
  readonly listMembers: (
    root: string,
  ) => Effect.Effect<
    ReadonlyArray<string>,
    RepoError.ProcessNotStarted | RepoError.UnexpectedOutput
  >;
  /** Run the repo formatter over files the CLI wrote as plain `JSON.stringify` output. */
  readonly format: (
    root: string,
    files: ReadonlyArray<string>,
  ) => Effect.Effect<void, RepoError.ProcessFailed>;
  /** Relink the repo's packages, with the install's output shown on stderr as it runs. */
  readonly install: (root: string) => Effect.Effect<void, RepoError.ProcessFailed>;
  /**
   * Typecheck the project `project` with the Repo's own Effect-patched
   * compiler, writing nothing. Gives the compiler's report as `--pretty
   * false` prints it, paths relative to `root`, and its exit code, which is
   * not 0 when it found errors.
   */
  readonly typecheck: (options: {
    readonly root: string;
    readonly project: string;
  }) => Effect.Effect<Typechecked, RepoError.ProcessNotStarted>;
}

/**
 * What a typecheck reported.
 *
 * @category models
 * @since 1.0.0
 */
export interface Typechecked {
  /** The compiler's report, one error per line, continuation lines indented. */
  readonly output: string;
  /** 0 when it found no errors. */
  readonly exitCode: number;
  /** The command that ran, as a failure names it. */
  readonly command: string;
}

/**
 * The Repo's own tools.
 *
 * **Example** (A fixed member list in a test)
 *
 * ```ts
 * import { Effect, Layer } from "effect"
 * import * as Toolchain from "@camocado/repokit/Toolchain"
 *
 * const fake = Layer.succeed(
 *   Toolchain.Toolchain,
 *   Toolchain.Toolchain.of({
 *     listMembers: (root) => Effect.succeed([root, `${root}/packages/widget`]),
 *     format: () => Effect.void,
 *     install: () => Effect.void,
 *     typecheck: () => Effect.succeed({ output: "", exitCode: 0, command: "tsc" })
 *   })
 * )
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Toolchain extends Context.Service<Toolchain, Service>()(
  "@camocado/repokit/Toolchain",
) {}

const PnpmProjects = Schema.fromJsonString(Schema.Array(Schema.Struct({ path: Schema.String })));

/**
 * The toolchain over a child-process spawner, running `pnpm`, `vp` and
 * `effect-tsgo`.
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = Effect.gen(function* () {
  const context = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio>();

  const listMembers = Effect.fn("Toolchain.listMembers")(function* (root: string) {
    const args = ["ls", "-r", "--depth", "-1", "--json"];
    const label = `pnpm ${args.join(" ")}`;
    const output = yield* Process.output({
      command: ChildProcess.make("pnpm", args, { cwd: root }),
      label,
    }).pipe(Effect.provideContext(context));
    const projects = yield* Schema.decodeEffect(PnpmProjects)(output).pipe(
      Effect.mapError(() => new RepoError.UnexpectedOutput({ command: label, output })),
    );
    return projects.map((project) => project.path);
  });

  const format = Effect.fn("Toolchain.format")(function* (
    root: string,
    files: ReadonlyArray<string>,
  ) {
    if (files.length > 0) {
      yield* Process.run({
        command: ChildProcess.make("vp", ["fmt", ...files], { cwd: root }),
        label: "vp fmt",
      }).pipe(Effect.provideContext(context));
    }
  });

  const install = Effect.fn("Toolchain.install")(function* (root: string) {
    yield* Process.runToStderr({
      command: ChildProcess.make("vp", ["install"], {
        cwd: root,
        stdout: "pipe",
        stderr: "inherit",
      }),
      label: "vp install",
    }).pipe(Effect.provideContext(context));
  });

  const typecheck = Effect.fn("Toolchain.typecheck")(function* (options: {
    readonly root: string;
    readonly project: string;
  }) {
    // Through pnpm, so it is the Repo's own effect-tsgo however rk was started.
    const args = ["exec", "effect-tsgo", "tsrs", "-p", options.project, "--pretty", "false"];
    const command = `pnpm ${args.join(" ")}`;
    // Errors come on stdout; anything on stderr is shown, so an unread pipe never stalls it.
    const { output, exitCode } = yield* Process.outputAndExitCode({
      command: ChildProcess.make("pnpm", args, { cwd: options.root, stderr: "inherit" }),
      label: command,
    }).pipe(Effect.provideContext(context));
    return { output, exitCode, command } satisfies Typechecked;
  });

  return Toolchain.of({ listMembers, format, install, typecheck });
});

/**
 * The toolchain over the child-process spawner in context.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = Layer.effect(Toolchain, make);
