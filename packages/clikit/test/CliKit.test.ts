import * as NodeFs from "node:fs";
import * as NodeOs from "node:os";
import * as NodePath from "node:path";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import {
  Cause,
  ConfigProvider,
  Console,
  Effect,
  Exit,
  Layer,
  Option,
  Path,
  Queue,
  Result,
  Runtime,
  Schema,
  Stdio,
  Terminal,
} from "effect";
import {
  Argument,
  CliError,
  Command,
  Flag,
  GlobalFlag,
  Prompt as EffectPrompt,
  TerminalCapabilities,
} from "effect/cli";
import { TestConsole } from "effect/testing";
import * as Ask from "@camocado/clikit/Ask";
import * as CliKit from "@camocado/clikit/CliKit";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Confirmation from "@camocado/clikit/Confirmation";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as Spacing from "@camocado/clikit/Spacing";
import * as Style from "@camocado/clikit/Style";

/**
 * Seam A: CliKit's contract, through Effect's own `Command.run` with
 * `CliKit.withRunMode` and `CliKit.layer`, over a toy command tree that
 * exists only here. Each leaf returns a result or fails one way.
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
        Effect.map(Style.Style, (style) => [
          `${style.tag(style.addition(result.word))} ${style.code("x")}`,
        ]),
    }),
  ),
);

/** A Result with advice, and the same command failing: advice follows only a Result. */
const advised = (handler: Effect.Effect<{ readonly word: string }, Refused>) =>
  handler.pipe(
    Output.command({
      result: Schema.Struct({ word: Schema.String }),
      text: (result) => Effect.succeed([`said ${result.word}`]),
      advice: (result) => Effect.succeed([`now say ${result.word} again`]),
    }),
  );
const advise = Command.make("advise", {}, () => advised(Effect.succeed({ word: "hey" })));
const adviseFailing = Command.make("advise-failing", {}, () =>
  advised(Effect.fail(new Refused({ what: "speak" }))),
);

const deep = Command.make("deep").pipe(
  Command.withSubcommands([failing("down", new Plain({ message: "deep down" }))]),
);

const deployTarget = Argument.String("target").pipe(Argument.optional, Ask.ifMissing);
const deployTag = Flag.String("tag").pipe(
  Flag.withMetavar("image-tag"),
  Flag.withAlias("t"),
  Flag.optional,
  Ask.ifMissing,
);
const deployRegion = Flag.String("region").pipe(Flag.optional, Ask.conditionally);

/**
 * Two parameters asked if missing, a positional `<target>` and `--tag` with a
 * metavar, and `--region`, asked conditionally: only for production.
 */
const deploy = Command.make(
  "deploy",
  {
    target: deployTarget,
    tag: deployTag,
    region: deployRegion,
    verbose: Flag.Boolean("verbose").pipe(Flag.withDefault(false)),
  },
  (options) =>
    Effect.gen(function* () {
      const target = yield* Ask.String({
        param: deployTarget,
        provided: options.target,
        message: "Target?",
      });
      const tag = yield* Ask.String({
        param: deployTag,
        provided: options.tag,
        message: "Image tag?",
      });
      const region =
        target === "production"
          ? yield* Ask.String({ param: deployRegion, provided: options.region, message: "Region?" })
          : "local";
      return { target, tag, region };
    }).pipe(
      Output.command({
        result: Schema.Struct({ target: Schema.String, tag: Schema.String, region: Schema.String }),
        text: (result) => Effect.succeed([result.target]),
      }),
    ),
);

const wipeAutoConfirm = Flag.Boolean("auto-confirm").pipe(Flag.withDefault(false), Ask.ifMissing);

/** Any Effect prompt, asked through `Ask.Prompt`: a confirmation `--auto-confirm` answers. */
const wipe = Command.make("wipe", { autoConfirm: wipeAutoConfirm }, (options) =>
  Effect.gen(function* () {
    const wiped =
      options.autoConfirm ||
      (yield* Ask.Prompt({
        prompt: EffectPrompt.Confirm({ message: "Wipe?", initial: false }),
        param: wipeAutoConfirm,
      }));
    return { wiped };
  }).pipe(
    Output.command({
      result: Schema.Struct({ wiped: Schema.Boolean }),
      text: (result) => Effect.succeed([String(result.wiped)]),
    }),
  ),
);

const pickSize = Flag.String("size").pipe(Flag.optional, Ask.ifMissing);

/** A choice built at run time: `--size` from `sizes`, which `--none` empties. */
const pick = Command.make(
  "pick",
  {
    size: pickSize,
    none: Flag.Boolean("none").pipe(Flag.withDefault(false)),
    titled: Flag.Boolean("titled").pipe(Flag.withDefault(false)),
  },
  (options) =>
    Ask.Select({
      param: pickSize,
      provided: options.size,
      message: "Size?",
      choices: Effect.succeed(
        options.none
          ? []
          : options.titled
            ? [
                { title: "small (fits one)", value: "small" },
                { title: "large (fits two)", value: "large" },
              ]
            : ["small", "large"],
      ),
      what: "sizes",
    }).pipe(
      Effect.map((size) => ({ size })),
      Output.command({
        result: Schema.Struct({ size: Schema.String }),
        text: (result) => Effect.succeed([result.size]),
      }),
    ),
);

const surveyName = Flag.String("name").pipe(Flag.optional, Ask.ifMissing);
const surveyColour = Flag.String("colour").pipe(Flag.optional, Ask.ifMissing);

/**
 * Two questions, the second with an explainer, then the Result, or a failure
 * under `--fail`.
 */
const survey = Command.make(
  "survey",
  {
    name: surveyName,
    colour: surveyColour,
    fail: Flag.Boolean("fail").pipe(Flag.withDefault(false)),
  },
  (options) =>
    Effect.gen(function* () {
      const name = yield* Ask.String({
        param: surveyName,
        provided: options.name,
        message: "Name?",
      });
      const colour = yield* Ask.String({
        param: surveyColour,
        provided: options.colour,
        message: "Colour?",
        intro: Console.error("The colour goes on the badge."),
      });
      if (options.fail) {
        return yield* new Refused({ what: "paint" });
      }
      return { name, colour };
    }).pipe(
      Output.command({
        result: Schema.Struct({ name: Schema.String, colour: Schema.String }),
        text: (result) => Effect.succeed([`${result.name} ${result.colour}`]),
      }),
    ),
);

const manySizes = Flag.String("size").pipe(Flag.atLeast(0), Ask.ifMissing);

/**
 * Several values picked from a list built at run time: `--size`, repeated,
 * from `sizes`, which `--none` empties: at least one, unless `--optional`.
 */
