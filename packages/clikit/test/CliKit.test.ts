import { describe, expect, it } from "@effect/vitest";
import { Cause, Effect, Layer, Runtime, Schema } from "effect";
import { Argument, Command, Flag, GlobalFlag } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Interaction from "@camocado/clikit/Interaction";
import * as Message from "@camocado/clikit/Message";
import * as Output from "@camocado/clikit/Output";
import * as Style from "@camocado/clikit/Style";
import * as Testing from "@camocado/clikit/Testing";

/**
 * Seam A: CliKit's contract, through `CliKit.run` over a toy command tree
 * that exists only here. Each leaf returns a result or fails one way.
 */

class ToyUsage extends CliKitError.usage(
  Schema.TaggedError<ToyUsage, { readonly brand: unique symbol }>()("ToyUsage", {}),
) {
  override get text() {
    return Message.msg`the toy needs another word`;
  }
}

class ToyRefused extends CliKitError.refused(
  Schema.TaggedError<ToyRefused, { readonly brand: unique symbol }>()("ToyRefused", {}),
) {
  override get text() {
    return Message.msg`the toy won't`;
  }
}

class ToyFailed extends CliKitError.failed(
  Schema.TaggedError<ToyFailed, { readonly brand: unique symbol }>()("ToyFailed", {}),
) {
  override get text() {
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

/**
 * Tagged with a name every object inherits, and declaring its own code, so a
 * lookup in `exitKinds` that isn't limited to own keys hides that code.
 */
class Inherited extends Schema.TaggedError<Inherited, { readonly brand: unique symbol }>()(
  "constructor",
  { message: Schema.String },
) {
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
      text: (result) => Effect.succeed([result.greeting]),
    }),
  ),
);

/** A Result whose text is styled by meaning. */
const shout = Command.make("shout", {}, () =>
  Effect.succeed({ word: "hey" }).pipe(
    Output.command({
      result: Schema.Struct({ word: Schema.String }),
      text: (result) =>
        Effect.map(Style.Style, (style) => [`${style.success(result.word)} ${style.code("x")}`]),
    }),
  ),
);

const deep = Command.make("deep").pipe(
  Command.withSubcommands([failing("down", new Deep({ message: "deep down" }))]),
);

/**
 * Two prompted parameters, a positional `<target>` and `--tag` with a
 * metavar, and `--region`, asked only for production, so not marked.
 */
const deploy = Command.make(
  "deploy",
  {
    target: Argument.String("target").pipe(Argument.optional, CliKit.prompted),
    tag: Flag.String("tag").pipe(
      Flag.withMetavar("image-tag"),
      Flag.withAlias("t"),
      Flag.optional,
      CliKit.prompted,
    ),
    region: Flag.String("region").pipe(Flag.optional),
    verbose: Flag.Boolean("verbose").pipe(Flag.withDefault(false)),
  },
  (options) =>
    Effect.gen(function* () {
      const interaction = yield* Interaction.Interaction;
      const target = yield* interaction.orAsk(options.target, {
        message: "Target?",
        flag: "<target>",
      });
      const tag = yield* interaction.orAsk(options.tag, { message: "Image tag?", flag: "--tag" });
      const region =
        target === "production"
          ? yield* interaction.orAsk(options.region, { message: "Region?", flag: "--region" })
          : "local";
      return { target, tag, region };
    }).pipe(
      Output.command({
        result: Schema.Struct({ target: Schema.String, tag: Schema.String, region: Schema.String }),
        text: (result) => Effect.succeed([result.target]),
      }),
    ),
);

/**
 * A global flag that takes a value, which Effect reads anywhere on the line,
 * so its value can come before a subcommand spelled the same.
 */
const Profile = GlobalFlag.Setting("profile")({
  flag: Flag.String("profile").pipe(Flag.withDefault("dev")),
});

