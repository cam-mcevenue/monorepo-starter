import * as NodeFs from "node:fs";
import * as NodePath from "node:path";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { ConfigProvider, Effect, Exit, Layer, Ref, Runtime, Schema, Stdio } from "effect";
import { Argument, Command, TerminalCapabilities } from "effect/cli";
import { TestConsole } from "effect/testing";
import * as Check from "@camocado/clikit/Check";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Findings from "@camocado/clikit/Findings";
import * as Output from "@camocado/clikit/Output";
import { TestDraft } from "@camocado/clikit/testing";

/**
 * A check through its public API: a small command run in-process, as a CLI
 * starts, over the in-memory Draft.
 */

/** The root CliKit finds from here with `package.json` as its marker: this directory. */
const root = NodeFs.realpathSync(process.cwd());
const at = (relative: string) => NodePath.join(root, relative);

/** What `tidy` is asked to find in one run. */
interface Wrong {
  /** Holds a write over a file, a new file and a removal, and an after-commit action. */
  readonly fixable: boolean;
  /** Reports a Finding that needs a decision, before it holds any change. */
  readonly needsDecision: boolean;
}

/** `toy files check`: finds what `wrong` says, and records its after-commit action in `ran`. */
const toy = (wrong: Wrong, ran: Ref.Ref<ReadonlyArray<string>>) => {
  const config = { fix: Check.flag, dir: Argument.String("dir").pipe(Argument.optional) };
  const check = Command.make("check", config, () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      const findings = yield* Findings.Findings;
      if (wrong.needsDecision) {
        yield* findings.report({
          location: at("owners.txt"),
          problem: "has no owner; name one",
        });
      }
      if (wrong.fixable) {
        yield* draft.writeFileString(at("a.txt"), "fixed");
        yield* draft.writeFileString(at("new.txt"), "made");
        yield* draft.remove(at("old.txt"));
        yield* draft.afterCommitAction(
          "format",
          Ref.update(ran, (labels) => [...labels, "format"]),
        );
      }
      return yield* draft.commit;
    }).pipe(
      Check.failOnFindings,
      Output.command({ result: Draft.Committed, text: Draft.outputText }),
    ),
  ).pipe(Check.provide);
  const files = Command.make("files").pipe(Command.withSubcommands([check]));
  return Command.make("toy").pipe(Command.withSubcommands([files]), CliKit.withRunMode);
};

const platform = (args: ReadonlyArray<string>) =>
  Layer.mergeAll(
    NodeServices.layer,
    Stdio.layerTest({ args: Effect.succeed(args) }),
    ConfigProvider.layer(ConfigProvider.fromUnknown({})),
    Layer.succeed(TerminalCapabilities.TerminalCapabilities, {
      canColor: false,
      canAnimate: false,
      canPrompt: false,
    }),
  );

/** Run `toy files check` with `flags`: its exit code, and the after-commit actions that ran. */
const runCheck = Effect.fnUntraced(function* (wrong: Wrong, flags: ReadonlyArray<string> = []) {
  const ran = yield* Ref.make<ReadonlyArray<string>>([]);
  const args = ["files", "check", ...flags];
  const exit = yield* Command.run(toy(wrong, ran), { version: "1.0.0" }).pipe(
    Effect.provide(
      Layer.provideMerge(
        CliKit.layer({ invocation: "npx toy", rootMarker: "package.json" }),
        platform(args),
      ),
    ),
    Effect.exit,
  );
  return { exitCode: exitCodeOf(exit), ran: yield* Ref.get(ran) };
});

/** The exit code the process would end with, as Effect's runtime decides it. */
const exitCodeOf = <E>(exit: Exit.Exit<void, E>) => {
  let code = 0;
  // `defaultTeardown` hands the code to its callback synchronously.
  Runtime.defaultTeardown(exit, (exitCode) => (code = exitCode));
  return code;
};

/** What the Draft reads now, at `relative`, or `undefined` for nothing there. */
const contentsAt = (relative: string) =>
  Effect.flatMap(Draft.Draft, (draft) =>
    Effect.flatMap(draft.exists(at(relative)), (exists) =>
      exists ? draft.readFileString(at(relative)) : Effect.undefined,
    ),
  );

