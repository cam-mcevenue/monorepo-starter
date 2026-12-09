/**
 * The Repo's own tools, as the CLI calls them: pnpm to list the Repo's packages,
 * and Vite+ to format and install.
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
 *     install: () => Effect.void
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
 * The toolchain over a child-process spawner, running `pnpm` and `vp`.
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

  return Toolchain.of({ listMembers, format, install });
});

/**
 * The toolchain over the child-process spawner in context.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = Layer.effect(Toolchain, make);
