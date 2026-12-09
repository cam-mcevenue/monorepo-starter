import * as NodeFs from "node:fs";
import * as NodeOs from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Option, Runtime, Schema } from "effect";
import { Argument, CliError, Command, Flag, GlobalFlag } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Interaction from "@camocado/clikit/Interaction";
import * as Output from "@camocado/clikit/Output";
import * as Style from "@camocado/clikit/Style";
import * as Testing from "@camocado/clikit/Testing";

/**
 * Seam A: CliKit's contract, through `CliKit.run` over a toy command tree
 * that exists only here. Each leaf returns a result or fails one way.
 */

/** An error meant for people: Effect prints its `userMessage`. */
class Refused extends Schema.TaggedError<Refused, { readonly brand: unique symbol }>()("Refused", {
  what: Schema.String,
}) {
  override get message() {
    return `the toy won't ${this.what}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** An error naming paths, one inside the toy's root and one outside it. */
class Lost extends Schema.TaggedError<Lost, { readonly brand: unique symbol }>()("Lost", {
  paths: Schema.Array(Schema.String),
}) {
  override get message() {
    return `lost: ${this.paths.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** A plain error: no `userMessage`, no exit code of its own. */
class Plain extends Schema.TaggedError<Plain, { readonly brand: unique symbol }>()("Plain", {
  message: Schema.String,
}) {}

/** An error declaring its own code. */
class Teapot extends Schema.TaggedError<Teapot, { readonly brand: unique symbol }>()("Teapot", {
  message: Schema.String,
}) {
  override get [Runtime.errorExitCode]() {
    return 42;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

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
  Command.withSubcommands([failing("down", new Plain({ message: "deep down" }))]),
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

/** A choice built at run time: `--size` from `sizes`, which `--none` empties. */
const pick = Command.make(
  "pick",
  {
    size: Flag.String("size").pipe(Flag.optional, CliKit.prompted),
    none: Flag.Boolean("none").pipe(Flag.withDefault(false)),
  },
  (options) =>
    Interaction.resolveChoice({
      provided: options.size,
      flag: "--size",
      message: "Size?",
      choices: Effect.succeed(options.none ? [] : ["small", "large"]),
      what: "sizes",
    }).pipe(
      Effect.map((size) => ({ size })),
      Output.command({
        result: Schema.Struct({ size: Schema.String }),
        text: (result) => Effect.succeed([result.size]),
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
    pick,
    failing("refuse", new Refused({ what: "go" })),
    failing("lose", new Lost({ paths: ["/toy/src/a.ts", "/elsewhere/b.ts"] })),
    Command.make("root", {}, () =>
      Effect.gen(function* () {
        return { root: Option.getOrElse(yield* CliKit.Root, () => "none") };
      }).pipe(
        Output.command({
          result: Schema.Struct({ root: Schema.String }),
          text: (result) => Effect.succeed([result.root]),
        }),
      ),
    ),
    failing("plain", new Plain({ message: "plainly not" })),
    failing("teapot", new Teapot({ message: "short and stout" })),
    Command.make("crash", {}, () => Effect.die(new Error("boom"))),
    Command.make("halt", {}, () => Effect.interrupt),
    deep,
  ]),
  Command.withGlobalFlags([Profile]),
);

const run = (args: ReadonlyArray<string>, machine?: Testing.Machine) =>
  Testing.exitCode(
    CliKit.run({ command: toy, version: "1.2.3", args, layer: Layer.empty }),
    machine,
  );

/** stderr as one string. */
const stderr = Effect.map(Testing.stderr, (lines) => lines.join("\n"));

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
      expect(yield* run(["shout"], { colors: true })).toBe(0);
      expect(yield* Testing.stdout).toEqual([
        "\x1b[1m\x1b[32mhey\x1b[39m\x1b[22m \x1b[36mx\x1b[39m",
      ]);
    }),
  );

  it.effect("under --json is the Result, with no escape code", () =>
    Effect.gen(function* () {
      expect(yield* run(["shout", "--json"], { colors: true })).toBe(0);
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

  it.effect("missing, is asked for when someone can answer, and quitting there exits 130", () =>
    Effect.gen(function* () {
      // Asking meets an ended input: the person quit at the prompt.
      expect(yield* run(["deploy"], { terminal: true, cancelled: true })).toBe(130);
      expect(yield* Testing.stdout).toEqual([]);
    }),
  );

  it.effect("missing with nobody to answer, fails naming every one missing in one command", () =>
    Effect.gen(function* () {
      expect(yield* run(["deploy"])).toBe(1);
      expect(yield* Testing.stdout).toEqual([]);
      expect(yield* stderr).toContain(
        "ERROR\n  no prompt can be answered here, so pass <target>\n  toy deploy <target> --tag <image-tag>",
      );
    }),
  );

  it.effect("keeps a global flag's value spelled like the subcommand after it", () =>
    Effect.gen(function* () {
      expect(yield* run(["--profile", "deploy", "deploy", "--tag", "v1"])).toBe(1);
      expect(yield* stderr).toContain("toy deploy --profile deploy --tag v1 <target>");
    }),
  );

  it.effect("under --no-input at a terminal, fails the same way, keeping the flags given", () =>
    Effect.gen(function* () {
      expect(yield* run(["--no-input", "deploy", "--verbose"], { terminal: true })).toBe(1);
      expect(yield* stderr).toContain("toy deploy --no-input --verbose <target> --tag <image-tag>");
    }),
  );

  it.effect.each([
    { args: ["deploy", "--tag", "v1"], usage: "toy deploy --tag v1 <target>" },
    { args: ["deploy", "--tag=v1"], usage: "toy deploy --tag=v1 <target>" },
    { args: ["deploy", "-t", "v1"], usage: "toy deploy -t v1 <target>" },
    {
      // A boolean flag takes a true or false that follows it as its value.
      args: ["deploy", "--verbose", "true"],
      usage: "toy deploy --verbose true <target> --tag <image-tag>",
    },
    {
      args: ["deploy", "staging", "--verbose"],
      usage: "toy deploy staging --verbose --tag <image-tag>",
    },
    { args: ["deploy", "--", "staging"], usage: "toy deploy --tag <image-tag> -- staging" },
  ])("$args leaves out what was given", ({ args, usage }) =>
    Effect.gen(function* () {
      expect(yield* run(args)).toBe(1);
      expect(yield* stderr).toContain(`\n  ${usage}`);
    }),
  );

  it.effect("asked only sometimes, is named only when it is the one asked", () =>
    Effect.gen(function* () {
      expect(yield* run(["deploy", "production", "--tag", "v1"])).toBe(1);
      expect(yield* stderr).toContain(
        "so pass --region\n  toy deploy production --tag v1 --region <region>",
      );
    }),
  );
});

describe("a choice", () => {
  it.effect("missing with nobody to answer, lists the values to choose from", () =>
    Effect.gen(function* () {
      expect(yield* run(["pick"])).toBe(1);
      expect(yield* stderr).toContain(
        "so pass --size. Available: small, large\n  toy pick --size <size>",
      );
    }),
  );

  it.effect.each([{ terminal: false }, { terminal: true }])(
    "built empty, fails with EmptyChoices naming what was looked for (terminal: $terminal)",
    (machine) =>
      Effect.gen(function* () {
        expect(yield* run(["pick", "--none"], machine)).toBe(1);
        expect(yield* Testing.stdout).toEqual([]);
        expect(yield* stderr).toContain("ERROR\n  No sizes found");
      }),
  );
});

describe("a failure", () => {
  it.effect("meant for people prints its message under Effect's ERROR heading, exiting 1", () =>
    Effect.gen(function* () {
      expect(yield* run(["refuse"])).toBe(1);
      expect(yield* Testing.stdout).toEqual([]);
      expect(yield* stderr).toContain("ERROR\n  the toy won't go");
    }),
  );

  it.effect.each(["refuse", "deploy", "pick --none"])(
    "%s under --json leaves stdout empty and prints its message on stderr",
    (command) =>
      Effect.gen(function* () {
        expect(yield* run([...command.split(" "), "--json"])).toBe(1);
        expect(yield* Testing.stdout).toEqual([]);
        expect(yield* stderr).toContain("ERROR\n  ");
      }),
  );

  it.effect("without userMessage exits 1, left to the runtime to report", () =>
    Effect.gen(function* () {
      expect(yield* run(["plain"])).toBe(1);
      expect(yield* Testing.stdout).toEqual([]);
      expect(yield* Testing.stderr).toEqual([]);
    }),
  );

  it.effect("from a nested group exits 1", () =>
    Effect.gen(function* () {
      expect(yield* run(["deep", "down"])).toBe(1);
    }),
  );

  it.effect("declaring its own code exits with it", () =>
    Effect.gen(function* () {
      expect(yield* run(["teapot"])).toBe(42);
      expect(yield* stderr).toContain("short and stout");
    }),
  );

  it.effect("from the CLI's layer is printed as one from a command", () =>
    Effect.gen(function* () {
      const code = yield* Testing.exitCode(
        CliKit.run({
          command: toy,
          version: "1.2.3",
          args: ["greet"],
          layer: Layer.effectDiscard(Effect.fail(new Refused({ what: "start" }))),
        }),
      );
      expect(code).toBe(1);
      expect(yield* stderr).toContain("ERROR\n  the toy won't start");
    }),
  );

  it.effect("a defect exits 1", () =>
    Effect.gen(function* () {
      expect(yield* run(["crash"])).toBe(1);
      expect(yield* Testing.stdout).toEqual([]);
    }),
  );

  it.effect("an interruption exits 130", () =>
    Effect.gen(function* () {
      expect(yield* run(["halt"])).toBe(130);
      expect(yield* Testing.stdout).toEqual([]);
    }),
  );
});

describe("the root", () => {
  /** Run with `/toy` as the root. */
  const runAtRoot = (args: ReadonlyArray<string>) =>
    Testing.exitCode(
      CliKit.run({ command: toy, version: "1.2.3", args, layer: Layer.empty }).pipe(
        Effect.provide(Layer.succeed(CliKit.Root, Option.some("/toy"))),
      ),
    );

  it.effect("shortens the paths under it in an error's message, keeping others absolute", () =>
    Effect.gen(function* () {
      expect(yield* runAtRoot(["lose"])).toBe(1);
      expect(yield* stderr).toContain("ERROR\n  lost: src/a.ts, /elsewhere/b.ts");
    }),
  );

  it.effect("unset, leaves every path as given", () =>
    Effect.gen(function* () {
      expect(yield* run(["lose"])).toBe(1);
      expect(yield* stderr).toContain("ERROR\n  lost: /toy/src/a.ts, /elsewhere/b.ts");
    }),
  );

  it.effect("leaves the command to run in CliKit's own errors as given", () =>
    Effect.gen(function* () {
      expect(yield* runAtRoot(["deploy", "/toy/x"])).toBe(1);
      expect(yield* stderr).toContain("toy deploy /toy/x --tag <image-tag>");
    }),
  );

  it.effect(
    "is found from a marker, as the nearest directory above holding it, or else where the CLI ran",
    () =>
      Effect.gen(function* () {
        const dir = NodeFs.realpathSync(
          NodeFs.mkdtempSync(NodePath.join(NodeOs.tmpdir(), "clikit-")),
        );
        NodeFs.writeFileSync(NodePath.join(dir, "marker.txt"), "");
        NodeFs.mkdirSync(NodePath.join(dir, "a", "b"), { recursive: true });
        const runFrom = (cwd: string, marker: string) =>
          Testing.exitCode(
            CliKit.run({ command: toy, version: "1.2.3", args: ["root"], layer: Layer.empty }).pipe(
              Effect.provide(CliKit.layerRoot({ marker })),
            ),
            { cwd },
          );
        expect(yield* runFrom(NodePath.join(dir, "a", "b"), "marker.txt")).toBe(0);
        expect(yield* runFrom(NodePath.join(dir, "a"), "no-such-marker.txt")).toBe(0);
        expect(yield* Testing.stdout).toEqual([dir, NodePath.join(dir, "a")]);
        NodeFs.rmSync(dir, { recursive: true });
      }),
  );
});

describe("a group without a subcommand", () => {
  it.effect.each([
    { args: [], path: "toy" },
    { args: ["deep"], path: "toy deep" },
  ])("$args shows its help on stdout and exits 0", ({ args, path }) =>
    Effect.gen(function* () {
      expect(yield* run(args)).toBe(0);
      expect((yield* Testing.stdout).join("\n")).toContain(`${path} <subcommand>`);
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

describe("a command line that doesn't parse", () => {
  it.effect.each([{ extra: [] }, { extra: ["--json"] }])(
    "with $extra, prints its help and errors on stderr, exiting 1",
    ({ extra }) =>
      Effect.gen(function* () {
        expect(yield* run(["greet", "--bogus", ...extra])).toBe(1);
        expect(yield* Testing.stdout).toEqual([]);
        const errors = yield* stderr;
        expect(errors).toContain("USAGE");
        expect(errors).toContain("--bogus");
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
      expect(yield* runTool(["--bogus"], "npx tool")).toBe(1);
      expect((yield* Testing.stderr).join("\n")).toContain("npx tool where");
    }),
  );
});