const toy = Command.make("toy").pipe(
  Command.withSubcommands([
    greet,
    shout,
    deploy,
    failing("misuse", new ToyUsage()),
    failing("refuse", new ToyRefused()),
    failing("fault", new ToyFailed()),
    failing("stop", new CliKitError.Cancelled()),
    failing("plain", new Plain({ message: "plainly not" })),
    failing("teapot", new Teapot({ message: "short and stout" })),
    Command.make("crash", {}, () => Effect.die(new Error("boom"))),
    Command.make("throw", {}, () =>
      Effect.sync(() => {
        throw new Error("thrown");
      }),
    ),
    Command.make("halt", {}, () => Effect.interrupt),
    // A typed failure and a defect at once, as from two fibers run together.
    Command.make("spill", {}, () =>
      Effect.failCause(
        Cause.combine(Cause.fail(new ToyRefused()), Cause.die(new Error("cleanup broke"))),
      ),
    ),
    // A leaf defined without a handler: a programming bug.
    Command.make("bare"),
    deep,
  ]),
  Command.withGlobalFlags([Profile]),
);

const run = (
  args: ReadonlyArray<string>,
  exitKinds?: CliKit.ExitKinds<typeof toy>,
  machine?: Testing.Machine,
) =>
  Testing.exitCode(
    CliKit.run({
      command: toy,
      version: "1.2.3",
      args,
      layer: Layer.empty,
      ...(exitKinds === undefined ? {} : { exitKinds }),
    }),
    machine,
  );

/** The root's subcommands, in the order it lists them. */
const rootCommands = [
  "greet",
  "shout",
  "deploy",
  "misuse",
  "refuse",
  "fault",
  "stop",
  "plain",
  "teapot",
  "crash",
  "throw",
  "halt",
  "spill",
  "bare",
  "deep",
];

describe("a result", () => {
  it.effect("prints as text on stdout, exiting 0", () =>
    Effect.gen(function* () {
      expect(yield* run(["greet"])).toBe(0);
      expect(yield* Testing.stdout).toEqual(["hello"]);
    }),
  );

  it.effect("under --json is the result alone", () =>
    Effect.gen(function* () {
      expect(yield* run(["greet", "--json"])).toBe(0);
      expect(yield* Testing.json).toEqual({ greeting: "hello" });
    }),
  );
});

describe("a Result's text, styled", () => {
  it.effect("is plain when the terminal can't colour", () =>
    Effect.gen(function* () {
      expect(yield* run(["shout"])).toBe(0);
      expect(yield* Testing.stdout).toEqual(["hey x"]);
    }),
  );

  it.effect("is coloured by meaning when it can", () =>
    Effect.gen(function* () {
      expect(yield* run(["shout"], undefined, { colors: true })).toBe(0);
      expect(yield* Testing.stdout).toEqual([
        "\x1b[1m\x1b[32mhey\x1b[39m\x1b[22m \x1b[36mx\x1b[39m",
      ]);
    }),
  );

  it.effect("under --json is the Result, with no escape code", () =>
    Effect.gen(function* () {
      expect(yield* run(["shout", "--json"], undefined, { colors: true })).toBe(0);
      expect(yield* Testing.json).toEqual({ word: "hey" });
    }),
  );
});