const many = Command.make(
  "many",
  {
    sizes: manySizes,
    none: Flag.Boolean("none").pipe(Flag.withDefault(false)),
    optional: Flag.Boolean("optional").pipe(Flag.withDefault(false)),
  },
  (options) =>
    Ask.MultiSelect({
      param: manySizes,
      provided: options.sizes,
      message: "Sizes?",
      choices: Effect.succeed(options.none ? [] : ["small", "medium", "large"]),
      what: "sizes",
      min: options.optional ? 0 : 1,
    }).pipe(
      Effect.map((sizes) => ({ sizes })),
      Output.command({
        result: Schema.Struct({ sizes: Schema.Array(Schema.String) }),
        text: (result) => Effect.succeed([result.sizes.join(",")]),
      }),
    ),
);

const EraseResult = Schema.Struct({ confirmed: Schema.Boolean, dryRun: Schema.Boolean });

/** A removal with confirmation and a dry run. */
const erase = Command.make(
  "erase",
  { autoConfirm: Confirmation.flag, dryRun: DryRun.flag },
  ({ autoConfirm }) =>
    Effect.gen(function* () {
      const confirmed = yield* Confirmation.confirm({
        question: Ask.Confirm,
        provided: autoConfirm,
        message: "Erase?",
      });
      const dryRun = yield* DryRun.DryRun;
      return { confirmed, dryRun };
    }).pipe(
      Output.command({
        result: EraseResult,
        text: (result) => Effect.succeed([String(result.confirmed)]),
      }),
    ),
).pipe(DryRun.provide);

/** A confirmation through `Ask.ConfirmToggle`, which `--auto-confirm` skips, in a command with no dry run. */
const flip = Command.make("flip", { autoConfirm: Confirmation.flag }, (options) =>
  Confirmation.confirm({
    question: Ask.ConfirmToggle,
    provided: options.autoConfirm,
    message: "Flip?",
  }).pipe(
    Effect.provideService(DryRun.DryRun, false),
    Effect.map((flipped) => ({ flipped })),
    Output.command({
      result: Schema.Struct({ flipped: Schema.Boolean }),
      text: (result) => Effect.succeed([String(result.flipped)]),
    }),
  ),
);

/** A text prompt's options with a preset answer, which `Ask.ConfirmTyped` must ignore. */
const typedOptions = { message: "Type yes to drop it", default: "yes" };

/**
 * A confirmation through `Ask.ConfirmTyped`, which `--auto-confirm` skips, in a
 * command with no dry run. It is given a default, so Enter alone tests that
 * the default is ignored.
 */
const typed = Command.make("typed", { autoConfirm: Confirmation.flag }, (options) =>
  Confirmation.confirm({
    ...typedOptions,
    question: Ask.ConfirmTyped,
    provided: options.autoConfirm,
  }).pipe(
    Effect.provideService(DryRun.DryRun, false),
    Effect.map((dropped) => ({ dropped })),
    Output.command({
      result: Schema.Struct({ dropped: Schema.Boolean }),
      text: (result) => Effect.succeed([String(result.dropped)]),
    }),
  ),
);

const watchFlag = Flag.Boolean("watch").pipe(Flag.optional, Ask.ifMissing);

/** A setting through `Ask.Toggle`, given as `--watch` or `--no-watch`; `--on` starts it on. */
const watch = Command.make(
  "watch",
  { watch: watchFlag, on: Flag.Boolean("on").pipe(Flag.withDefault(false)) },
  (options) =>
    Ask.Toggle({
      param: watchFlag,
      provided: options.watch,
      message: "Watch?",
      initial: options.on,
    }).pipe(
      Effect.map((watching) => ({ watching })),
      Output.command({
        result: Schema.Struct({ watching: Schema.Boolean }),
        text: (result) => Effect.succeed([String(result.watching)]),
      }),
    ),
);

const pairSizes = Flag.String("size").pipe(Flag.atLeast(0), Ask.ifMissing);

/** Exactly two sizes, given as `--size` twice or picked. */
const pair = Command.make("pair", { sizes: pairSizes }, (options) =>
  Ask.MultiSelect({
    param: pairSizes,
    provided: options.sizes,
    message: "Two sizes?",
    choices: Effect.succeed(["small", "medium", "large"]),
    what: "sizes",
    min: 2,
    max: 2,
  }).pipe(
    Effect.map((sizes) => ({ sizes })),
    Output.command({
      result: Schema.Struct({ sizes: Schema.Array(Schema.String) }),
      text: (result) => Effect.succeed([result.sizes.join(",")]),
    }),
  ),
);

const labelFiles = Argument.String("file").pipe(Argument.variadic(), Ask.ifMissing);
const labelTags = Flag.String("tag").pipe(Flag.atLeast(0), Ask.ifMissing);

/**
 * Several values from a variadic argument and a repeatable flag in one
 * command: `<file...>`, then `--tag`, each picked when none was given.
 */
const label = Command.make("label", { files: labelFiles, tags: labelTags }, (options) =>
  Effect.gen(function* () {
    const files = yield* Ask.MultiSelect({
      param: labelFiles,
      provided: options.files,
      message: "Files?",
      choices: Effect.succeed(["a.ts", "b.ts"]),
      what: "files",
      min: 1,
    });
    const tags = yield* Ask.MultiSelect({
      param: labelTags,
      provided: options.tags,
      message: "Tags?",
      choices: Effect.succeed(["new", "old"]),
      what: "tags",
      min: 1,
    });
    return { files, tags };
  }).pipe(
    Output.command({
      result: Schema.Struct({
        files: Schema.Array(Schema.String),
        tags: Schema.Array(Schema.String),
      }),
      text: (result) => Effect.succeed([`${result.files.join(",")} ${result.tags.join(",")}`]),
    }),
  ),
);

const stray = Flag.String("stray").pipe(Flag.optional, Ask.conditionally);
const thisOrThat = Flag.String("this").pipe(
  Flag.orElse(() => Flag.String("that")),
  Flag.optional,
  Ask.conditionally,
);

/**
 * A question naming a parameter its command lacks, `--stray`, or under
 * `--ambiguous` one built from two, `--this` or `--that`.
 */
const miswired = Command.make(
  "miswired",
  { either: thisOrThat, ambiguous: Flag.Boolean("ambiguous").pipe(Flag.withDefault(false)) },
  (options) =>
    Ask.String({
      param: options.ambiguous ? thisOrThat : stray,
      provided: options.either,
      message: "Which?",
    }),
);

