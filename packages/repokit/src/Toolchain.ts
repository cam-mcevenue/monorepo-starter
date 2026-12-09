import { Context, Effect, Layer, Schema, Stdio } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Process from "@camocado/clikit/Process";

/**
 * The repo's own tools, as the CLI calls them: pnpm to list the repo's packages,
 * and Vite+ to format and install. A seam so tests can stand in a fixed member
 * list rather than spawning pnpm.
 */

export interface Service {
  /** Absolute paths of the repo's packages, as pnpm resolves pnpm-workspace.yaml. */
  readonly listMembers: (
    root: string,
  ) => Effect.Effect<
    ReadonlyArray<string>,
    CliKitError.ProcessNotStarted | CliKitError.UnexpectedOutput
  >;
  /** Run the repo formatter over files the CLI wrote as plain `JSON.stringify` output. */
  readonly format: (
    root: string,
    files: ReadonlyArray<string>,
  ) => Effect.Effect<void, Process.Failed>;
  /** Relink the repo's packages, with the install's output shown on stderr as it runs. */
  readonly install: (root: string) => Effect.Effect<void, Process.Failed>;
}

export class Toolchain extends Context.Service<Toolchain, Service>()(
  "@camocado/repokit/Toolchain",
) {}

const PnpmProjects = Schema.fromJsonString(Schema.Array(Schema.Struct({ path: Schema.String })));

/** The toolchain over a child-process spawner. */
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
      Effect.mapError(() => new CliKitError.UnexpectedOutput({ command: label, output })),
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

export const layer = Layer.effect(Toolchain, make);