describe("a prompted parameter", () => {
  it.effect("given, is not asked for", () =>
    Effect.gen(function* () {
      expect(yield* run(["deploy", "staging", "--tag", "v1", "--json"])).toBe(0);
      expect(yield* Testing.json).toEqual({ target: "staging", tag: "v1", region: "local" });
    }),
  );

  it.effect("missing, is asked for when someone can answer", () =>
    Effect.gen(function* () {
      // Asking meets an ended input, so a question shows as Cancelled (130).
      const code = yield* Testing.exitCode(
        CliKit.run({ command: toy, version: "1.2.3", args: ["deploy"], layer: Layer.empty }),
        { terminal: true, cancelled: true },
      );
      expect(code).toBe(130);
    }),
  );

  it.effect("missing with nobody to answer, refuses naming every one missing in one line", () =>
    Effect.gen(function* () {
      expect(yield* run(["deploy", "--json"])).toBe(2);
      expect(yield* Testing.json).toEqual({
        _tag: "MissingInput",
        message:
          "no prompt can be answered here, so pass <target>\n  toy deploy --json <target> --tag <image-tag>",
        flags: ["<target>"],
        usage: "toy deploy --json <target> --tag <image-tag>",
      });
    }),
  );

  it.effect("keeps a global flag's value spelled like the subcommand after it", () =>
    Effect.gen(function* () {
      expect(yield* run(["--profile", "deploy", "--json", "deploy", "--tag", "v1"])).toBe(2);
      expect(yield* Testing.json).toMatchObject({
        _tag: "MissingInput",
        usage: "toy deploy --profile deploy --json --tag v1 <target>",
      });
    }),
  );

  it.effect("under --no-input at a terminal, refuses the same way, keeping the flags given", () =>
    Effect.gen(function* () {
      const code = yield* Testing.exitCode(
        CliKit.run({
          command: toy,
          version: "1.2.3",
          args: ["--no-input", "deploy", "--verbose"],
          layer: Layer.empty,
        }),
        { terminal: true },
      );
      expect(code).toBe(2);
      expect((yield* Testing.stderr).join("\n")).toContain(
        "toy deploy --no-input --verbose <target> --tag <image-tag>",
      );
    }),
  );

  it.effect.each([
    {
      args: ["deploy", "--tag", "v1", "--json"],
      usage: "toy deploy --tag v1 --json <target>",
    },
    { args: ["deploy", "--tag=v1", "--json"], usage: "toy deploy --tag=v1 --json <target>" },
    { args: ["deploy", "-t", "v1", "--json"], usage: "toy deploy -t v1 --json <target>" },
    {
      // A boolean flag takes a true or false that follows it as its value.
      args: ["deploy", "--verbose", "true", "--json"],
      usage: "toy deploy --verbose true --json <target> --tag <image-tag>",
    },
    {
      args: ["deploy", "staging", "--verbose", "--json"],
      usage: "toy deploy staging --verbose --json --tag <image-tag>",
    },
    {
      args: ["deploy", "--json", "--", "staging"],
      usage: "toy deploy --json --tag <image-tag> -- staging",
    },
  ])("$args leaves out what was given", ({ args, usage }) =>
    Effect.gen(function* () {
      expect(yield* run(args)).toBe(2);
      expect(yield* Testing.json).toMatchObject({ _tag: "MissingInput", usage });
    }),
  );

  it.effect("asked only sometimes, is named only when it is the one asked", () =>
    Effect.gen(function* () {
      expect(yield* run(["deploy", "production", "--tag", "v1", "--json"])).toBe(2);
      expect(yield* Testing.json).toMatchObject({
        _tag: "MissingInput",
        flags: ["--region"],
        usage: "toy deploy production --tag v1 --json --region <region>",
      });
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
      expect(yield* Testing.stdout).toEqual([]);
      expect((yield* Testing.stderr).join("\n")).toContain(kind.sentence);
    }),
  );

  it.effect.each(kinds)("$leaf under --json exits $code as one JSON value", (kind) =>
    Effect.gen(function* () {
      expect(yield* run([kind.leaf, "--json"])).toBe(kind.code);
      expect(yield* Testing.json).toEqual({ _tag: kind.tag, message: kind.sentence });
    }),
  );
});