/** A choice naming `--stray`, which its command lacks, from no choices at all. */
const miswiredPick = Command.make("miswired-pick", {}, () =>
  Ask.Select({
    param: stray,
    provided: Option.none(),
    message: "Which?",
    choices: Effect.succeed([]),
    what: "strays",
  }),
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
    advise,
    adviseFailing,
    deploy,
    pick,
    many,
    label,
    survey,
    wipe,
    erase,
    flip,
    typed,
    watch,
    pair,
    miswired,
    miswiredPick,
    failing("refuse", new Refused({ what: "go" })),
    Command.make(
      "lose",
      { paths: Argument.String("path").pipe(Argument.variadic()) },
      ({ paths }) => Effect.fail(new Lost({ paths })),
    ),
    Command.make("root", {}, () =>
      Effect.gen(function* () {
        return { root: yield* CliKit.Root };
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

/** What a run sees of the machine. stdin is not a terminal unless a test says so. */
interface Machine {
  /** stdin and stdout are terminals, so a prompt can be answered. */
  readonly terminal?: boolean;
  /** The terminal's input ends at the first prompt, or after `keys`, as on Ctrl-C. */
  readonly cancelled?: boolean;
  /** The keys a person presses at the terminal's prompts, in order. */
  readonly keys?: ReadonlyArray<Terminal.UserInput>;
  /** Where the terminal records that it showed a prompt, as `prompt`. */
  readonly screen?: Array<string>;
  /** The terminal shows colour. */
  readonly colors?: boolean;
  /** The directory the run starts in. */
  readonly cwd?: string;
  /** The CLI's own spacing, given as `Spacing.layer` is; CliKit's defaults when left out. */
  readonly spacing?: Partial<Spacing.Service>;
}

/** A terminal whose input has already ended: what a prompt sees on Ctrl-C. */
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

/** A key pressed at a prompt, by its name, such as `return` or `down`. */
const press = (name: string): Terminal.UserInput => ({
  input: Option.none(),
  key: { name, ctrl: false, meta: false, shift: false },
});

/** Text typed at a prompt, then return. */
const type = (text: string): ReadonlyArray<Terminal.UserInput> => [
  ...Array.from(text, (char) => ({
    input: Option.some(char),
    key: { name: char, ctrl: false, meta: false, shift: false },
  })),
  press("return"),
];

/**
 * A terminal a person answers by pressing `keys`, recording each prompt it
 * shows on `screen` as one `prompt` line, however many frames it draws. Its
 * input ends after `keys` when `quits`, as on Ctrl-C.
 */
const answeringTerminal = (
  keys: ReadonlyArray<Terminal.UserInput>,
  screen: Array<string>,
  quits: boolean,
) =>
  Layer.effect(
    Terminal.Terminal,
    Effect.gen(function* () {
      const input = yield* Queue.make<Terminal.UserInput, Cause.Done>();
      yield* Queue.offerAll(input, keys);
      if (quits) {
        yield* Queue.end(input);
      }
      return Terminal.make({
        columns: Effect.succeed(80),
        rows: Effect.succeed(24),
        size: Effect.die("not used by this test"),
        readInput: Effect.succeed(input),
        readLine: Effect.die("not used by this test"),
        display: () =>
          Effect.sync(() => {
            if (screen.at(-1) !== "prompt") {
              screen.push("prompt");
            }
          }),
      });
    }),
  );

/** The platform's paths, with `cwd` as the current directory. */
const pathsFrom = (cwd: string) =>
  Layer.effect(
    Path.Path,
    Effect.map(Path.Path, (path) =>
      Path.make({ ...path, resolve: (...segments) => path.resolve(cwd, ...segments) }),
    ),
  ).pipe(Layer.provide(Path.layer));

/** Node, with `args` as the command line, on the terminal `machine` describes. */
const platform = (args: ReadonlyArray<string>, machine: Machine) =>
  Layer.mergeAll(
    NodeServices.layer,
    machine.cwd === undefined ? Layer.empty : pathsFrom(machine.cwd),
    machine.spacing === undefined ? Layer.empty : Spacing.layer(machine.spacing),
    machine.cancelled === true && machine.keys === undefined ? cancellingTerminal : Layer.empty,
    machine.keys === undefined
      ? Layer.empty
      : answeringTerminal(machine.keys, machine.screen ?? [], machine.cancelled === true),
    Stdio.layerTest({ args: Effect.succeed(args) }),
    ConfigProvider.layer(ConfigProvider.fromUnknown({})),
    Layer.succeed(TerminalCapabilities.TerminalCapabilities, {
      canColor: machine.colors ?? false,
      canAnimate: false,
      canPrompt: machine.terminal ?? false,
    }),
  );

/** The exit code the process would end with, as Effect's runtime decides it. */
const exitCodeOf = <E>(exit: Exit.Exit<void, E>) => {
  let code = 0;
  // `defaultTeardown` hands the code to its callback synchronously.
  Runtime.defaultTeardown(exit, (exitCode) => (code = exitCode));
  return code;
};

/** Run `command`, as a CLI starts, on `args`; how it ended. */
const runCliExit = <Name extends string, Input, ContextInput, E, R>(options: {
  readonly command: Command.Command<Name, Input, ContextInput, E, R>;
  readonly args: ReadonlyArray<string>;
  readonly invocation?: string;
  readonly rootMarker?: string;
  readonly machine?: Machine;
}) =>
  Command.run(CliKit.withRunMode(options.command), { version: "1.2.3" }).pipe(
    Effect.provide(
      Layer.provideMerge(
        options.rootMarker === undefined
          ? CliKit.layer({ invocation: options.invocation ?? "toy" })
          : CliKit.layer({
              invocation: options.invocation ?? "toy",
              rootMarker: options.rootMarker,
            }),
        platform(options.args, options.machine ?? {}),
      ),
    ),
    Effect.exit,
  );

/** Run `command`, as a CLI starts, on `args`; its exit code. */
const runCli = <Name extends string, Input, ContextInput, E, R>(
  options: Parameters<typeof runCliExit<Name, Input, ContextInput, E, R>>[0],
) => Effect.map(runCliExit(options), exitCodeOf);

/** Run the toy on `args`. */
const run = (args: ReadonlyArray<string>, machine?: Machine) =>
  runCli({ command: toy, args, ...(machine === undefined ? {} : { machine }) });

/** Run the toy on `args`; the defect it died with, if it did. */
const defectOf = (args: ReadonlyArray<string>, machine?: Machine) =>
  runCliExit({ command: toy, args, ...(machine === undefined ? {} : { machine }) }).pipe(
    Effect.map((exit) => Result.getSuccess(Exit.findDefect(exit))),
  );

const stdoutLines = Effect.map(TestConsole.logLines, (lines) => lines.map(String));
/** stdout as one string. */
const stdout = Effect.map(stdoutLines, (lines) => lines.join("\n"));
/** stderr as one string. */
const stderr = Effect.map(TestConsole.errorLines, (lines) => lines.map(String).join("\n"));
/** stdout as the one JSON value `--json` prints: a test fails unless stdout is exactly one value. */
const json = Effect.map(stdoutLines, (lines): unknown => {
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? "");
});

/**
 * Run `effect`, keeping its output as a terminal shows it: stdout and stderr
 * in the order written, each line marked with its stream.
 */
const interleaved = Effect.fnUntraced(function* <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  written: Array<string> = [],
) {
  const console = yield* Console.consoleWith(Effect.succeed);
  const recording: Console.Console = {
    ...console,
    log: (...args) => {
      written.push(`stdout ${args.join(" ")}`);
      console.log(...args);
    },
    error: (...args) => {
      written.push(`stderr ${args.join(" ")}`);
      console.error(...args);
    },
  };
  const value = yield* effect.pipe(Effect.provideService(Console.Console, recording));
  return { value, written };
});

/**
 * Run the toy on `args` at a terminal where a person presses `keys`: its exit
 * code, and the screen as they see it, with stdout and stderr in the order
 * written and each prompt as one `prompt` line.
 */
const onScreen = Effect.fnUntraced(function* (
  args: ReadonlyArray<string>,
  keys: ReadonlyArray<Terminal.UserInput>,
  machine: Machine = {},
) {
  const screen: Array<string> = [];
  const { value: code } = yield* interleaved(
    run(args, { ...machine, terminal: true, keys, screen }),
    screen,
  );
  return { code, screen };
});

/**
 * Type-level: a command that asks requires the command tree, and
 * `CliKit.withRunMode` on its root provides it, so a CLI that leaves it out
 * doesn't compile. Checked on the commands' types alone, so no Effect value
 * is built with a service missing. If either fact stops holding, its line
 * fails `vpr check`. Never run.
 */
const asks = Command.make("asks", {}, () =>
  Ask.String({
    param: Argument.String("name").pipe(Argument.optional, Ask.ifMissing),
    provided: Option.none(),
    message: "Name?",
  }),
);
/** The services a command's handler needs. */
type Needs<C> =
  C extends Command.Command<infer _Name, infer _Input, infer _Context, infer _E, infer R>
    ? R
    : never;
/** Whether a command needs `S`. */
type NeedsService<C, S> = [S] extends [Needs<C>] ? true : false;
export const runModeTypes: [
  asking: NeedsService<typeof asks, Ask.CommandTree>,
  withRunMode: NeedsService<
    ReturnType<
      typeof CliKit.withRunMode<"asks", {}, {}, CliKitError.MissingInput, Needs<typeof asks>>
    >,
    Ask.CommandTree
  >,
] = [true, false];

/**
 * Type-level: each question takes only a parameter marked with when it is
 * asked (`Ask.ifMissing` or `Ask.conditionally`), whose value is what it
 * answers with: `Ask.String`, `Ask.Select` an `Option<string>`,
 * `Ask.MultiSelect` a `ReadonlyArray<string>`, `Ask.Toggle` an
 * `Option<boolean>`, the confirmations a `boolean`, and `Ask.Prompt` any. A
 * parameter of the wrong type doesn't compile. If any of these stops holding,
 * its line fails `vpr check`. Never run.
 */
type Takes<Slot, P> = [P] extends [Slot] ? true : false;
/** `P`, marked with when it is asked. */
type Marked<P> = P & Ask.Asked;
type StringParam = Ask.StringOptions["param"];
type SelectParam = Ask.SelectOptions["param"];
type MultiSelectParam = Ask.MultiSelectOptions["param"];
type ToggleParam = Ask.ToggleOptions["param"];
type ConfirmParam = Ask.ConfirmOptions["param"];
type ConfirmToggleParam = Ask.ConfirmToggleOptions["param"];
type ConfirmTypedParam = Ask.ConfirmTypedOptions["param"];
type PromptParam = Ask.PromptOptions<unknown>["param"];
/** Each question takes the parameter it answers with. */
export const takes: [
  stringOptionalText: Takes<StringParam, typeof deployTarget>,
  selectOptionalText: Takes<SelectParam, typeof pickSize>,
  multiSelectVariadic: Takes<MultiSelectParam, typeof labelFiles>,
  multiSelectRepeated: Takes<MultiSelectParam, typeof manySizes>,
  toggleOptionalBoolean: Takes<ToggleParam, typeof watchFlag>,
  confirmBoolean: Takes<ConfirmParam, typeof Confirmation.flag>,
  confirmToggleBoolean: Takes<ConfirmToggleParam, typeof Confirmation.flag>,
  confirmTypedBoolean: Takes<ConfirmTypedParam, typeof Confirmation.flag>,
  promptBoolean: Takes<PromptParam, typeof Confirmation.flag>,
  promptNumber: Takes<PromptParam, Marked<Flag.Flag<number>>>,
  stringConditionally: Takes<StringParam, typeof deployRegion>,
] = [true, true, true, true, true, true, true, true, true, true, true];
/** And no other: none of another type, marked or not. */
export const refuses: [
  stringRequiredText: Takes<StringParam, Marked<Flag.Flag<string>>>,
  stringOptionalNumber: Takes<StringParam, Marked<Flag.Flag<Option.Option<number>>>>,
  selectRepeated: Takes<SelectParam, typeof manySizes>,
  multiSelectOptionalText: Takes<MultiSelectParam, typeof pickSize>,
  multiSelectNumbers: Takes<MultiSelectParam, Marked<Flag.Flag<ReadonlyArray<number>>>>,
  toggleBoolean: Takes<ToggleParam, typeof Confirmation.flag>,
  confirmOptionalText: Takes<ConfirmParam, typeof pickSize>,
  confirmToggleOptionalBoolean: Takes<ConfirmToggleParam, typeof watchFlag>,
  confirmTypedOptionalText: Takes<ConfirmTypedParam, typeof pickSize>,
] = [false, false, false, false, false, false, false, false, false];
/** And none unmarked, even of the right type. */
export const refusesUnmarked: [
  string: Takes<StringParam, Flag.Flag<Option.Option<string>>>,
  select: Takes<SelectParam, Argument.Argument<Option.Option<string>>>,
  multiSelect: Takes<MultiSelectParam, Flag.Flag<ReadonlyArray<string>>>,
  toggle: Takes<ToggleParam, Flag.Flag<Option.Option<boolean>>>,
  confirm: Takes<ConfirmParam, Flag.Flag<boolean>>,
  confirmToggle: Takes<ConfirmToggleParam, Flag.Flag<boolean>>,
  confirmTyped: Takes<ConfirmTypedParam, Flag.Flag<boolean>>,
  prompt: Takes<PromptParam, Flag.Flag<number>>,
] = [false, false, false, false, false, false, false, false];

describe("a result", () => {
  it.effect("prints as text on stdout, exiting 0", () =>
    Effect.gen(function* () {
      expect(yield* run(["greet"])).toBe(0);
      expect(yield* stdoutLines).toEqual(["hello"]);
    }),
  );

  it.effect("under --json is the result alone", () =>
    Effect.gen(function* () {
      expect(yield* run(["greet", "--json"])).toBe(0);
      expect(yield* json).toEqual({ greeting: "hello" });
    }),
  );
});

describe("advice", () => {
  it.effect("prints on stderr after the Result's text", () =>
    Effect.gen(function* () {
      const { value, written } = yield* interleaved(run(["advise"]));
      expect(value).toBe(0);
      expect(written).toEqual(["stdout said hey", "stderr now say hey again"]);
    }),
  );

  it.effect("under --json follows the Result on stderr, leaving stdout the Result alone", () =>
    Effect.gen(function* () {
      const { value, written } = yield* interleaved(run(["advise", "--json"]));
      expect(value).toBe(0);
      expect(written.map((line) => line.split(" ")[0])).toEqual(["stdout", "stderr"]);
      expect(yield* json).toEqual({ word: "hey" });
      expect(yield* stderr).toBe("now say hey again");
    }),
  );

  it.effect("never follows a failure", () =>
    Effect.gen(function* () {
      expect(yield* run(["advise-failing"])).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      // The failure alone: Effect's error, and no advice after it.
      expect((yield* stderr).trim()).toBe("ERROR\n  the toy won't speak");
    }),
  );
});

describe("a Result's text, styled", () => {
  it.effect("is plain when the terminal can't colour", () =>
    Effect.gen(function* () {
      expect(yield* run(["shout"])).toBe(0);
      expect(yield* stdoutLines).toEqual(["hey x"]);
    }),
  );

  it.effect("is coloured by meaning when it can", () =>
    Effect.gen(function* () {
      expect(yield* run(["shout"], { colors: true })).toBe(0);
      expect(yield* stdoutLines).toEqual(["\x1b[1m\x1b[32mhey\x1b[39m\x1b[22m \x1b[36mx\x1b[39m"]);
    }),
  );

  it.effect("under --json is the Result, with no escape code", () =>
    Effect.gen(function* () {
      expect(yield* run(["shout", "--json"], { colors: true })).toBe(0);
      expect(yield* json).toEqual({ word: "hey" });
    }),
  );
});

describe("a suggested parameter", () => {
  it.effect("given, is not asked for", () =>
    Effect.gen(function* () {
      expect(yield* run(["deploy", "staging", "--tag", "v1", "--json"])).toBe(0);
      expect(yield* json).toEqual({ target: "staging", tag: "v1", region: "local" });
    }),
  );

  it.effect("missing, is asked for when someone can answer, and quitting there exits 130", () =>
    Effect.gen(function* () {
      // Asking meets an ended input: the person quit at the prompt.
      expect(yield* run(["deploy"], { terminal: true, cancelled: true })).toBe(130);
      expect(yield* stdoutLines).toEqual([]);
    }),
  );

  it.effect("missing with nobody to answer, fails naming every one missing in one command", () =>
    Effect.gen(function* () {
      expect(yield* run(["deploy"])).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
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

describe("any prompt", () => {
  it.effect("with nobody to answer, fails naming the flag that answers it", () =>
    Effect.gen(function* () {
      expect(yield* run(["wipe"])).toBe(1);
      expect(yield* stderr).toContain("so pass --auto-confirm\n  toy wipe --auto-confirm");
    }),
  );

  it.effect("given its flag, is not asked", () =>
    Effect.gen(function* () {
      expect(yield* run(["wipe", "--auto-confirm"])).toBe(0);
      expect(yield* stdoutLines).toEqual(["true"]);
    }),
  );
});

describe("a confirmation", () => {
  it.effect("with nobody to answer, fails with MissingInput for --auto-confirm", () =>
    Effect.gen(function* () {
      const exit = yield* runCliExit({ command: toy, args: ["erase"] });
      expect(exitCodeOf(exit)).toBe(1);
      const error = Option.getOrUndefined(Exit.findErrorOption(exit));
      expect(error).toBeInstanceOf(CliKitError.MissingInput);
      expect(error).toMatchObject({
        param: "auto-confirm",
        kind: "flag",
        usage: "toy erase --auto-confirm",
      });
      expect(yield* stderr).toContain("so pass --auto-confirm\n  toy erase --auto-confirm");
      expect(yield* stdoutLines).toEqual([]);
    }),
  );

  it.effect.each([
    { given: ["--auto-confirm=false"] },
    { given: ["--auto-confirm", "false"] },
    { given: ["--no-auto-confirm"] },
  ])("given $given, suggests the flag that confirms", ({ given }) =>
    Effect.gen(function* () {
      const exit = yield* runCliExit({ command: toy, args: ["erase", ...given, "--no-input"] });
      expect(exitCodeOf(exit)).toBe(1);
      const error = Option.getOrUndefined(Exit.findErrorOption(exit));
      expect(error).toBeInstanceOf(CliKitError.MissingInput);
      expect(error).toMatchObject({ usage: "toy erase --no-input --auto-confirm" });
    }),
  );

  it.effect("given its flag, is yes without asking", () =>
    Effect.gen(function* () {
      expect(yield* run(["erase", "--auto-confirm"])).toBe(0);
      expect(yield* stdoutLines).toEqual(["true"]);
    }),
  );

  it.effect("answered with Enter alone, is no", () =>
    Effect.gen(function* () {
      const { code } = yield* onScreen(["erase"], [press("return")]);
      expect(code).toBe(0);
      expect(yield* stdoutLines).toEqual(["false"]);
    }),
  );

  it.effect("answered y, is yes", () =>
    Effect.gen(function* () {
      const { code } = yield* onScreen(["erase"], type("y"));
      expect(code).toBe(0);
      expect(yield* stdoutLines).toEqual(["true"]);
    }),
  );
});

describe("a dry run", () => {
  it.effect.each([
    { flags: [], dryRun: false },
    { flags: ["--dry-run"], dryRun: true },
    { flags: ["--dry-run=false"], dryRun: false },
  ])("with $flags, reports the mode in the same Result shape", ({ flags, dryRun }) =>
    Effect.gen(function* () {
      expect(yield* run(["erase", "--auto-confirm", "--json", ...flags])).toBe(0);
      expect(yield* Schema.decodeUnknownEffect(EraseResult)(yield* json)).toEqual({
        confirmed: true,
        dryRun,
      });
    }),
  );

  it.effect("skips confirmation with nobody to answer", () =>
    Effect.gen(function* () {
      expect(yield* run(["erase", "--dry-run", "--no-input", "--json"])).toBe(0);
      expect(yield* Schema.decodeUnknownEffect(EraseResult)(yield* json)).toEqual({
        confirmed: true,
        dryRun: true,
      });
      expect(yield* stderr).toBe("");
    }),
  );
});

describe("a confirmation toggle", () => {
  it.effect("given its flag, is yes without asking", () =>
    Effect.gen(function* () {
      expect(yield* run(["flip", "--auto-confirm"])).toBe(0);
      expect(yield* stdoutLines).toEqual(["true"]);
    }),
  );

  it.effect.each([
    { keys: "Enter alone", pressed: ["return"], answer: "false" },
    { keys: "y, then Enter", pressed: ["y", "return"], answer: "false" },
    { keys: "left, then Enter", pressed: ["left", "return"], answer: "true" },
    { keys: "tab, then Enter", pressed: ["tab", "return"], answer: "true" },
  ])("answered with $keys, is $answer", ({ pressed, answer }) =>
    Effect.gen(function* () {
      const { code } = yield* onScreen(["flip"], pressed.map(press));
      expect(code).toBe(0);
      expect(yield* stdoutLines).toEqual([answer]);
    }),
  );
});

describe("a typed confirmation", () => {
  it.effect("given its flag, is yes without asking", () =>
    Effect.gen(function* () {
      expect(yield* run(["typed", "--auto-confirm"])).toBe(0);
      expect(yield* stdoutLines).toEqual(["true"]);
    }),
  );

  it.effect.each([
    { typed: "yes", answer: "true" },
    { typed: "no", answer: "false" },
  ])("answered $typed, is $answer", ({ typed: text, answer }) =>
    Effect.gen(function* () {
      const { code } = yield* onScreen(["typed"], type(text));
      expect(code).toBe(0);
      expect(yield* stdoutLines).toEqual([answer]);
    }),
  );

  it.effect("won't take Enter alone, even with a default given, and asks again", () =>
    Effect.gen(function* () {
      const { code } = yield* onScreen(["typed"], [press("return"), ...type("no")]);
      expect(code).toBe(0);
      expect(yield* stdoutLines).toEqual(["false"]);
    }),
  );

  it.effect("won't take y, and asks again", () =>
    Effect.gen(function* () {
      const { code } = yield* onScreen(
        ["typed"],
        [...type("y"), press("backspace"), ...type("yes")],
      );
      expect(code).toBe(0);
      expect(yield* stdoutLines).toEqual(["true"]);
    }),
  );
});

describe("a setting toggle", () => {
  it.effect.each([
    { given: "--watch", answer: "true" },
    { given: "--no-watch", answer: "false" },
  ])("given as $given, is $answer without asking", ({ given, answer }) =>
    Effect.gen(function* () {
      expect(yield* run(["watch", given])).toBe(0);
      expect(yield* stdoutLines).toEqual([answer]);
    }),
  );

  it.effect.each([
    { start: "off", args: [], answer: "false" },
    { start: "on", args: ["--on"], answer: "true" },
  ])("not given, answered with Enter alone, is where it starts ($start)", ({ args, answer }) =>
    Effect.gen(function* () {
      const { code } = yield* onScreen(["watch", ...args], [press("return")]);
      expect(code).toBe(0);
      expect(yield* stdoutLines).toEqual([answer]);
    }),
  );

  it.effect("not given, with nobody to answer, fails naming the flag", () =>
    Effect.gen(function* () {
      expect(yield* run(["watch"])).toBe(1);
      expect(yield* stderr).toContain("so pass --watch");
    }),
  );
});

describe("a question's parameter", () => {
  it.effect.each([{ terminal: false }, { terminal: true }])(
    "the command lacks is a defect naming it (terminal: $terminal)",
    ({ terminal }) =>
      Effect.gen(function* () {
        expect(yield* defectOf(["miswired"], { terminal, keys: [] })).toEqual(
          Option.some(new Error("asked for --stray, which the command lacks")),
        );
      }),
  );

  it.effect.each([{ terminal: false }, { terminal: true }])(
    "the command lacks is a defect for a choice too, before its choices are read (terminal: $terminal)",
    ({ terminal }) =>
      Effect.gen(function* () {
        expect(yield* defectOf(["miswired-pick"], { terminal, keys: [] })).toEqual(
          Option.some(new Error("asked for --stray, which the command lacks")),
        );
      }),
  );

  it.effect.each([{ terminal: false }, { terminal: true }])(
    "with more than one name is a defect naming them all (terminal: $terminal)",
    ({ terminal }) =>
      Effect.gen(function* () {
        expect(yield* defectOf(["miswired", "--ambiguous"], { terminal, keys: [] })).toEqual(
          Option.some(new Error("asked for --this or --that, one parameter with 2 names")),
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

  it.effect("with titles, lists each as its title, which the prompt shows too", () =>
    Effect.gen(function* () {
      expect(yield* run(["pick", "--titled"])).toBe(1);
      expect(yield* stderr).toContain(
        "so pass --size. Available: small (fits one), large (fits two)\n  toy pick --titled --size <size>",
      );
    }),
  );

  it.effect.each([{ terminal: false }, { terminal: true }])(
    "built empty, fails with EmptyChoices naming what was looked for (terminal: $terminal)",
    (machine) =>
      Effect.gen(function* () {
        expect(yield* run(["pick", "--none"], machine)).toBe(1);
        expect(yield* stdoutLines).toEqual([]);
        expect(yield* stderr).toContain("ERROR\n  No sizes found");
      }),
  );
});

describe("questions", () => {
  it.effect(
    "stand after a blank line, with none between them, and --- follows the last answer",
    () =>
      Effect.gen(function* () {
        const { code, screen } = yield* onScreen(["survey"], [...type("ada"), ...type("red")]);
        expect(code).toBe(0);
        expect(screen).toEqual([
          "stderr ",
          "prompt",
          "stderr The colour goes on the badge.",
          "prompt",
          "stderr ---",
          "stdout ada red",
        ]);
      }),
  );

  it.effect("are followed by --- before the ERROR of a failure", () =>
    Effect.gen(function* () {
      const { code, screen } = yield* onScreen(["survey", "--fail", "--name", "ada"], type("red"));
      expect(code).toBe(1);
      // Effect's own formatter starts an error with a blank line, question or not.
      expect(screen.slice(-2)).toEqual(["stderr ---", "stderr \nERROR\n  the toy won't paint"]);
      expect(yield* stdoutLines).toEqual([]);
    }),
  );

  it.effect("under --json leave stdout exactly the Result", () =>
    Effect.gen(function* () {
      const { code, screen } = yield* onScreen(
        ["survey", "--json"],
        [...type("ada"), ...type("red")],
      );
      expect(code).toBe(0);
      expect(yield* json).toEqual({ name: "ada", colour: "red" });
      expect(screen.at(-2)).toBe("stderr ---");
    }),
  );

  it.effect.each([
    { args: ["survey", "--name", "ada", "--colour", "red"], code: 0 },
    { args: ["survey", "--name", "ada", "--colour", "red", "--fail"], code: 1 },
  ])("not asked leave the output as it was ($args)", ({ args, code }) =>
    Effect.gen(function* () {
      const { code: exitCode, screen } = yield* onScreen(args, []);
      expect(exitCode).toBe(code);
      expect(screen).toEqual(
        code === 0 ? ["stdout ada red"] : ["stderr \nERROR\n  the toy won't paint"],
      );
    }),
  );

  it.effect("are spaced as the CLI sets: above, between, below, and around its separator", () =>
    Effect.gen(function* () {
      const { code, screen } = yield* onScreen(["survey"], [...type("ada"), ...type("red")], {
        spacing: {
          questionTopPadding: 2,
          questionGap: 1,
          questionBottomPadding: 1,
          resultSeparator: Option.some("==="),
          resultSeparatorBottomPadding: 1,
        },
      });
      expect(code).toBe(0);
      expect(screen).toEqual([
        "stderr ",
        "stderr ",
        "prompt",
        "stderr ",
        "stderr The colour goes on the badge.",
        "prompt",
        "stderr ",
        "stderr ===",
        "stderr ",
        "stdout ada red",
      ]);
    }),
  );

  it.effect("without a separator, leave out the padding below it", () =>
    Effect.gen(function* () {
      const { screen } = yield* onScreen(["survey", "--name", "ada"], type("red"), {
        spacing: {
          questionBottomPadding: 1,
          resultSeparator: Option.none(),
          resultSeparatorBottomPadding: 2,
        },
      });
      expect(screen.slice(-3)).toEqual(["prompt", "stderr ", "stdout ada red"]);
    }),
  );

  it.effect("with spacing and the separator turned off, print around nothing", () =>
    Effect.gen(function* () {
      const spacing = { questionTopPadding: 0, resultSeparator: Option.none() };
      const answered = yield* onScreen(["survey"], [...type("ada"), ...type("red")], { spacing });
      expect(answered.screen).toEqual([
        "prompt",
        "stderr The colour goes on the badge.",
        "prompt",
        "stdout ada red",
      ]);
      const failed = yield* onScreen(["survey", "--fail", "--name", "ada"], type("red"), {
        spacing,
      });
      expect(failed.screen.at(-1)).toBe("stderr \nERROR\n  the toy won't paint");
      expect(failed.screen.at(-2)).toBe("prompt");
    }),
  );

  it.effect("quit at, after an earlier answer, leave no ---", () =>
    Effect.gen(function* () {
      const { code, screen } = yield* onScreen(["survey"], type("ada"), { cancelled: true });
      expect(code).toBe(130);
      expect(screen).not.toContain("stderr ---");
    }),
  );
});

describe("several choices", () => {
  /** Down to the `n`th choice from the top of the prompt, past its select-all and inverse lines. */
  const toChoice = (n: number) => Array.from({ length: n + 2 }, () => press("down"));

  it.effect("given, are returned without asking", () =>
    Effect.gen(function* () {
      const { code, screen } = yield* onScreen(["many", "--size", "small", "--size", "large"], []);
      expect(code).toBe(0);
      expect(screen).toEqual(["stdout small,large"]);
    }),
  );

  it.effect("missing, are picked at a multi-select", () =>
    Effect.gen(function* () {
      const { code, screen } = yield* onScreen(
        ["many"],
        [
          ...toChoice(0),
          press("space"),
          press("down"),
          press("down"),
          press("space"),
          press("return"),
        ],
      );
      expect(code).toBe(0);
      expect(screen).toEqual(["stderr ", "prompt", "stderr ---", "stdout small,large"]);
    }),
  );

  it.effect("with a min of 1, won't take nothing picked", () =>
    Effect.gen(function* () {
      const { code } = yield* onScreen(
        ["many"],
        [press("return"), ...toChoice(1), press("space"), press("return")],
      );
      expect(code).toBe(0);
      expect(yield* stdoutLines).toEqual(["medium"]);
    }),
  );

  it.effect(
    "with a min of 1 and nobody to answer, fails naming the flag and listing the choices",
    () =>
      Effect.gen(function* () {
        expect(yield* run(["many"])).toBe(1);
        expect(yield* stdoutLines).toEqual([]);
        expect(yield* stderr).toContain(
          "so pass --size. Available: small, medium, large\n  toy many --size <size>...",
        );
      }),
  );

  it.effect("from a variadic argument, given, are returned without asking", () =>
    Effect.gen(function* () {
      expect(yield* run(["label", "a.ts", "b.ts", "--tag", "new"])).toBe(0);
      expect(yield* stdoutLines).toEqual(["a.ts,b.ts new"]);
    }),
  );

  it.effect("from a variadic argument, missing, are picked at a multi-select", () =>
    Effect.gen(function* () {
      const { code } = yield* onScreen(
        ["label", "--tag", "old"],
        [...toChoice(1), press("space"), press("return")],
      );
      expect(code).toBe(0);
      expect(yield* stdoutLines).toEqual(["b.ts old"]);
    }),
  );

  it.effect("from a variadic argument and a repeatable flag, mix in any order", () =>
    Effect.gen(function* () {
      expect(yield* run(["label", "a.ts", "--tag", "new", "b.ts", "--tag", "old"])).toBe(0);
      expect(yield* stdoutLines).toEqual(["a.ts,b.ts new,old"]);
    }),
  );

  it.effect.each([
    {
      args: ["label"],
      message: "so pass <file>. Available: a.ts, b.ts\n  toy label <file...> --tag <tag>...",
    },
    {
      args: ["label", "a.ts"],
      message: "so pass --tag. Available: new, old\n  toy label a.ts --tag <tag>...",
    },
  ])("with nobody to answer, $args names each still missing as repeatable", ({ args, message }) =>
    Effect.gen(function* () {
      expect(yield* run(args)).toBe(1);
      expect(yield* stderr).toContain(message);
    }),
  );

  it.effect("with a min of 0, take nothing picked as none", () =>
    Effect.gen(function* () {
      const { code } = yield* onScreen(["many", "--optional", "--json"], [press("return")]);
      expect(code).toBe(0);
      expect(yield* json).toEqual({ sizes: [] });
    }),
  );

  it.effect("with a min of 0 and nobody to answer, are none", () =>
    Effect.gen(function* () {
      expect(yield* run(["many", "--optional", "--json"])).toBe(0);
      expect(yield* json).toEqual({ sizes: [] });
      expect(yield* stderr).toBe("");
    }),
  );

  it.effect.each([{ terminal: false }, { terminal: true }])(
    "built empty, fail with EmptyChoices (terminal: $terminal)",
    (machine) =>
      Effect.gen(function* () {
        expect(yield* run(["many", "--none"], machine)).toBe(1);
        expect(yield* stderr).toContain("ERROR\n  No sizes found");
      }),
  );
});

describe("several choices given on the command line", () => {
  it.effect("within min and max, are taken without asking", () =>
    Effect.gen(function* () {
      expect(yield* run(["pair", "--size", "small", "--size", "large"])).toBe(0);
      expect(yield* stdoutLines).toEqual(["small,large"]);
    }),
  );

  it.effect.each([
    { given: ["--size", "small"], expected: "at least 2 values", count: 1 },
    {
      given: ["--size", "small", "--size", "medium", "--size", "large"],
      expected: "at most 2 values",
      count: 3,
    },
  ])(
    "outside min or max, fail as Effect's parser would ($expected)",
    ({ given, expected, count }) =>
      Effect.gen(function* () {
        expect(yield* run(["pair", ...given])).toBe(1);
        expect(yield* stdoutLines).toEqual([]);
        expect(yield* stderr).toContain(
          `Invalid value for flag --size: "${count} occurrences". Expected: ${expected}`,
        );
      }),
  );
});

describe("a failure", () => {
  it.effect("meant for people prints its message under Effect's ERROR heading, exiting 1", () =>
    Effect.gen(function* () {
      expect(yield* run(["refuse"])).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain("ERROR\n  the toy won't go");
    }),
  );

  it.effect.each(["refuse", "deploy", "pick --none"])(
    "%s under --json leaves stdout empty and prints its message on stderr",
    (command) =>
      Effect.gen(function* () {
        expect(yield* run([...command.split(" "), "--json"])).toBe(1);
        expect(yield* stdoutLines).toEqual([]);
        expect(yield* stderr).toContain("ERROR\n  ");
      }),
  );

  it.effect("without userMessage exits 1, left to the runtime to report", () =>
    Effect.gen(function* () {
      expect(yield* run(["plain"])).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toBe("");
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
      const failing = Layer.effectDiscard(Effect.fail(new Refused({ what: "start" })));
      const code = yield* runCli({ command: toy.pipe(Command.provide(failing)), args: ["greet"] });
      expect(code).toBe(1);
      expect(yield* stderr).toContain("ERROR\n  the toy won't start");
    }),
  );

  it.effect("a defect exits 1", () =>
    Effect.gen(function* () {
      expect(yield* run(["crash"])).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
    }),
  );

  it.effect("an interruption exits 130", () =>
    Effect.gen(function* () {
      expect(yield* run(["halt"])).toBe(130);
      expect(yield* stdoutLines).toEqual([]);
    }),
  );
});

describe("the root", () => {
  /** A directory holding `marker.txt`, with `a/b` below it, as a real path. */
  const makeTree = () => {
    const dir = NodeFs.realpathSync(NodeFs.mkdtempSync(NodePath.join(NodeOs.tmpdir(), "clikit-")));
    NodeFs.writeFileSync(NodePath.join(dir, "marker.txt"), "");
    NodeFs.mkdirSync(NodePath.join(dir, "a", "b"), { recursive: true });
    return dir;
  };

  /** Run the toy from `dir/a/b`, with `marker.txt` as the root marker. */
  const runBelow = (dir: string, args: ReadonlyArray<string>) =>
    runCli({
      command: toy,
      args,
      rootMarker: "marker.txt",
      machine: { cwd: NodePath.join(dir, "a", "b") },
    });

  it.effect("shortens the paths under it in an error's message, keeping others absolute", () =>
    Effect.gen(function* () {
      const dir = makeTree();
      expect(yield* runBelow(dir, ["lose", `${dir}/src/a.ts`, "/elsewhere/b.ts"])).toBe(1);
      expect(yield* stderr).toContain("ERROR\n  lost: src/a.ts, /elsewhere/b.ts");
      NodeFs.rmSync(dir, { recursive: true });
    }),
  );

  it.effect("without a root marker, is where the CLI ran, and shortens the paths under it", () =>
    Effect.gen(function* () {
      const dir = makeTree();
      const here = NodePath.join(dir, "a");
      const runHere = (args: ReadonlyArray<string>) =>
        runCli({ command: toy, args, machine: { cwd: here } });
      expect(yield* runHere(["lose", `${here}/src/a.ts`, "/elsewhere/b.ts"])).toBe(1);
      expect(yield* runHere(["root"])).toBe(0);
      expect(yield* stderr).toContain("ERROR\n  lost: src/a.ts, /elsewhere/b.ts");
      expect(yield* stdoutLines).toEqual([here]);
      NodeFs.rmSync(dir, { recursive: true });
    }),
  );

  it.effect("leaves the command to run in CliKit's own errors as given", () =>
    Effect.gen(function* () {
      const dir = makeTree();
      expect(yield* runBelow(dir, ["deploy", `${dir}/x`])).toBe(1);
      expect(yield* stderr).toContain(`toy deploy ${dir}/x --tag <image-tag>`);
      NodeFs.rmSync(dir, { recursive: true });
    }),
  );

  it.effect(
    "is found from its marker, as the nearest directory above holding it, or else where the CLI ran",
    () =>
      Effect.gen(function* () {
        const dir = makeTree();
        const rootFrom = (cwd: string, rootMarker: string) =>
          runCli({ command: toy, args: ["root"], rootMarker, machine: { cwd } });
        expect(yield* rootFrom(NodePath.join(dir, "a", "b"), "marker.txt")).toBe(0);
        expect(yield* rootFrom(NodePath.join(dir, "a"), "no-such-marker.txt")).toBe(0);
        expect(yield* stdoutLines).toEqual([dir, NodePath.join(dir, "a")]);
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
      expect((yield* stdoutLines).join("\n")).toContain(`${path} <subcommand>`);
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
      expect((yield* stdoutLines).join("\n")).toContain(`${path} <subcommand>`);
    }),
  );
});

describe("a command line that doesn't parse", () => {
  it.effect.each([{ extra: [] }, { extra: ["--json"] }])(
    "with $extra, prints its help on stdout and its errors on stderr, exiting 1, as Effect does",
    ({ extra }) =>
      Effect.gen(function* () {
        expect(yield* run(["greet", "--bogus", ...extra])).toBe(1);
        expect(yield* stdout).toContain("USAGE");
        expect(yield* stderr).toContain("--bogus");
      }),
  );
});

describe("--version", () => {
  it.effect("prints the version given to run", () =>
    Effect.gen(function* () {
      expect(yield* run(["--version"])).toBe(0);
      expect((yield* stdoutLines).join("\n")).toContain("1.2.3");
    }),
  );
});

describe("the invocation", () => {
  /**
   * A tool whose examples are written from the command path, and a command
   * that names the invocation.
   */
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
  it.effect("is readable by a running command", () =>
    Effect.gen(function* () {
      expect(yield* runCli({ command: tool, args: ["where"], invocation: "npx tool" })).toBe(0);
      expect(yield* stdoutLines).toEqual(["npx tool"]);
    }),
  );

  it.effect("starts each help example written from the command path", () =>
    Effect.gen(function* () {
      expect(yield* runCli({ command: tool, args: ["--help"], invocation: "npx tool" })).toBe(0);
      const help = yield* stdout;
      expect(help).toContain("npx tool where");
      expect(help).toContain("toolish where");
      expect(help).not.toContain("npx toolish");
    }),
  );
});
