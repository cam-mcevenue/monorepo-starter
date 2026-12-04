import { Context, Effect, Layer, Schema, Stdio, Stream, type PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as RepoCliError from "./RepoCliError.ts";

/**
 * The repo's own tools, as the CLI calls them: pnpm to list workspace members,
 * and Vite+ to format and install. A seam so tests can stand in a fixed member
 * list rather than spawning pnpm.
 */

/** A process that couldn't run, or exited non-zero. */
export type Failed = RepoCliError.ProcessNotStarted | RepoCliError.ProcessExited;

export interface Service {
  /** Absolute paths of the workspace members, as pnpm resolves pnpm-workspace.yaml. */
  readonly listMembers: (
    root: string,
  ) => Effect.Effect<
    ReadonlyArray<string>,
    RepoCliError.ProcessNotStarted | RepoCliError.UnexpectedOutput
  >;
  /** Run the repo formatter over files the CLI wrote as plain `JSON.stringify` output. */
  readonly format: (root: string, files: ReadonlyArray<string>) => Effect.Effect<void, Failed>;
  /** Relink the workspace, with the install's output shown on stderr as it runs. */
  readonly install: (root: string) => Effect.Effect<void, Failed>;
}

export class Toolchain extends Context.Service<Toolchain, Service>()("@repo/cli/Toolchain") {}

const PnpmProjects = Schema.fromJsonString(Schema.Array(Schema.Struct({ path: Schema.String })));

/** The toolchain over a child-process spawner. */
export const make = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const stdio = yield* Stdio.Stdio;

  /** Wait for a process's exit code, failing when it can't run or exits non-zero. */
  const completed = Effect.fnUntraced(function* <R>(
    exitCode: Effect.Effect<number, PlatformError.PlatformError, R>,
    label: string,
  ) {
    const code = yield* exitCode.pipe(
      Effect.mapError((cause) => new RepoCliError.ProcessNotStarted({ command: label, cause })),
    );
    if (code !== 0) {
      return yield* new RepoCliError.ProcessExited({ command: label, exitCode: code });
    }
  });

  /** Run to completion, failing on a non-zero exit. */
  const run = (command: ChildProcess.Command, label: string) =>
    completed(spawner.exitCode(command), label);

  const listMembers = Effect.fn("Toolchain.listMembers")(function* (root: string) {
    const args = ["ls", "-r", "--depth", "-1", "--json"];
    const command = `pnpm ${args.join(" ")}`;
    const output = yield* spawner
      .string(ChildProcess.make("pnpm", args, { cwd: root }))
      .pipe(Effect.mapError((cause) => new RepoCliError.ProcessNotStarted({ command, cause })));
    const projects = yield* Schema.decodeEffect(PnpmProjects)(output).pipe(
      Effect.mapError(() => new RepoCliError.UnexpectedOutput({ command, output })),
    );
    return projects.map((project) => project.path);
  });

  const format = Effect.fn("Toolchain.format")(function* (
    root: string,
    files: ReadonlyArray<string>,
  ) {
    if (files.length > 0) {
      yield* run(ChildProcess.make("vp", ["fmt", ...files], { cwd: root }), "vp fmt");
    }
  });

  /** stdout carries the CLI's result, so the install's own output goes to stderr. */
  const install = Effect.fn("Toolchain.install")(function* (root: string) {
    yield* completed(
      Effect.scoped(
        Effect.gen(function* () {
          const handle = yield* spawner.spawn(
            ChildProcess.make("vp", ["install"], { cwd: root, stdout: "pipe", stderr: "inherit" }),
          );
          const [, code] = yield* Effect.all(
            [Stream.run(handle.stdout, stdio.stderr({ endOnDone: false })), handle.exitCode],
            { concurrency: 2 },
          );
          return code;
        }),
      ),
      "vp install",
    );
  });

  return Toolchain.of({ listMembers, format, install });
});

export const layer = Layer.effect(Toolchain, make);
