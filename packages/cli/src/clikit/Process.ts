import { Effect, Stdio, Stream, type PlatformError } from "effect";
import { type ChildProcess, ChildProcessSpawner } from "effect/process";
import * as CliKitError from "./CliKitError.ts";

/**
 * Running a child process from a command: to completion, for its output, or
 * with its output shown on stderr as it runs, since stdout carries the
 * command's result. Failures are CliKit's: `ProcessNotStarted` when it can't
 * run or be read, `ProcessExited` when it exits non-zero.
 */

/** A process to run, and how its failures name it, such as `vp fmt`. */
export interface Run {
  readonly command: ChildProcess.Command;
  readonly label: string;
}

/** A process that couldn't run, or exited non-zero. */
export type Failed = CliKitError.ProcessNotStarted | CliKitError.ProcessExited;

/** Wait for a process's exit code, failing when it can't run or exits non-zero. */
const completed = Effect.fnUntraced(function* <R>(
  exitCode: Effect.Effect<number, PlatformError.PlatformError, R>,
  label: string,
) {
  const code = yield* exitCode.pipe(
    Effect.mapError((cause) => new CliKitError.ProcessNotStarted({ command: label, cause })),
  );
  if (code !== 0) {
    return yield* new CliKitError.ProcessExited({ command: label, exitCode: code });
  }
});

/** Run to completion, failing on a non-zero exit. */
export const run = Effect.fn("Process.run")(function* ({ command, label }: Run) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  yield* completed(spawner.exitCode(command), label);
});

/** Its stdout, as a string. */
export const output = Effect.fn("Process.output")(function* ({ command, label }: Run) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  return yield* spawner
    .string(command)
    .pipe(Effect.mapError((cause) => new CliKitError.ProcessNotStarted({ command: label, cause })));
});

/**
 * Run to completion with its stdout copied to stderr as it runs. `command`
 * pipes its stdout, which this reads, and sets its own stderr.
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
