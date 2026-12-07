import { NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import {
  Cause,
  ConfigProvider,
  Effect,
  Exit,
  Layer,
  Path,
  Queue,
  Runtime,
  Stdio,
  Terminal,
} from "effect";
import { TerminalCapabilities } from "effect/cli";
import { TestConsole } from "effect/testing";

/**
 * What a run sees of the machine, for tests that run a CLI on arguments and
 * assert stdout, stderr and the exit code. stdin is not a terminal unless a
 * test says so, as under an agent or the task runner.
 */

export interface Machine {
  /** stdin and stdout are terminals, so a prompt can be answered. */
  readonly terminal?: boolean;
  /** The terminal's input ends at the first prompt. */
  readonly cancelled?: boolean;
  /** stdout is a colour terminal. */
  readonly colors?: boolean;
  /** stderr is a terminal. */
  readonly stderrTerminal?: boolean;
  /** The directory the run starts in; the process's own unless a test says otherwise. */
  readonly cwd?: string;
}

/** The platform's paths, with `cwd` as the current directory. */
const pathsFrom = (cwd: string) =>
  Layer.effect(
    Path.Path,
    Effect.map(Path.Path, (path) =>
      Path.make({ ...path, resolve: (...segments) => path.resolve(cwd, ...segments) }),
    ),
  ).pipe(Layer.provide(Path.layer));

/**
 * A terminal whose input has already ended. Effect's Node terminal ends its
 * input on Ctrl-C, so this is what a prompt sees when someone presses it.
 */
const cancellingTerminal = Layer.succeed(
  Terminal.Terminal,
  Terminal.make({
    columns: Effect.succeed(80),
    rows: Effect.succeed(24),
    size: Effect.die("not used by this test"),
    readInput: Effect.gen(function* () {
      const input = yield* Queue.make<Terminal.UserInput, Cause.Done>();
      yield* Queue.end(input);
      return input;
    }),
    readLine: Effect.fail(new Terminal.QuitError({})),
    display: () => Effect.void,
  }),
);

/** The platform services a run needs, as `machine` describes them. */
const platform = (machine: Machine) =>
  Layer.mergeAll(
    NodeServices.layer,
    machine.cwd === undefined ? Layer.empty : pathsFrom(machine.cwd),
    machine.cancelled === true ? cancellingTerminal : Layer.empty,
    Stdio.layerTest({ stderrIsTerminal: Effect.succeed(machine.stderrTerminal ?? false) }),
    // No NO_COLOR or FORCE_COLOR from the test runner.
    ConfigProvider.layer(ConfigProvider.fromUnknown({})),
    // Plain output, whatever the test runner does to colour; a prompt only at a "terminal".
    Layer.succeed(TerminalCapabilities.TerminalCapabilities, {
      canColor: machine.colors ?? false,
      canAnimate: false,
      canPrompt: machine.terminal ?? false,
    }),
  );

/** Run `program` on `machine`; the exit code the process would end with. */
export const exitCode = <E>(
  program: Effect.Effect<void, E, Layer.Success<ReturnType<typeof platform>>>,
  machine: Machine = {},
) =>
  program.pipe(
    Effect.provide(platform(machine)),
    Effect.exit,
    Effect.map((exit) =>
      Exit.isSuccess(exit) ? 0 : Runtime.getErrorExitCode(Cause.squash(exit.cause)),
    ),
  );

export const stdout = Effect.map(TestConsole.logLines, (lines) => lines.map(String));
export const stderr = Effect.map(TestConsole.errorLines, (lines) => lines.map(String));

/** stdout as the one JSON value `--json` prints. */
export const json = Effect.map(stdout, (lines): unknown => {
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? "");
});
