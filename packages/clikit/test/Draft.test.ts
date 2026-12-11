import * as NodeFs from "node:fs";
import * as NodePath from "node:path";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { ConfigProvider, Effect, Exit, Layer, PlatformError, Ref, Stdio } from "effect";
import { Command, Flag, TerminalCapabilities } from "effect/cli";
import { TestConsole } from "effect/testing";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as Style from "@camocado/clikit/Style";

/**
 * The Draft through its public API: a small command run in-process, as a CLI
 * starts, over the in-memory layer, and the service itself for what a read sees.
 */

/** The root CliKit finds from here with `package.json` as its marker: this directory. */
const root = NodeFs.realpathSync(process.cwd());
const at = (relative: string) => NodePath.join(root, relative);

/** What the in-memory disk holds before each run. */
const disk = {
  [at("README.md")]: "# Toy",
  [at("old.txt")]: "stale",
  [at("templates/basic/package.json")]: "{}",
  [at("templates/basic/src/index.ts")]: "export {}",
};

/**
 * Copies a template, writes a file and reads it back, builds on what it read,
 * then removes a file, and queues two after-commit actions, which record
 * themselves in `ran`.
 * `--no-install` leaves the install to the person.
 */
const scaffold = (ran: Ref.Ref<ReadonlyArray<string>>) =>
  Command.make(
    "scaffold",
    {
      dryRun: DryRun.flag,
      install: Flag.Boolean("install").pipe(Flag.withDefault(true)),
    },
    ({ install }) =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        yield* draft.copy(at("templates/basic"), at("widget"));
        yield* draft.writeFileString(at("notes.md"), "- widget");
        const notes = yield* draft.readFileString(at("notes.md"));
        const readme = yield* draft.readFileString(at("README.md"));
        yield* draft.writeFileString(at("README.md"), `${readme}\n\n${notes}`);
        const manifest = yield* draft.readFileString(at("widget/package.json"));
        yield* draft.writeFileString(at("widget/package.json"), `${manifest}\n`);
        yield* draft.remove(at("old.txt"));
        const record = (label: string) => Ref.update(ran, (labels) => [...labels, label]);
        yield* install
          ? draft.afterCommitAction("vp install", record("vp install"))
          : draft.adviseAfterCommit("vp install");
        yield* draft.afterCommitAction("vp fmt", record("vp fmt"));
        return yield* draft.commit;
      }).pipe(Output.command({ result: Draft.Committed, text: Draft.text, advice: Draft.advice })),
  ).pipe(DryRun.provide);

/** A terminal with no colour that nobody can answer. */
const noColor = Layer.succeed(TerminalCapabilities.TerminalCapabilities, {
  canColor: false,
  canAnimate: false,
  canPrompt: false,
});

/** Node, with `args` as the command line, on a terminal nobody can answer. */
const platform = (args: ReadonlyArray<string>) =>
  Layer.mergeAll(
    NodeServices.layer,
    Stdio.layerTest({ args: Effect.succeed(args) }),
    ConfigProvider.layer(ConfigProvider.fromUnknown({})),
    noColor,
  );

/**
 * Run `scaffold` on `args` over the Draft in context, as a CLI starts; whether
 * it succeeded, and what the after-commit actions recorded.
 */
const runScaffold = Effect.fnUntraced(function* (args: ReadonlyArray<string>) {
  const ran = yield* Ref.make<ReadonlyArray<string>>([]);
  const exit = yield* Command.run(CliKit.withRunMode(scaffold(ran)), { version: "1.0.0" }).pipe(
    Effect.provide(
      Layer.provideMerge(
        CliKit.layer({ invocation: "toy", rootMarker: "package.json" }),
        platform(args),
      ),
    ),
    Effect.exit,
  );
  return { succeeded: Exit.isSuccess(exit), ran: yield* Ref.get(ran) };
});

/** What the Draft reads now, at `relative`, or `undefined` for nothing there. */
const contentsAt = (relative: string) =>
  Effect.flatMap(Draft.Draft, (draft) =>
    Effect.flatMap(draft.exists(at(relative)), (exists) =>
      exists ? draft.readFileString(at(relative)) : Effect.undefined,
    ),
  );