describe("a defect", () => {
  it.effect("exits 3 as Unexpected, with the stack on stderr", () =>
    Effect.gen(function* () {
      expect(yield* run(["crash"])).toBe(3);
      expect(yield* Testing.stdout).toEqual([]);
      const errors = (yield* Testing.stderr).join("\n");
      expect(errors).toContain("Unexpected failure: boom");
      expect(errors).toMatch(/\n\s+at /);
    }),
  );

  it.effect("under --json is one JSON value, with the stack on stderr", () =>
    Effect.gen(function* () {
      expect(yield* run(["crash", "--json"])).toBe(3);
      expect(yield* Testing.json).toMatchObject({
        _tag: "Unexpected",
        message: "Unexpected failure: boom",
      });
      expect((yield* Testing.stderr).join("\n")).toMatch(/\n\s+at /);
    }),
  );
  it.effect("thrown inside Effect.sync exits 3 as Unexpected, with the stack on stderr", () =>
    Effect.gen(function* () {
      expect(yield* run(["throw"])).toBe(3);
      expect(yield* Testing.stdout).toEqual([]);
      const errors = (yield* Testing.stderr).join("\n");
      expect(errors).toContain("Unexpected failure: thrown");
      expect(errors).toMatch(/\n\s+at /);
    }),
  );

  it.effect("alongside a typed failure is still Unexpected, with every defect on stderr", () =>
    Effect.gen(function* () {
      expect(yield* run(["spill", "--json"])).toBe(3);
      // The sentence names the defect, not the typed failure beside it.
      expect(yield* Testing.json).toMatchObject({
        _tag: "Unexpected",
        message: "Unexpected failure: cleanup broke",
      });
      const errors = (yield* Testing.stderr).join("\n");
      expect(errors).toContain("cleanup broke");
      expect(errors).toContain("the toy won't");
    }),
  );
});

describe("an interruption", () => {
  it.effect("exits 130 as Cancelled", () =>
    Effect.gen(function* () {
      expect(yield* run(["halt"])).toBe(130);
      expect(yield* Testing.stderr).toContain("Cancelled.");
    }),
  );

  it.effect("under --json is one Cancelled", () =>
    Effect.gen(function* () {
      expect(yield* run(["halt", "--json"])).toBe(130);
      expect(yield* Testing.json).toEqual({ _tag: "Cancelled", message: "Cancelled." });
    }),
  );
});

