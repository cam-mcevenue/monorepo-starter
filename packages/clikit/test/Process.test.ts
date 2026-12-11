import { NodeServices } from "@effect/platform-node";
import { expect, layer } from "@effect/vitest";
import { Deferred, Effect, Sink, Stdio, Stream } from "effect";
import { CliError } from "effect/cli";
import { ChildProcess } from "effect/process";
import * as Process from "@camocado/clikit/Process";

layer(NodeServices.layer)("Process", (it) => {
  it.effect("streams tool output to stderr while the tool is still running", () =>
    Effect.gen(function* () {
      const progress = yield* Deferred.make<void>();
      const stderr: Array<string> = [];
      const stdout: Array<string | Uint8Array> = [];
      const decoder = new TextDecoder();
      const stdio = Stdio.layerTest({
        stdout: () => Sink.forEach((chunk) => Effect.sync(() => void stdout.push(chunk))),
        stderr: () =>
          Sink.forEach((chunk) =>
            Effect.gen(function* () {
              stderr.push(typeof chunk === "string" ? chunk : decoder.decode(chunk));
              yield* Deferred.succeed(progress, undefined);
            }),
          ),
      });
      // The child can finish only once its progress reaches the parent's stderr.
      const stdin = Stream.fromEffect(
        Deferred.await(progress).pipe(Effect.as(new TextEncoder().encode("continue"))),
      );
      const command = ChildProcess.make(
        process.execPath,
        [
          "-e",
          `process.stdout.write("installing\\n");
           process.stdin.on("end", () => process.stderr.write("installed\\n"));
           process.stdin.resume();`,
        ],
        { stdin, stdout: "inherit" },
      );
      yield* Process.run({ command }).pipe(Effect.provide(stdio));
      expect(stderr.join("")).toBe("installing\ninstalled\n");
      expect(stdout).toEqual([]);
    }),
  );

  it.effect("names a tool that could not be started", () =>
    Effect.gen(function* () {
      const tool = "clikit-test-no-such-executable";
      const error = yield* Process.run({ command: ChildProcess.make(tool) }).pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "ProcessNotStarted", command: tool });
      expect(CliError.getUserMessage(error)).toContain(`Failed to run ${tool}`);
    }),
  );

  it.effect("names a tool and its non-zero exit code", () =>
    Effect.gen(function* () {
      const command = ChildProcess.make(process.execPath, ["-e", "process.exit(7)"]);
      const error = yield* Process.run({ command, label: "test tool" }).pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "ProcessExited", command: "test tool", exitCode: 7 });
      expect(CliError.getUserMessage(error)).toBe("test tool exited with 7");
    }),
  );

  it.effect("returns the compiler's stdout and exit code while forwarding its stderr", () =>
    Effect.gen(function* () {
      const stderr: Array<string> = [];
      const decoder = new TextDecoder();
      const stdio = Stdio.layerTest({
        stderr: () =>
          Sink.forEach((chunk) =>
            Effect.sync(
              () => void stderr.push(typeof chunk === "string" ? chunk : decoder.decode(chunk)),
            ),
          ),
      });
      const command = ChildProcess.make(process.execPath, [
        "-e",
        `process.stdout.write("type error\\n");
         process.stderr.write("compiler notice\\n");
         process.exitCode = 2;`,
      ]);
      const report = yield* Process.outputAndExitCode({ command }).pipe(Effect.provide(stdio));
      expect(report).toEqual({ output: "type error\n", exitCode: 2 });
      expect(stderr.join("")).toBe("compiler notice\n");
    }),
  );

  it.effect("rejects stdout from a tool that exited non-zero", () =>
    Effect.gen(function* () {
      const command = ChildProcess.make(process.execPath, [
        "-e",
        'process.stdout.write("[]"); process.exitCode = 3;',
      ]);
      const error = yield* Process.output({ command, label: "test tool" }).pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "ProcessExited", command: "test tool", exitCode: 3 });
    }),
  );
});
