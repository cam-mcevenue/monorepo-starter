import { NodeServices } from "@effect/platform-node";
import { expect, layer } from "@effect/vitest";
import {
  Deferred,
  Effect,
  FileSystem,
  Layer,
  Path,
  Ref,
  Schema,
  Sink,
  Stdio,
  Stream,
} from "effect";
import { Command, TerminalCapabilities } from "effect/cli";
import { ChildProcess } from "effect/process";
import { TestConsole } from "effect/testing";
import { CliKit, Output, Subprocess } from "@camocado/clikit";

const record = ({
  output,
  chunk,
}: {
  readonly output: Ref.Ref<string>;
  readonly chunk: string | Uint8Array;
}) =>
  Ref.update(output, (text) =>
    text.concat(typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk)),
  );

const runCli = ({
  tool,
  stdio,
}: {
  readonly tool: Subprocess.Run;
  readonly stdio?: Partial<Stdio.Stdio>;
}) => {
  const command = Command.make("test", {}, () =>
    Subprocess.run(tool).pipe(
      Effect.as({ completed: true }),
      Output.command({
        result: Schema.Struct({ completed: Schema.Boolean }),
        text: () => Effect.succeed(["Completed"]),
      }),
    ),
  );
  const terminal = Layer.merge(
    Stdio.layerTest({ args: Effect.succeed(["--json"]), ...stdio }),
    Layer.succeed(TerminalCapabilities.TerminalCapabilities, {
      canColor: false,
      canAnimate: false,
      canPrompt: false,
    }),
  );
  const environment = CliKit.layer({ invocation: "test", rootMarker: "pnpm-workspace.yaml" }).pipe(
    Layer.provideMerge(terminal),
    Layer.merge(Layer.fresh(TestConsole.layer)),
  );
  return Effect.gen(function* () {
    const result = yield* Effect.result(
      Command.run(CliKit.withRunMode(command), { version: "1.0.0" }),
    );
    const stdout = (yield* TestConsole.logLines).map(String).join("\n");
    const stderr = (yield* TestConsole.errorLines).map(String).join("\n");
    return { result, stdout, stderr };
  }).pipe(Effect.provide(environment));
};

layer(NodeServices.layer)("Subprocess", (it) => {
  it.effect("streams tool output to stderr while the tool is still running", () =>
    Effect.gen(function* () {
      const progress = yield* Deferred.make<void>();
      const stderr = yield* Ref.make("");
      const stdout = yield* Ref.make("");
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
      const cli = yield* runCli({
        tool: { command },
        stdio: {
          stdout: () => Sink.forEach((chunk) => record({ output: stdout, chunk })),
          stderr: () =>
            Sink.forEach((chunk) =>
              record({ output: stderr, chunk }).pipe(
                Effect.andThen(Deferred.succeed(progress, undefined)),
              ),
            ),
        },
      });
      yield* Effect.fromResult(cli.result);
      expect(yield* Ref.get(stderr)).toBe("installing\ninstalled\n");
      expect(yield* Ref.get(stdout)).toBe("");
      expect(JSON.parse(cli.stdout)).toEqual({ completed: true });
    }),
  );

  it.effect("names a tool that could not be started relative to the CLI's root", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(path.resolve(import.meta.dirname, "../../.."));
      const tool = "clikit-test-no-such-executable";
      const executable = path.join(root, tool);
      const cli = yield* runCli({ tool: { command: ChildProcess.make(executable) } });
      const error = yield* Effect.fromResult(cli.result).pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "ProcessNotStarted", command: executable });
      expect(cli.stdout).toBe("");
      expect(cli.stderr).toContain(`ERROR\n  Failed to run ${tool}`);
    }),
  );

  it.effect("names a tool and its non-zero exit code", () =>
    Effect.gen(function* () {
      const command = ChildProcess.make(process.execPath, ["-e", "process.exit(7)"]);
      const cli = yield* runCli({ tool: { command, label: "test tool" } });
      const error = yield* Effect.fromResult(cli.result).pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "ProcessExited", command: "test tool", exitCode: 7 });
      expect(cli.stdout).toBe("");
      expect(cli.stderr).toContain("ERROR\n  test tool exited with 7");
    }),
  );

  it.effect("returns the compiler's stdout and exit code while forwarding its stderr", () =>
    Effect.gen(function* () {
      const stderr = yield* Ref.make("");
      const stdio = Stdio.layerTest({
        stderr: () => Sink.forEach((chunk) => record({ output: stderr, chunk })),
      });
      const command = ChildProcess.make(process.execPath, [
        "-e",
        `process.stdout.write("type error\\n");
         process.stderr.write("compiler notice\\n");
         process.exitCode = 2;`,
      ]);
      const report = yield* Subprocess.outputAndExitCode({ command }).pipe(Effect.provide(stdio));
      expect(report).toEqual({ output: "type error\n", exitCode: 2 });
      expect(yield* Ref.get(stderr)).toBe("compiler notice\n");
    }),
  );

  it.effect("rejects stdout from a tool that exited non-zero", () =>
    Effect.gen(function* () {
      const command = ChildProcess.make(process.execPath, [
        "-e",
        'process.stdout.write("[]"); process.exitCode = 3;',
      ]);
      const error = yield* Subprocess.output({ command, label: "test tool" }).pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "ProcessExited", command: "test tool", exitCode: 3 });
    }),
  );
});
