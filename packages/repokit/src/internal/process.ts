import { Effect, Stdio, Stream, type PlatformError } from "effect";
import { type ChildProcess, ChildProcessSpawner } from "effect/process";
import * as RepoError from "../RepoError.ts";

/**
 * A process to run, and how its failures name it.
 *
 * @internal
 */
export interface Run {
  /** The process to run. */
  readonly command: ChildProcess.Command;
  /** How failures name it, such as `vp fmt`. */
  readonly label: string;
}

const completed = Effect.fnUntraced(function* <R>(
  exitCode: Effect.Effect<number, PlatformError.PlatformError, R>,
  label: string,
) {
  const code = yield* exitCode.pipe(
    Effect.mapError((cause) => new RepoError.ProcessNotStarted({ command: label, cause })),
  );
  if (code !== 0) {
    return yield* new RepoError.ProcessExited({ command: label, exitCode: code });
  }
});

/**
 * Runs a process to completion, failing on a non-zero exit.
 *
 * @internal
 */
export const run = Effect.fn("Process.run")(function* ({ command, label }: Run) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  yield* completed(spawner.exitCode(command), label);
});

/**
 * Runs a process and returns its stdout, as a string.
 *
 * **When to use**
 *
 * Use for a process whose output the command reads, such as `pnpm ls --json`.
 *
 * @internal
 */
export const output = Effect.fn("Process.output")(function* ({ command, label }: Run) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  return yield* spawner
    .string(command)
    .pipe(Effect.mapError((cause) => new RepoError.ProcessNotStarted({ command: label, cause })));
});

/**
 * Runs a process to completion with its stdout copied to stderr as it runs.
 *
 * **When to use**
 *
 * Use for a long process whose progress a person should see, such as an
 * install, without it reaching stdout, which carries only the Result.
 *
 * **Gotchas**
 *
 * `command` must pipe its stdout, which this reads, and set its own stderr.
 *
 * @internal
 */
export const runToStderr = Effect.fn("Process.runToStderr")(function* ({ command, label }: Run) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const stdio = yield* Stdio.Stdio;
  yield* completed(
    Effect.scoped(
      Effect.gen(function* () {
        const handle = yield* spawner.spawn(command);
        const [, code] = yield* Effect.all(
          [Stream.run(handle.stdout, stdio.stderr({ endOnDone: false })), handle.exitCode],
          { concurrency: 2 },
        );
        return code;
      }),
    ),
    label,
  );
});

/**
 * Runs a process to completion and returns its exit code with its stdout,
 * without failing on a non-zero exit.
 *
 * **When to use**
 *
 * Use for a process whose exit code is part of its answer, such as a
 * compiler, which reports errors on stdout and exits non-zero.
 *
 * @internal
 */
export const outputAndExitCode = Effect.fn("Process.outputAndExitCode")(function* ({
  command,
  label,
}: Run) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const [output, exitCode] = yield* Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* spawner.spawn(command);
      return yield* Effect.all(
        [Stream.mkString(Stream.decodeText(handle.stdout)), handle.exitCode],
        { concurrency: 2 },
      );
    }),
  ).pipe(Effect.mapError((cause) => new RepoError.ProcessNotStarted({ command: label, cause })));
  return { output, exitCode };
});