describe("exit codes", () => {
  it.effect("an error tagged like an inherited property keeps its own code", () =>
    Effect.gen(function* () {
      // A tree of its own: a `constructor` tag in the toy's type would clash
      // with every object's own `constructor` in `exitKinds`.
      const inherited = Command.make("inherited", {}, () =>
        Effect.fail(new Inherited({ message: "named like a built-in" })),
      );
      expect(
        yield* Testing.exitCode(
          CliKit.run({ command: inherited, version: "1.2.3", args: [], layer: Layer.empty }),
        ),
      ).toBe(42);
    }),
  );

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

describe("a group without a subcommand", () => {
  it.effect("at the root exits 2 with the error on stderr, not a help dump", () =>
    Effect.gen(function* () {
      expect(yield* run([])).toBe(2);
      expect(yield* Testing.stdout).toEqual([]);
      const errors = (yield* Testing.stderr).join("\n");
      expect(errors).toContain(`no command given. Available: ${rootCommands.join(", ")}`);
      expect(errors).toContain("toy <command>");
      expect(errors).not.toContain("USAGE");
    }),
  );

  it.effect("at the root under --json is one MissingSubcommand", () =>
    Effect.gen(function* () {
      expect(yield* run(["--json"])).toBe(2);
      expect(yield* Testing.json).toEqual({
        _tag: "MissingSubcommand",
        message: `no command given. Available: ${rootCommands.join(", ")}\n  toy <command> --json`,
        usage: "toy <command> --json",
        available: rootCommands,
      });
    }),
  );

  it.effect("nested exits 2 listing its own subcommands", () =>
    Effect.gen(function* () {
      expect(yield* run(["deep"])).toBe(2);
      expect(yield* Testing.stdout).toEqual([]);
      const errors = (yield* Testing.stderr).join("\n");
      expect(errors).toContain("no command given. Available: down");
      expect(errors).toContain("toy deep <command>");
      expect(errors).not.toContain("USAGE");
    }),
  );

  it.effect("nested under --json keeps the arguments as given", () =>
    Effect.gen(function* () {
      expect(yield* run(["--no-input", "deep", "--json"])).toBe(2);
      expect(yield* Testing.json).toMatchObject({
        _tag: "MissingSubcommand",
        usage: "toy deep <command> --no-input --json",
        available: ["down"],
      });
    }),
  );

  it.effect("starts its command with the invocation given to run", () =>
    Effect.gen(function* () {
      const code = yield* Testing.exitCode(
        CliKit.run({
          command: toy,
          invocation: "npx toy",
          version: "1.2.3",
          args: ["deep", "--json"],
          layer: Layer.empty,
        }),
      );
      expect(code).toBe(2);
      expect(yield* Testing.json).toMatchObject({ usage: "npx toy deep <command> --json" });
    }),
  );

  it.effect.each([
    { args: ["--help"], path: "toy" },
    { args: ["--help", "--json"], path: "toy" },
    { args: ["deep", "--help"], path: "toy deep" },
    { args: ["deep", "--help", "--json"], path: "toy deep" },
  ])("$args prints help on stdout and exits 0", ({ args, path }) =>
    Effect.gen(function* () {
      expect(yield* run(args)).toBe(0);
      expect((yield* Testing.stdout).join("\n")).toContain(`${path} <subcommand>`);
    }),
  );
});

describe("a leaf with no handler", () => {
  it.effect("exits 3 as Unexpected", () =>
    Effect.gen(function* () {
      expect(yield* run(["bare"])).toBe(3);
      expect((yield* Testing.stderr).join("\n")).toContain("Unexpected failure");
    }),
  );

  it.effect("under --json is one Unexpected", () =>
    Effect.gen(function* () {
      expect(yield* run(["bare", "--json"])).toBe(3);
      expect(yield* Testing.json).toMatchObject({ _tag: "Unexpected" });
    }),
  );
});

describe("--version", () => {
  it.effect("prints the version given to run", () =>
    Effect.gen(function* () {
      expect(yield* run(["--version"])).toBe(0);
      expect((yield* Testing.stdout).join("\n")).toContain("1.2.3");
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

describe("the invocation", () => {
  /** A tool whose examples are written from the command path, and a command that names the invocation. */
  const tool = Command.make("tool").pipe(
    Command.withExamples(({ commandPath }) => [
      { command: `${commandPath.join(" ")} where`, description: "Where to run it from" },
      { command: "toolish where", description: "Starts with another word" },
    ]),
    Command.withSubcommands([
      Command.make("where", {}, () =>
        Effect.gen(function* () {
          return { invocation: yield* CliKit.Invocation };
        }).pipe(
          Output.command({
            result: Schema.Struct({ invocation: Schema.String }),
            text: (result) => Effect.succeed([result.invocation]),
          }),
        ),
      ),
    ]),
  );
  const runTool = (args: ReadonlyArray<string>, invocation?: string) =>
    Testing.exitCode(
      CliKit.run({
        command: tool,
        ...(invocation === undefined ? {} : { invocation }),
        version: "1.2.3",
        args,
        layer: Layer.empty,
      }),
    );

  it.effect("is readable by a running command", () =>
    Effect.gen(function* () {
      expect(yield* runTool(["where"], "npx tool")).toBe(0);
      expect(yield* Testing.stdout).toEqual(["npx tool"]);
    }),
  );

  it.effect("defaults to the root command's name", () =>
    Effect.gen(function* () {
      expect(yield* runTool(["where"])).toBe(0);
      expect(yield* Testing.stdout).toEqual(["tool"]);
    }),
  );

  it.effect("replaces the root command's name at the start of each help example", () =>
    Effect.gen(function* () {
      expect(yield* runTool(["--help"], "npx tool")).toBe(0);
      const help = (yield* Testing.stdout).join("\n");
      expect(help).toContain("npx tool where");
      expect(help).toContain("toolish where");
      expect(help).not.toContain("npx toolish");
    }),
  );

  it.effect("replaces it in help printed for a command line that doesn't parse", () =>
    Effect.gen(function* () {
      expect(yield* runTool(["--bogus"], "npx tool")).toBe(2);
      expect((yield* Testing.stderr).join("\n")).toContain("npx tool where");
    }),
  );
});