const stdoutLines = Effect.map(TestConsole.logLines, (lines) => lines.map(String));
const stderrLines = Effect.map(TestConsole.errorLines, (lines) => lines.map(String));
const json = Effect.map(stdoutLines, (lines): unknown => {
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? "");
});

const inMemory = Draft.layerMemory({ files: disk });

describe("a command's Draft", () => {
  it.effect("reads back its own earlier writes before committing, and commits them", () =>
    Effect.gen(function* () {
      const { succeeded } = yield* runScaffold([]);
      expect(succeeded).toBe(true);
      expect(yield* contentsAt("README.md")).toBe("# Toy\n\n- widget");
      expect(yield* contentsAt("widget/package.json")).toBe("{}\n");
      expect(yield* contentsAt("widget/src/index.ts")).toBe("export {}");
    }).pipe(Effect.provide(inMemory)),
  );
});

/** The scaffold's changes, as its Result reports them. */
const scaffoldChanges = [
  { _tag: "Copy", from: at("templates/basic"), to: at("widget") },
  { _tag: "Create", path: at("notes.md") },
  { _tag: "Update", path: at("README.md") },
  { _tag: "Create", path: at("widget/package.json") },
  { _tag: "Remove", path: at("old.txt") },
];

describe("committing", () => {
  it.effect("applies the changes in order, then runs the after-commit actions in order", () =>
    Effect.gen(function* () {
      const { ran } = yield* runScaffold(["--json"]);
      expect(yield* json).toEqual({
        dryRun: false,
        changes: scaffoldChanges,
        runs: ["vp install", "vp fmt"],
        userRuns: [],
      });
      expect(ran).toEqual(["vp install", "vp fmt"]);
      expect(yield* contentsAt("old.txt")).toBeUndefined();
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("a later change to a file applies after an earlier one", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.writeFileString(at("a.txt"), "first");
      yield* draft.remove(at("a.txt"));
      yield* draft.writeFileString(at("a.txt"), "back");
      yield* draft.remove(at("README.md"));
      yield* draft.writeFileString(at("README.md"), "# Again");
      const committed = yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, false));
      expect(committed.changes).toEqual([
        { _tag: "Create", path: at("a.txt") },
        { _tag: "Remove", path: at("a.txt") },
        { _tag: "Create", path: at("a.txt") },
        { _tag: "Remove", path: at("README.md") },
        { _tag: "Update", path: at("README.md") },
      ]);
      expect(yield* contentsAt("a.txt")).toBe("back");
      expect(yield* contentsAt("README.md")).toBe("# Again");
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("a Draft with no changes still runs its after-commit actions", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      const ran = yield* Ref.make(0);
      yield* draft.afterCommitAction(
        "vp install",
        Ref.update(ran, (n) => n + 1),
      );
      yield* draft.adviseAfterCommit("vp fmt");
      const committed = yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, false));
      expect(committed).toEqual({
        dryRun: false,
        changes: [],
        runs: ["vp install"],
        userRuns: ["vp fmt"],
      });
      expect(yield* Ref.get(ran)).toBe(1);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect(
    "holds nothing for a removal of what isn't there, or a write that changes nothing",
    () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        yield* draft.remove(at("missing.txt"));
        yield* draft.writeFileString(at("README.md"), "# Toy");
        const committed = yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, true));
        expect(committed.changes).toEqual([]);
      }).pipe(Effect.provide(inMemory)),
  );
});

