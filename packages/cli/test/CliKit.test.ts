import { describe, expect, it } from "@effect/vitest";
import { Cause, Effect, Layer, Runtime, Schema } from "effect";
import { Command } from "effect/cli";
import * as CliKit from "@repo/cli/CliKit";
import * as CliKitError from "@repo/cli/CliKitError";
import * as Message from "@repo/cli/Message";
import * as Output from "@repo/cli/Output";
import * as RepoCliError from "@repo/cli/RepoCliError";
import { exitCode, json, stderr, stdout } from "./harness.ts";

/**
 * Seam A: CliKit's contract, through `CliKit.run` over a toy command tree
 * that exists only here. Each leaf returns a result or fails one way.
 */

class ToyUsage extends CliKitError.usage(
  Schema.TaggedError<ToyUsage, { readonly brand: unique symbol }>()("ToyUsage", {}),
) {
  get text() {
    return Message.msg`the toy needs another word`;
  }
}

class ToyRefused extends CliKitError.refused(
  Schema.TaggedError<ToyRefused, { readonly brand: unique symbol }>()("ToyRefused", {}),
) {
  get text() {
    return Message.msg`the toy won't`;
  }
}

class ToyFailed extends CliKitError.failed(
  Schema.TaggedError<ToyFailed, { readonly brand: unique symbol }>()("ToyFailed", {}),
) {
  get text() {
    return Message.msg`the toy's battery is flat`;
  }
}

/** A plain error: no wrapper, no exit code of its own. */
class Plain extends Schema.TaggedError<Plain, { readonly brand: unique symbol }>()("Plain", {
  message: Schema.String,
}) {}

/** An error declaring its own code, outside the four kinds. */
class Teapot extends Schema.TaggedError<Teapot, { readonly brand: unique symbol }>()("Teapot", {
  message: Schema.String,
}) {
  override get [Runtime.errorExitCode]() {
    return 42;
  }
}

/** Raised only in a nested group, so its tag reaches the root through `withSubcommands`. */
class Deep extends Schema.TaggedError<Deep, { readonly brand: unique symbol }>()("Deep", {
  message: Schema.String,
}) {}

const failing = <E>(name: string, error: E) => Command.make(name, {}, () => Effect.fail(error));

const greet = Command.make("greet", {}, () =>
  Effect.succeed({ greeting: "hello" }).pipe(
    Output.command({
      result: Schema.Struct({ greeting: Schema.String }),
      text: (result) => ({ stdout: [Message.msg`${result.greeting}`], stderr: [] }),
    }),
  ),
);

const deep = Command.make("deep").pipe(
  Command.withSubcommands([failing("down", new Deep({ message: "deep down" }))]),
);

const toy = Command.make("toy").pipe(
  Command.withSubcommands([
    greet,
    failing("misuse", new ToyUsage()),
    failing("refuse", new ToyRefused()),
    failing("fault", new ToyFailed()),
    failing("stop", new RepoCliError.Cancelled()),
    failing("plain", new Plain({ message: "plainly not" })),
    failing("teapot", new Teapot({ message: "short and stout" })),
    Command.make("crash", {}, () => Effect.die(new Error("boom"))),
    Command.make("halt", {}, () => Effect.interrupt),
    // A typed failure and a defect at once, as from two fibers run together.
    Command.make("spill", {}, () =>
      Effect.failCause(
        Cause.combine(Cause.fail(new ToyRefused()), Cause.die(new Error("cleanup broke"))),
      ),
    ),
    deep,
  ]),
);

const run = (args: ReadonlyArray<string>, exitKinds?: CliKit.ExitKinds<typeof toy>) =>
  exitCode(
    CliKit.run({
      command: toy,
      version: "1.2.3",
      args,
      layer: Layer.empty,
      ...(exitKinds === undefined ? {} : { exitKinds }),
    }),
  );

describe("a result", () => {
  it.effect("prints as text on stdout, exiting 0", () =>
    Effect.gen(function* () {
      expect(yield* run(["greet"])).toBe(0);
      expect(yield* stdout).toEqual(["hello"]);
    }),
  );

  it.effect("under --json is the result alone", () =>
    Effect.gen(function* () {
      expect(yield* run(["greet", "--json"])).toBe(0);
      expect(yield* json).toEqual({ greeting: "hello" });
    }),
  );
});