const stdoutLines = Effect.map(TestConsole.logLines, (lines) => lines.map(String));
const stderr = Effect.map(TestConsole.errorLines, (lines) => lines.map(String).join("\n"));

const inMemory = TestDraft.layer({ files: { [at("a.txt")]: "wrong", [at("old.txt")]: "stale" } });

const nothing: Wrong = { fixable: false, needsDecision: false };

describe("a check", () => {
  it.effect("that finds nothing exits 0 and prints its Result", () =>
    Effect.gen(function* () {
      expect((yield* runCheck(nothing, ["--json"])).exitCode).toBe(0);
      expect(JSON.parse((yield* stdoutLines).join("\n"))).toEqual({
        dryRun: true,
        changes: [],
        runs: [],
        userRuns: [],
      });
      expect(yield* stderr).toBe("");
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("that finds nothing prints nothing as text, with --fix or without", () =>
    Effect.gen(function* () {
      expect((yield* runCheck(nothing)).exitCode).toBe(0);
      expect((yield* runCheck(nothing, ["--fix"])).exitCode).toBe(0);
      expect(yield* stdoutLines).toEqual([]);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("keeps a path given to it as typed in the command that fixes", () =>
    Effect.gen(function* () {
      yield* runCheck({ fixable: true, needsDecision: false }, [at("docs")]);
      const errors = yield* stderr;
      expect(errors).toContain("[a.txt]: out of date");
      expect(errors).toContain(`3 fixable with npx toy files check ${at("docs")} --fix`);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("fails listing every Finding, fixable ones first, and changes nothing", () =>
    Effect.gen(function* () {
      const { exitCode, ran } = yield* runCheck({ fixable: true, needsDecision: true });
      expect(exitCode).toBe(1);
      expect(yield* stderr).toContain(
        [
          "ERROR",
          "  [a.txt]: out of date",
          "  [new.txt]: missing",
          "  [old.txt]: shouldn't be there",
          "  [owners.txt]: has no owner; name one",
          "  toy files check: 4 problems found, 3 fixable with npx toy files check --fix",
        ].join("\n"),
      );
      expect(yield* stdoutLines).toEqual([]);
      expect(ran).toEqual([]);
      expect(yield* contentsAt("a.txt")).toBe("wrong");
      expect(yield* contentsAt("new.txt")).toBeUndefined();
      expect(yield* contentsAt("old.txt")).toBe("stale");
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("suggests no --fix when none of its Findings is fixable", () =>
    Effect.gen(function* () {
      expect((yield* runCheck({ fixable: false, needsDecision: true })).exitCode).toBe(1);
      const errors = yield* stderr;
      expect(errors).toContain("  toy files check: 1 problem found");
      expect(errors).not.toContain("--fix");
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("under --json leaves stdout empty and suggests --fix beside the flags given", () =>
    Effect.gen(function* () {
      const flags = ["--fix=false", "--json"];
      expect((yield* runCheck({ fixable: true, needsDecision: false }, flags)).exitCode).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain("3 fixable with npx toy files check --json --fix");
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("a check with --fix", () => {
  it.effect("commits, runs the after-commit actions, and exits 0 when nothing is left", () =>
    Effect.gen(function* () {
      const run = yield* runCheck({ fixable: true, needsDecision: false }, ["--fix"]);
      expect(run).toEqual({ exitCode: 0, ran: ["format"] });
      expect(yield* stdoutLines).toEqual([
        "[Updated] a.txt",
        "[Created] new.txt",
        "[Removed] old.txt",
      ]);
      expect(yield* contentsAt("a.txt")).toBe("fixed");
      expect(yield* contentsAt("new.txt")).toBe("made");
      expect(yield* contentsAt("old.txt")).toBeUndefined();
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("fixes what it can, then fails saying what it changed and what needs a decision", () =>
    Effect.gen(function* () {
      const run = yield* runCheck({ fixable: true, needsDecision: true }, ["--fix"]);
      expect(run).toEqual({ exitCode: 1, ran: ["format"] });
      expect(yield* contentsAt("a.txt")).toBe("fixed");
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain(
        [
          "ERROR",
          "  Updated a.txt",
          "  Created new.txt",
          "  Removed old.txt",
          "  [owners.txt]: has no owner; name one",
          "  toy files check: 1 problem found",
        ].join("\n"),
      );
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("a check that declares no --fix", () => {
  it.effect("is a defect when it finds something fixable, since nothing could fix it", () =>
    Effect.gen(function* () {
      const check = Command.make("check", {}, () =>
        Effect.gen(function* () {
          const draft = yield* Draft.Draft;
          yield* draft.writeFileString(at("a.txt"), "fixed");
          return yield* draft.commit;
        }).pipe(
          Effect.provideService(DryRun.DryRun, true),
          Check.failOnFindings,
          Output.command({ result: Draft.Committed, text: Draft.outputText }),
        ),
      );
      const exit = yield* Command.run(
        Command.make("toy").pipe(Command.withSubcommands([check]), CliKit.withRunMode),
        { version: "1.0.0" },
      ).pipe(
        Effect.provide(
          Layer.provideMerge(CliKit.layer({ invocation: "npx toy" }), platform(["check"])),
        ),
        Effect.exit,
      );
      expect(Exit.hasDies(exit)).toBe(true);
      expect(String(exit)).toContain(
        "toy check found something fixable, but doesn't declare --fix",
      );
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("a check whose Result has no file changes", () => {
  /** `toy lint`, which reads no Draft and takes no --fix: reports `problems`, or counts what it read. */
  const runLint = (problems: ReadonlyArray<string>, flags: ReadonlyArray<string> = []) => {
    const lint = Command.make("lint", {}, () =>
      Effect.gen(function* () {
        const findings = yield* Findings.Findings;
        yield* Effect.forEach(problems, (problem) =>
          findings.report({ location: `${at("a.ts")}:3:1`, problem }),
        );
        return { read: 2 };
      }).pipe(
        Check.failOnFindings,
        Output.command({
          result: Schema.Struct({ read: Schema.Int }),
          text: ({ read }) => Effect.succeed([`read ${read}`]),
        }),
      ),
    );
    return Command.run(
      Command.make("toy").pipe(Command.withSubcommands([lint]), CliKit.withRunMode),
      { version: "1.0.0" },
    ).pipe(
      Effect.provide(
        Layer.provideMerge(
          CliKit.layer({ invocation: "npx toy", rootMarker: "package.json" }),
          platform(["lint", ...flags]),
        ),
      ),
      Effect.exit,
      Effect.map(exitCodeOf),
    );
  };

  it.effect("passes its Result on as it is when it finds nothing", () =>
    Effect.gen(function* () {
      expect(yield* runLint([], ["--json"])).toBe(0);
      expect(JSON.parse((yield* stdoutLines).join("\n"))).toEqual({ read: 2 });
    }),
  );

  it.effect("fails listing its Findings, a problem's later lines indented under it", () =>
    Effect.gen(function* () {
      expect(yield* runLint(["is wrong.\n  Because of this.", "is also wrong"])).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain(
        [
          "ERROR",
          "  [a.ts:3:1]: is wrong.",
          "      Because of this.",
          "  [a.ts:3:1]: is also wrong",
          "  toy lint: 2 problems found",
        ].join("\n"),
      );
    }),
  );
});

describe("a check whose Result has changes but no dryRun", () => {
  it("doesn't compile, since nothing says whether they were made", () => {
    const handler = Effect.succeed({ changes: [] });
    // @ts-expect-error: dryRun is missing from the Result
    const checked = Check.failOnFindings(handler);
    expect(checked).toBeDefined();
  });
});

describe("a command that reports Findings", () => {
  it("doesn't compile without failOnFindings", () => {
    const handler = Effect.flatMap(Findings.Findings, (findings) =>
      findings.report({ location: "a.txt", problem: "wrong" }),
    );
    // @ts-expect-error: Findings is missing from the handler's context
    // @effect-diagnostics-next-line missingEffectContext:off
    const runnable: Effect.Effect<void> = handler;
    expect(runnable).toBeDefined();
  });
});
