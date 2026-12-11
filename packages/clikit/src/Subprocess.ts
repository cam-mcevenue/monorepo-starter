/**
 * Runs Effect child processes with stdout reserved for the CLI's Result.
 *
 * @since 1.0.0
 */
import { Effect, Stdio, Stream, type PlatformError } from "effect";
import { ChildProcess } from "effect/process";
import * as CliKitError from "./CliKitError.ts";

/**
 * A tool to run, with an optional display name for errors.
 *
 * **Gotchas**
 *
 * The routing covers the tool's standard streams. For extra descriptors,
 * use caller-owned files or descriptors that keep the CLI's stdout reserved.
 *
 * @category models
 * @since 1.0.0
 */
export interface Run {
  /** An Effect child process command, with stdout and stderr routed by this module. */
  readonly command: ChildProcess.StandardCommand;
  /** Defaults to the executable name, with no arguments. */
  readonly label?: string;
}

const labelOf = ({ command, label }: Run) => label ?? command.command;

const pipeOutput = ({ command }: Run) =>
  ChildProcess.make(command.command, command.args, {
    ...command.options,
    stdout: "pipe",
    stderr: "pipe",
  });

const processNotStarted = <A, R>(
  effect: Effect.Effect<A, PlatformError.PlatformError, R>,
  options: Run,
) =>
  Effect.mapError(
    effect,
    (cause) => new CliKitError.ProcessNotStarted({ command: labelOf(options), cause }),
  );

const checkExitCode = ({
  command,
  exitCode,
}: {
  readonly command: string;
  readonly exitCode: number;
}) =>
  exitCode === 0 ? Effect.void : Effect.fail(new CliKitError.ProcessExited({ command, exitCode }));

/**
 * Sends a tool's stdout and stderr to the CLI's stderr as the tool runs.
 *
 * **When to use**
 *
 * Use for a tool whose progress a person should see, such as an install.
 *
 * **Example** (Installing dependencies)
 *
 * ```ts
 * import { ChildProcess } from "effect/process"
 * import * as Subprocess from "@camocado/clikit/Subprocess"
 *
 * const install = Subprocess.run({
 *   command: ChildProcess.make("vp", ["install"]),
 *   label: "vp install"
 * })
 * ```
 *
 * @category running
 * @since 1.0.0
 */
export const run = Effect.fn("Subprocess.run")(
  function* (options: Run) {
    const stdio = yield* Stdio.Stdio;
    const handle = yield* pipeOutput(options);
    const [, exitCode] = yield* Effect.all(
      [Stream.run(handle.all, stdio.stderr({ endOnDone: false })), handle.exitCode],
      { concurrency: "unbounded" },
    );
    return exitCode;
  },
  Effect.scoped,
  processNotStarted,
  (effect, options) =>
    Effect.flatMap(effect, (exitCode) => checkExitCode({ command: labelOf(options), exitCode })),
);

/**
 * Returns the tool's stdout as UTF-8 text together with its exit code.
 *
 * **When to use**
 *
 * Use when a non-zero exit code is part of the answer, as with a compiler
 * that reports type errors on stdout. The tool's stderr goes to the CLI's
 * stderr as it runs.
 *
 * @category running
 * @since 1.0.0
 */
export const outputAndExitCode = Effect.fn("Subprocess.outputAndExitCode")(
  function* (options: Run) {
    const stdio = yield* Stdio.Stdio;
    const handle = yield* pipeOutput(options);
    const [output, exitCode] = yield* Effect.all(
      [
        Stream.mkString(Stream.decodeText(handle.stdout)),
        handle.exitCode,
        Stream.run(handle.stderr, stdio.stderr({ endOnDone: false })),
      ],
      { concurrency: "unbounded" },
    );
    return { output, exitCode };
  },
  Effect.scoped,
  processNotStarted,
);

/**
 * Returns a successful tool's stdout as UTF-8 text.
 *
 * **When to use**
 *
 * Use when the result is only meaningful on success, as with `pnpm ls --json`.
 * The tool's stderr goes to the CLI's stderr as it runs.
 *
 * @category running
 * @since 1.0.0
 */
export const output = Effect.fn("Subprocess.output")(function* (options: Run) {
  const { output, exitCode } = yield* outputAndExitCode(options);
  yield* checkExitCode({ command: labelOf(options), exitCode });
  return output;
});