describe("each exit kind", () => {
  const kinds = [
    { leaf: "misuse", code: 2, tag: "ToyUsage", sentence: "the toy needs another word" },
    { leaf: "refuse", code: 1, tag: "ToyRefused", sentence: "the toy won't" },
    { leaf: "fault", code: 3, tag: "ToyFailed", sentence: "the toy's battery is flat" },
    { leaf: "stop", code: 130, tag: "Cancelled", sentence: "Cancelled." },
  ];

  it.effect.each(kinds)("$leaf exits $code with its sentence on stderr", (kind) =>
    Effect.gen(function* () {
      expect(yield* run([kind.leaf])).toBe(kind.code);
      expect(yield* stdout).toEqual([]);
      expect((yield* stderr).join("\n")).toContain(kind.sentence);
    }),
  );

  it.effect.each(kinds)("$leaf under --json exits $code as one JSON value", (kind) =>
    Effect.gen(function* () {
      expect(yield* run([kind.leaf, "--json"])).toBe(kind.code);
      expect(yield* json).toEqual({ _tag: kind.tag, message: kind.sentence });
    }),
  );
});

describe("a defect", () => {
  it.effect("exits 3 as Unexpected, with the stack on stderr", () =>
    Effect.gen(function* () {
      expect(yield* run(["crash"])).toBe(3);
      expect(yield* stdout).toEqual([]);
      const errors = (yield* stderr).join("\n");
      expect(errors).toContain("Unexpected failure: boom");
      expect(errors).toMatch(/\n\s+at /);
    }),
  );

  it.effect("under --json is one JSON value, with the stack on stderr", () =>
    Effect.gen(function* () {
      expect(yield* run(["crash", "--json"])).toBe(3);
      expect(yield* json).toMatchObject({
        _tag: "Unexpected",
        message: "Unexpected failure: boom",
      });
      expect((yield* stderr).join("\n")).toMatch(/\n\s+at /);
    }),
  );
  it.effect("alongside a typed failure is still Unexpected, with every defect on stderr", () =>
    Effect.gen(function* () {
      // Effect turns the typed failure into a defect too, so both are defects here.
      expect(yield* run(["spill", "--json"])).toBe(3);
      expect(yield* json).toMatchObject({ _tag: "Unexpected" });
      const errors = (yield* stderr).join("\n");
      expect(errors).toContain("cleanup broke");
      expect(errors).toContain("the toy won't");
    }),
  );
});

describe("an interruption", () => {
  it.effect("exits 130 as Cancelled", () =>
    Effect.gen(function* () {
      expect(yield* run(["halt"])).toBe(130);
      expect(yield* stderr).toContain("Cancelled.");
    }),
  );

  it.effect("under --json is one Cancelled", () =>
    Effect.gen(function* () {
      expect(yield* run(["halt", "--json"])).toBe(130);
      expect(yield* json).toEqual({ _tag: "Cancelled", message: "Cancelled." });
    }),
  );
});

describe("exit codes", () => {
  it.effect("a plain error exits 1", () =>
    Effect.gen(function* () {
      expect(yield* run(["plain"])).toBe(1);
    }),
  );

  it.effect("an error declaring its own code exits with it, even outside the four kinds", () =>
    Effect.gen(function* () {
      expect(yield* run(["teapot"])).toBe(42);
    }),
  );

  it.effect("exitKinds overrides Effect's default", () =>
    Effect.gen(function* () {
      expect(yield* run(["plain"], { Plain: "failed" })).toBe(3);
    }),
  );

  it.effect("exitKinds overrides an error's own code", () =>
    Effect.gen(function* () {
      expect(yield* run(["teapot"], { Teapot: "usage" })).toBe(2);
    }),
  );

  it.effect("exitKinds reaches an error from a nested group", () =>
    Effect.gen(function* () {
      expect(yield* run(["deep", "down"], { Deep: "cancelled" })).toBe(130);
    }),
  );
});

describe("--version", () => {
  it.effect("prints the version given to run", () =>
    Effect.gen(function* () {
      expect(yield* run(["--version"])).toBe(0);
      expect((yield* stdout).join("\n")).toContain("1.2.3");
    }),
  );
});

/**
 * Type-level: `exitKinds` takes only the root's own error tags, nested ones
 * included, minus CliKit's own errors, and only the four kinds. If any of
 * these stops failing to compile, its suppression becomes unused and
 * `vpr check` fails. Never run.
 */
export const exitKindsTypes = (): ReadonlyArray<CliKit.ExitKinds<typeof toy>> => [
  { Deep: "failed", Plain: "usage", Teapot: "refused" },
  // @ts-expect-error a misspelled tag
  { Plian: "failed" },
  // @ts-expect-error CliKit's own errors keep their kinds
  { Cancelled: "failed" },
  // @ts-expect-error only the four kinds
  { Plain: "fatal" },
];