describe("a dry run", () => {
  it.effect("changes nothing and runs nothing", () =>
    Effect.gen(function* () {
      const { succeeded, ran } = yield* runScaffold(["--dry-run"]);
      expect(succeeded).toBe(true);
      expect(ran).toEqual([]);
      expect(yield* contentsAt("README.md")).toBe("# Toy");
      expect(yield* contentsAt("old.txt")).toBe("stale");
      expect(yield* contentsAt("notes.md")).toBeUndefined();
      expect(yield* contentsAt("widget/package.json")).toBeUndefined();
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("reports what it would have done in a real run's shape", () =>
    Effect.gen(function* () {
      yield* runScaffold(["--dry-run", "--json"]);
      expect(yield* json).toEqual({
        dryRun: true,
        changes: scaffoldChanges,
        runs: ["vp install", "vp fmt"],
        userRuns: [],
      });
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("a Draft's Result as text", () => {
  it.effect("lists what a dry run would change and run", () =>
    Effect.gen(function* () {
      yield* runScaffold(["--dry-run"]);
      expect(yield* stdoutLines).toEqual([
        "[Dry run] nothing written. Would:",
        "  copy   templates/basic -> widget",
        "  create notes.md",
        "  update README.md",
        "  create widget/package.json",
        "  remove old.txt",
        "  run    vp install",
        "  run    vp fmt",
      ]);
      expect(yield* stderrLines).toEqual([]);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("has a line per file a real run wrote or removed", () =>
    Effect.gen(function* () {
      yield* runScaffold([]);
      expect(yield* stdoutLines).toEqual([
        "[Created] notes.md",
        "[Updated] README.md",
        "[Created] widget/package.json",
        "[Removed] old.txt",
      ]);
      expect(yield* stderrLines).toEqual([]);
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("an after-commit action left for the person", () => {
  it.effect("is named in the Result and advised on stderr, and doesn't run", () =>
    Effect.gen(function* () {
      const { ran } = yield* runScaffold(["--no-install", "--json"]);
      expect(yield* json).toMatchObject({ runs: ["vp fmt"], userRuns: ["vp install"] });
      expect(ran).toEqual(["vp fmt"]);
      expect(yield* stderrLines).toEqual(["[Next] run vp install"]);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("is advised under a dry run too", () =>
    Effect.gen(function* () {
      yield* runScaffold(["--no-install", "--dry-run"]);
      expect(yield* stdoutLines).not.toContain("  run    vp install");
      expect(yield* stderrLines).toEqual(["[Next] run vp install"]);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("is advised with why to run it, when the command says", () =>
    Effect.gen(function* () {
      const lines = yield* Draft.advice(
        { userRuns: ["vp install", "vp fmt"] },
        { purpose: (label) => (label === "vp fmt" ? "to format what it wrote" : undefined) },
      );
      expect(lines).toEqual(["[Next] run vp install, then vp fmt to format what it wrote"]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Style.layer.pipe(Layer.provide(noColor)),
          Layer.succeed(CliKit.Root, root),
          NodeServices.layer,
        ),
      ),
    ),
  );
});

describe("a read", () => {
  it.effect("sees the run's copies, writes and removals in listings and existence checks", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.copy(at("templates/basic"), at("widget"));
      yield* draft.writeFileString(at("widget/README.md"), "# Widget");
      yield* draft.remove(at("widget/src"));
      expect(yield* draft.readDirectory(at("widget"))).toEqual(["README.md", "package.json"]);
      expect(yield* draft.exists(at("widget/src/index.ts"))).toBe(false);
      expect(yield* draft.exists(at("templates/basic/src/index.ts"))).toBe(true);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("of a file that isn't there fails as Effect's FileSystem does", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.writeFileString(at("gone.txt"), "soon");
      yield* draft.remove(at("gone.txt"));
      const error = yield* Effect.flip(draft.readFileString(at("gone.txt")));
      expect(error.reason._tag).toBe("NotFound");
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("a rewrite of a file is one change, with the last contents", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.writeFileString(at("notes.md"), "one");
      yield* draft.writeFileString(at("other.md"), "other");
      yield* draft.writeFileString(at("notes.md"), "two");
      expect(yield* draft.readFileString(at("notes.md"))).toBe("two");
      const committed = yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, true));
      expect(committed.changes).toEqual([
        { _tag: "Create", path: at("notes.md") },
        { _tag: "Create", path: at("other.md") },
      ]);
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("a program that requires the Draft", () => {
  it("doesn't compile without a layer", () => {
    const program = Effect.flatMap(Draft.Draft, (draft) => draft.exists(at("README.md")));
    // @ts-expect-error: the Draft is missing from the program's context
    // @effect-diagnostics-next-line missingEffectContext:off
    const runnable: Effect.Effect<boolean, PlatformError.PlatformError, never> = program;
    expect(runnable).toBeDefined();
  });
});
