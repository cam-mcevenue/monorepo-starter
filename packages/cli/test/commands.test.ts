import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import {
  Cause,
  ConfigProvider,
  Context,
  Data,
  Effect,
  Exit,
  Layer,
  Path,
  Queue,
  Runtime,
  Schema,
  SchemaGetter,
  Stdio,
  Terminal,
} from "effect";
import { CliError, TerminalCapabilities } from "effect/cli";
import { TestConsole } from "effect/testing";
import { main } from "@repo/cli";
import * as Plan from "@repo/cli/Plan";
import * as RepoCliError from "@repo/cli/RepoCliError";
import * as Snapshot from "@repo/cli/Snapshot";
import * as Workspace from "@repo/cli/Workspace";

/**
 * The CLI as `bin.ts` runs it, over a stub workspace, so these test its own
 * decisions: when to prompt, refuse, apply, print or install, what reaches
 * stdout and stderr, and the exit code. stdin is not a terminal unless a test
 * says so, as under an agent or the task runner.
 */

/**
 * Guards the package boundary: `src/internal` must stay unreachable from
 * outside. If the `exports` map ever stops blocking it, this suppression
 * becomes unused and `vpr check` fails. Type-only, so nothing resolves at runtime.
 */
// @ts-expect-error internals are not importable across the package boundary
export type BoundaryGuard = typeof import("@repo/cli/internal/output");

const root = "/repo";

const removePlan: Plan.RemovePlan = {
  steps: [Plan.Step.Remove({ path: "/repo/packages/foo" })],
  findings: [],
  packageName: "@repo/foo",
  packagePath: "/repo/packages/foo",
  wasPublic: false,
};

const template: Snapshot.Template = {
  name: "pkg-effect",
  dir: "/repo/packages/cli/templates/pkg-effect",
  files: new Map(),
  pruned: [],
};

const createPlan: Plan.CreatePlan = {
  steps: [Plan.Step.Write({ path: "/repo/packages/widget/package.json", contents: "{}" })],
  findings: [],
  packageName: "@acme/widget",
  packagePath: "/repo/packages/widget",
};

const stub = (
  options: {
    readonly npmScope?: string;
    /** Replaces the matching methods of the stub. */
    readonly overrides?: Partial<Workspace.Service>;
  } = {},
) => {
  const applied: Array<Plan.Plan> = [];
  /** The scope each `planCreate` call was given. */
  const scopes: Array<string | undefined> = [];
  let installs = 0;
  const unused = Effect.die("not used by this test");
  const workspace = Workspace.Workspace.of({
    root,
    templates: Effect.succeed(["pkg-effect"]),
    template: () => Effect.succeed(template),
    npmScope: Effect.succeed(options.npmScope),
    privatePackages: Effect.succeed([]),
    removablePackages: Effect.succeed(["foo"]),
    planSync: unused,
    planCreate: ({ scope }) => Effect.sync(() => (scopes.push(scope), createPlan)),
    planMakePublic: () => unused,
    planRemove: () => Effect.succeed(removePlan),
    apply: (plan) => Effect.sync(() => (applied.push(plan), [])),
    install: Effect.sync(() => void installs++),
    ...options.overrides,
  });
  return { applied, scopes, installs: () => installs, workspace };
};

interface RunOptions {
  /** stdin and stdout are terminals, so a prompt can be answered. */
  readonly terminal?: boolean;
  /** The terminal's input ends at the first prompt. */
  readonly cancelled?: boolean;
  /** stdout is a colour terminal. */
  readonly colors?: boolean;
  /** stderr is a terminal. */
  readonly stderrTerminal?: boolean;
  /** The directory the run starts in; the repo root unless a test says otherwise. */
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

/** Run the CLI on `args` over `layer`; the exit code it would end with. */
const runIn = <E>(
  layer: Layer.Layer<Workspace.Workspace, E>,
  args: ReadonlyArray<string>,
  options: RunOptions = {},
) =>
  main({ args, layer }).pipe(
    Effect.provide(
      Layer.mergeAll(
        NodeServices.layer,
        pathsFrom(options.cwd ?? root),
        options.cancelled === true ? cancellingTerminal : Layer.empty,
        Stdio.layerTest({ stderrIsTerminal: Effect.succeed(options.stderrTerminal ?? false) }),
        // No NO_COLOR or FORCE_COLOR from the test runner.
        ConfigProvider.layer(ConfigProvider.fromUnknown({})),
        // Plain output, whatever the test runner does to colour; a prompt only at a "terminal".
        Layer.succeed(TerminalCapabilities.TerminalCapabilities, {
          canColor: options.colors ?? false,
          canAnimate: false,
          canPrompt: options.terminal ?? false,
        }),
      ),
    ),
    Effect.exit,
    Effect.map((exit) =>
      Exit.isSuccess(exit) ? 0 : Runtime.getErrorExitCode(Cause.squash(exit.cause)),
    ),
  );

/** Run the CLI on `args` over the stub workspace. */
const run = (workspace: Workspace.Service, args: ReadonlyArray<string>, options: RunOptions = {}) =>
  runIn(Layer.succeed(Workspace.Workspace, workspace), args, options);

const stdout = Effect.map(TestConsole.logLines, (lines) => lines.map(String));
const stderr = Effect.map(TestConsole.errorLines, (lines) => lines.map(String));

/** stdout as the one JSON object `--json` prints. */
const json = Effect.map(stdout, (lines): unknown => {
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? "");
});

describe("pkg rm", () => {
  it.effect("without --yes and without a terminal, refuses with the command to run", () =>
    Effect.gen(function* () {
      const { applied, workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "foo"])).toBe(2);
      expect((yield* stderr).join("\n")).toContain("vpr cli pkg rm foo --yes");
      expect(yield* stdout).toEqual([]);
      expect(applied).toEqual([]);
    }),
  );

  it.effect("the same refusal under --json is the error alone, with its sentence", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "foo", "--json"])).toBe(2);
      expect(yield* json).toEqual({
        message: "no prompt can be answered here, so pass --yes\n  vpr cli pkg rm foo --yes --json",
        _tag: "MissingInput",
        flags: ["--yes"],
        usage: "vpr cli pkg rm foo --yes --json",
      });
    }),
  );

  it.effect("--dry-run prints the plan and neither applies nor installs", () =>
    Effect.gen(function* () {
      const { applied, installs, workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "foo", "--dry-run"])).toBe(0);
      expect(yield* stdout).toEqual(["[Dry run] nothing written. Would:", "  remove packages/foo"]);
      expect(applied).toEqual([]);
      expect(installs()).toBe(0);
    }),
  );

  it.effect("--dry-run --json reports the same plan as a result, with absolute paths", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "foo", "--dry-run", "--json"])).toBe(0);
      expect(yield* json).toEqual({
        _tag: "Removed",
        dryRun: true,
        changes: [{ _tag: "Remove", path: "/repo/packages/foo" }],
        installed: false,
        packageName: "@repo/foo",
        packagePath: "/repo/packages/foo",
        wasPublic: false,
      });
    }),
  );

  it.effect("--yes applies the plan, installs, and says what it removed", () =>
    Effect.gen(function* () {
      const { applied, installs, workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "foo", "--yes"])).toBe(0);
      expect(applied).toEqual([removePlan]);
      expect(installs()).toBe(1);
      expect(yield* stdout).toEqual(["[Removed] @repo/foo at packages/foo"]);
      expect(yield* stderr).toEqual([]);
    }),
  );

  it.effect("--no-install applies the plan and says on stderr what is left to do", () =>
    Effect.gen(function* () {
      const { applied, installs, workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "foo", "--yes", "--no-install"])).toBe(0);
      expect(applied).toEqual([removePlan]);
      expect(installs()).toBe(0);
      expect(yield* stdout).toEqual(["[Removed] @repo/foo at packages/foo"]);
      expect(yield* stderr).toEqual(["[Next] run vp install to relink the workspace"]);
    }),
  );

  it.effect(
    "Ctrl-C at the confirmation (input ends) prints Cancelled., exits 130, deletes nothing",
    () =>
      Effect.gen(function* () {
        const { applied, workspace } = stub();
        expect(
          yield* run(workspace, ["pkg", "rm", "foo"], { terminal: true, cancelled: true }),
        ).toBe(130);
        expect(yield* stderr).toEqual(["Cancelled."]);
        expect(applied).toEqual([]);
      }),
  );

  it.effect("--no-input never prompts, even at a terminal", () =>
    Effect.gen(function* () {
      const { applied, workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "foo", "--no-input"], { terminal: true })).toBe(2);
      expect((yield* stderr).join("\n")).toContain("vpr cli pkg rm foo --yes --no-input");
      expect(applied).toEqual([]);
    }),
  );

  it.effect("of a package that does not exist, fails listing the packages it could remove", () =>
    Effect.gen(function* () {
      const { applied, workspace } = stub({
        overrides: {
          planRemove: () =>
            Effect.fail(new RepoCliError.PackageNotFound({ dir: "/repo/packages/nope" })),
        },
      });
      expect(yield* run(workspace, ["pkg", "rm", "nope", "--yes", "--json"])).toBe(1);
      expect(yield* json).toMatchObject({
        message: "/repo/packages/nope is not a workspace package. Available: foo",
        _tag: "PackageNotFound",
        dir: "/repo/packages/nope",
        available: ["foo"],
      });
      expect(applied).toEqual([]);
    }),
  );

  it.effect("without a name or a terminal, refuses listing the packages it could remove", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "--json"])).toBe(2);
      expect(yield* json).toMatchObject({
        _tag: "MissingInput",
        flags: ["<name>"],
        usage: "vpr cli pkg rm <name> --yes --json",
        available: ["foo"],
      });
    }),
  );
});

describe("pkg add", () => {
  const args = ["pkg", "add", "widget", "--template", "pkg-effect"];

  it.effect("without --template and without a terminal, refuses listing the templates", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, ["pkg", "add", "widget", "--json"])).toBe(2);
      expect(yield* json).toMatchObject({
        _tag: "MissingInput",
        flags: ["--template"],
        usage: "vpr cli pkg add widget --template <template> --private --json",
        available: ["pkg-effect"],
      });
    }),
  );

  it.effect("without a package type, refuses naming both flags", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, [...args, "--no-install", "--json"])).toBe(2);
      expect(yield* json).toMatchObject({
        _tag: "MissingInput",
        flags: ["--public", "--private"],
        usage: "vpr cli pkg add widget --template pkg-effect --private --no-install --json",
      });
    }),
  );

  it.effect("both --public and --private is a bad command line, under --json", () =>
    Effect.gen(function* () {
      const { applied, workspace } = stub();
      expect(yield* run(workspace, [...args, "--public", "--private", "--json"])).toBe(2);
      expect(yield* json).toMatchObject({
        _tag: "InvalidUsage",
        message: expect.stringContaining("--public"),
      });
      expect(applied).toEqual([]);
    }),
  );

  it.effect("both --public and --private shows the help and the error, in text mode", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, [...args, "--public", "--private"])).toBe(2);
      expect(yield* stdout).toEqual([]);
      const errors = (yield* stderr).join("\n");
      expect(errors).toContain("USAGE");
      expect(errors).toContain("--public");
    }),
  );

  it.effect("--json at a terminal still asks: Ctrl-C there prints Cancelled as JSON", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, [...args, "--json"], { terminal: true, cancelled: true })).toBe(
        130,
      );
      expect(yield* json).toMatchObject({
        _tag: "Cancelled",
      });
    }),
  );

  it.effect("--json --no-input at a terminal refuses, naming both flags in the command", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, [...args, "--json", "--no-input"], { terminal: true })).toBe(2);
      expect(yield* json).toMatchObject({
        _tag: "MissingInput",
        usage: "vpr cli pkg add widget --template pkg-effect --private --json --no-input",
      });
    }),
  );

  it.effect("reports what it created, as text on stdout", () =>
    Effect.gen(function* () {
      const { applied, workspace } = stub();
      expect(yield* run(workspace, [...args, "--private", "--no-install"])).toBe(0);
      expect(applied).toEqual([createPlan]);
      expect(yield* stdout).toEqual([
        "[Created] private package @acme/widget at packages/widget from the template -> packages/cli/templates/pkg-effect",
      ]);
      expect(yield* stderr).toEqual(["[Next] run vp install to relink the workspace"]);
    }),
  );

  it.effect("reports what it created, as JSON", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, [...args, "--private", "--json"])).toBe(0);
      expect(yield* json).toEqual({
        dryRun: false,
        changes: [{ _tag: "Write", path: "/repo/packages/widget/package.json" }],
        installed: true,
        packageName: "@acme/widget",
        packagePath: "/repo/packages/widget",
        visibility: "private",
        template: "/repo/packages/cli/templates/pkg-effect",
      });
    }),
  );
});

describe("pkg add --public", () => {
  const args = ["pkg", "add", "widget", "--template", "pkg-effect", "--public", "--no-install"];

  it.effect("in a repo with no scope and no terminal, refuses naming --npm-scope", () =>
    Effect.gen(function* () {
      const { scopes, workspace } = stub();
      expect(yield* run(workspace, [...args, "--json"])).toBe(2);
      expect(yield* json).toMatchObject({
        _tag: "MissingInput",
        flags: ["--npm-scope"],
        usage:
          "vpr cli pkg add widget --template pkg-effect --public --npm-scope <scope> --no-install --json",
      });
      expect(scopes).toEqual([]);
    }),
  );

  it.effect("--npm-scope is decoded, adding the @ when it was left off", () =>
    Effect.gen(function* () {
      const { scopes, workspace } = stub();
      expect(yield* run(workspace, [...args, "--npm-scope", "acme"])).toBe(0);
      expect(scopes).toEqual(["@acme"]);
    }),
  );

  it.effect("in a repo with a scope, asks nothing and leaves it to the repo's", () =>
    Effect.gen(function* () {
      const { scopes, workspace } = stub({ npmScope: "@acme" });
      expect(yield* run(workspace, args)).toBe(0);
      expect(scopes).toEqual([undefined]);
    }),
  );
});

describe("pkg make-public", () => {
  const madePublic: Plan.MakePublicPlan = {
    steps: [Plan.Step.Write({ path: "/repo/packages/foo/package.json", contents: "{}" })],
    findings: [],
    from: "@repo/foo",
    to: "@acme/foo",
  };

  it.effect("reports the rename, as text on stdout", () =>
    Effect.gen(function* () {
      const { applied, installs, workspace } = stub({
        npmScope: "@acme",
        overrides: { planMakePublic: () => Effect.succeed(madePublic) },
      });
      expect(yield* run(workspace, ["pkg", "make-public", "foo"])).toBe(0);
      expect(yield* stdout).toEqual(["[Made public] @repo/foo is now @acme/foo"]);
      expect(applied).toEqual([madePublic]);
      expect(installs()).toBe(1);
    }),
  );

  it.effect("reports the rename, as JSON", () =>
    Effect.gen(function* () {
      const { workspace } = stub({
        npmScope: "@acme",
        overrides: { planMakePublic: () => Effect.succeed(madePublic) },
      });
      expect(yield* run(workspace, ["pkg", "make-public", "foo", "--no-install", "--json"])).toBe(
        0,
      );
      expect(yield* json).toEqual({
        _tag: "MadePublic",
        dryRun: false,
        changes: [{ _tag: "Write", path: "/repo/packages/foo/package.json" }],
        installed: false,
        from: "@repo/foo",
        to: "@acme/foo",
      });
    }),
  );

  it.effect("on a package that is already public, succeeds and changes nothing", () =>
    Effect.gen(function* () {
      const { applied, installs, workspace } = stub({
        npmScope: "@acme",
        overrides: {
          planMakePublic: () =>
            Effect.fail(new RepoCliError.RefusedAlreadyPublic({ dir: "/repo/packages/foo" })),
        },
      });
      expect(yield* run(workspace, ["pkg", "make-public", "foo"])).toBe(0);
      expect(yield* stdout).toEqual(["[Already public] packages/foo; nothing to change"]);
      expect(applied).toEqual([]);
      expect(installs()).toBe(0);
    }),
  );

  it.effect("already public, under --json, is its own result", () =>
    Effect.gen(function* () {
      const { workspace } = stub({
        npmScope: "@acme",
        overrides: {
          planMakePublic: () =>
            Effect.fail(new RepoCliError.RefusedAlreadyPublic({ dir: "/repo/packages/foo" })),
        },
      });
      expect(yield* run(workspace, ["pkg", "make-public", "foo", "--json"])).toBe(0);
      expect(yield* json).toEqual({
        _tag: "AlreadyPublic",
        path: "/repo/packages/foo",
      });
    }),
  );

  it.effect("in a repo with no scope, refuses an unknown package before asking for a scope", () =>
    Effect.gen(function* () {
      const { workspace } = stub({
        overrides: {
          planMakePublic: () =>
            Effect.fail(new RepoCliError.PackageNotFound({ dir: "/repo/packages/nope" })),
        },
      });
      expect(yield* run(workspace, ["pkg", "make-public", "nope", "--json"])).toBe(1);
      expect(yield* json).toMatchObject({
        _tag: "PackageNotFound",
        dir: "/repo/packages/nope",
      });
    }),
  );

  it.effect("in a repo with no scope and no terminal, refuses naming --npm-scope", () =>
    Effect.gen(function* () {
      const { workspace } = stub({
        overrides: {
          planMakePublic: ({ scope }) =>
            scope === undefined ? Effect.fail(new RepoCliError.ScopeUnset()) : Effect.die("unused"),
        },
      });
      expect(yield* run(workspace, ["pkg", "make-public", "foo", "--dry-run", "--json"])).toBe(2);
      expect(yield* json).toMatchObject({
        _tag: "MissingInput",
        flags: ["--npm-scope"],
        usage: "vpr cli pkg make-public foo --npm-scope <scope> --dry-run --json",
      });
    }),
  );

  it.effect("of a package that does not exist, fails listing the private packages", () =>
    Effect.gen(function* () {
      const { workspace } = stub({
        npmScope: "@acme",
        overrides: {
          privatePackages: Effect.succeed(["bar"]),
          planMakePublic: () =>
            Effect.fail(new RepoCliError.PackageNotFound({ dir: "/repo/packages/nope" })),
        },
      });
      expect(yield* run(workspace, ["pkg", "make-public", "nope", "--json"])).toBe(1);
      expect(yield* json).toMatchObject({
        _tag: "PackageNotFound",
        available: ["bar"],
      });
    }),
  );

  it.effect("a missing root manifest is not reported with a package list", () =>
    Effect.gen(function* () {
      const { workspace } = stub({
        npmScope: "@acme",
        overrides: {
          planMakePublic: () =>
            Effect.fail(new RepoCliError.PackageNotFound({ dir: "/repo/package.json" })),
        },
      });
      expect(yield* run(workspace, ["pkg", "make-public", "foo", "--json"])).toBe(1);
      const output = yield* json;
      expect(output).toMatchObject({
        _tag: "PackageNotFound",
        dir: "/repo/package.json",
      });
      expect(output).not.toHaveProperty("available");
    }),
  );
});

describe("pkg sync", () => {
  const manifest = "/repo/packages/foo/package.json";
  const outOfSync: Plan.Plan = {
    steps: [Plan.Step.Write({ path: manifest, contents: "{}" })],
    findings: [
      {
        path: manifest,
        problem: { parts: ["package.json is out of sync"] },
        fixable: true,
      },
    ],
  };

  it.effect("writes what is out of sync, and lists each file on stdout", () =>
    Effect.gen(function* () {
      const { applied, workspace } = stub({
        overrides: { planSync: Effect.succeed(outOfSync) },
      });
      expect(yield* run(workspace, ["pkg", "sync"])).toBe(0);
      expect(applied).toEqual([outOfSync]);
      expect(yield* stdout).toEqual(["[Wrote] packages/foo/package.json"]);
    }),
  );

  it.effect("--check fails with each finding, and writes nothing", () =>
    Effect.gen(function* () {
      const { applied, workspace } = stub({
        overrides: { planSync: Effect.succeed(outOfSync) },
      });
      expect(yield* run(workspace, ["pkg", "sync", "--check"])).toBe(1);
      expect((yield* stderr).join("\n")).toContain(
        "[packages/foo/package.json]: package.json is out of sync (run vpr cli pkg sync)",
      );
      expect(applied).toEqual([]);
    }),
  );

  it.effect("a failure after writing keeps what it wrote on stdout", () =>
    Effect.gen(function* () {
      const byHand: Plan.Plan = {
        steps: outOfSync.steps,
        findings: [{ path: manifest, problem: { parts: ["needs a decision"] }, fixable: false }],
      };
      const { workspace } = stub({ overrides: { planSync: Effect.succeed(byHand) } });
      expect(yield* run(workspace, ["pkg", "sync"])).toBe(1);
      expect(yield* stdout).toEqual(["[Wrote] packages/foo/package.json"]);
      expect((yield* stderr).join("\n")).toContain("[packages/foo/package.json]: needs a decision");
    }),
  );

  it.effect("--check --json carries the findings in the failure", () =>
    Effect.gen(function* () {
      const { workspace } = stub({ overrides: { planSync: Effect.succeed(outOfSync) } });
      expect(yield* run(workspace, ["pkg", "sync", "--check", "--json"])).toBe(1);
      expect(yield* json).toMatchObject({
        _tag: "OutOfSync",
        findings: [{ path: manifest, problem: "package.json is out of sync", fixable: true }],
        changes: [],
      });
    }),
  );

  it.effect("--check --json on a repo in sync prints the result", () =>
    Effect.gen(function* () {
      const { workspace } = stub({
        overrides: { planSync: Effect.succeed({ steps: [], findings: [] }) },
      });
      expect(yield* run(workspace, ["pkg", "sync", "--check", "--json"])).toBe(0);
      expect(yield* json).toMatchObject({
        dryRun: true,
        changes: [],
      });
    }),
  );
});

describe("a group with no command", () => {
  it.effect("fails listing its commands, exiting 2", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, ["pkg"])).toBe(2);
      expect(yield* stdout).toEqual([]);
      expect((yield* stderr).join("\n")).toContain("add, make-public, sync, rm");
    }),
  );

  it.effect("under --json is one MissingSubcommand", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, ["pkg", "--json"])).toBe(2);
      expect(yield* json).toMatchObject({
        _tag: "MissingSubcommand",
        usage: "vpr cli pkg <command> --json",
        available: ["add", "make-public", "sync", "rm"],
      });
    }),
  );

  it.effect("at the root, in text mode, fails on stderr listing its commands", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, [])).toBe(2);
      expect(yield* stdout).toEqual([]);
      expect((yield* stderr).join("\n")).toContain("Available: pkg");
    }),
  );

  it.effect("at the root, fails listing its commands", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, ["--json"])).toBe(2);
      expect(yield* json).toMatchObject({
        _tag: "MissingSubcommand",
        usage: "vpr cli <command> --json",
        available: ["pkg"],
      });
    }),
  );
});

describe("--no-input, read from the raw arguments", () => {
  it.effect.each([
    { flag: "--no-input", asks: false },
    { flag: "--no-input=yes", asks: false },
    { flag: "--no-input=1", asks: false },
    { flag: "--no-input=on", asks: false },
    { flag: "--no-input=y", asks: false },
    { flag: "--no-input=false", asks: true },
  ])("$flag at a terminal: asks is $asks", ({ flag, asks }) =>
    Effect.gen(function* () {
      const { workspace } = stub();
      // Asking meets an ended input, so a question shows as Cancelled (130).
      const code = yield* run(workspace, ["pkg", "rm", "foo", flag], {
        terminal: true,
        cancelled: true,
      });
      expect(code).toBe(asks ? 130 : 2);
    }),
  );
});

describe("colour", () => {
  it.effect("reaches stderr when stderr is a terminal, even with stdout piped", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(
        yield* run(workspace, ["pkg", "rm", "nope-x", "--no-input"], { stderrTerminal: true }),
      ).toBe(2);
      expect((yield* stderr).join("\n")).toContain("\x1b[");
    }),
  );

  it.effect("stays off stderr when only stdout is a colour terminal", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "nope-x", "--no-input"], { colors: true })).toBe(
        2,
      );
      expect((yield* stderr).join("\n")).not.toContain("\x1b[");
    }),
  );
});

describe("a command line that doesn't parse", () => {
  it.effect("under --json is one InvalidUsage on stdout, with no help text, exiting 2", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "--bogus", "--json"])).toBe(2);
      expect(yield* json).toMatchObject({
        _tag: "InvalidUsage",
        errors: [{ _tag: "UnrecognizedOption", option: "--bogus" }],
      });
    }),
  );

  it.effect.each([
    { flag: "--json", json: true },
    { flag: "--json=true", json: true },
    { flag: "--json=yes", json: true },
    { flag: "--json=false", json: false },
  ])("$flag means the same whether or not the command line parses", ({ flag, json: wanted }) =>
    Effect.gen(function* () {
      const { workspace } = stub();
      const isJson = Effect.map(stdout, (lines) => lines.length > 0 && lines[0]?.startsWith("{"));
      yield* run(workspace, ["pkg", "rm", "foo", "--dry-run", flag]);
      expect(yield* isJson).toBe(wanted);
      const before = (yield* stdout).length;
      yield* run(workspace, ["pkg", "rm", "--bogus", flag]);
      const after = (yield* stdout).slice(before);
      expect(after.length > 0 && (after[0] ?? "").startsWith("{")).toBe(wanted);
    }),
  );

  it.effect("ignores a --json after a bare --", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "--bogus", "--", "--json"])).toBe(2);
      expect((yield* stdout).join("\n")).not.toContain('"_tag"');
    }),
  );

  it.effect("in text mode exits 2, with its help and errors on stderr and nothing on stdout", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "--bogus"])).toBe(2);
      expect(yield* stdout).toEqual([]);
      const errors = (yield* stderr).join("\n");
      expect(errors).toContain("Unrecognized flag: --bogus");
      expect(errors).toContain("USAGE");
    }),
  );
});

describe("a workspace that can't be loaded", () => {
  it.effect("under --json is the error alone", () =>
    Effect.gen(function* () {
      const failing = Layer.effect(
        Workspace.Workspace,
        Effect.fail(new RepoCliError.NoWorkspaceRoot({ start: "/nowhere" })),
      );
      expect(yield* runIn(failing, ["pkg", "sync", "--json"])).toBe(1);
      const output = yield* json;
      expect(output).toMatchObject({ _tag: "NoWorkspaceRoot", start: "/nowhere" });
      expect(output).not.toHaveProperty("marker");
    }),
  );
});

describe("an error from code that knows nothing of CliKit", () => {
  /** A layer that fails with `error`, as a library the workspace calls might. */
  const failingWith = <E>(error: E) => Layer.effect(Workspace.Workspace, Effect.fail(error));

  /** A plain error: no exit code, no styled text, a field of its own. */
  class Offline extends Schema.TaggedError<Offline, { readonly brand: unique symbol }>()(
    "Offline",
    { registry: Schema.String, message: Schema.String },
  ) {}
  const offline = failingWith(new Offline({ registry: "npm", message: "the registry is offline" }));

  it.effect("a plain Schema.TaggedError exits 1 and prints its own message", () =>
    Effect.gen(function* () {
      expect(yield* runIn(offline, ["pkg", "sync"])).toBe(1);
      expect(yield* stdout).toEqual([]);
      expect((yield* stderr).join("\n")).toContain("the registry is offline");
    }),
  );

  it.effect("a plain Schema.TaggedError under --json is encoded with every field", () =>
    Effect.gen(function* () {
      expect(yield* runIn(offline, ["pkg", "sync", "--json"])).toBe(1);
      expect(yield* json).toEqual({
        _tag: "Offline",
        registry: "npm",
        message: "the registry is offline",
      });
    }),
  );

  /** Not a `Schema` class, so its fields are never serialized. */
  class Leaky extends Data.TaggedError("Leaky")<{
    readonly secret: string;
    readonly message: string;
  }> {}

  it.effect("a tagged error that isn't a Schema class is reported by _tag and message only", () =>
    Effect.gen(function* () {
      const leaky = failingWith(new Leaky({ secret: "hunter2", message: "login failed" }));
      expect(yield* runIn(leaky, ["pkg", "sync", "--json"])).toBe(1);
      expect(yield* json).toEqual({ _tag: "Leaky", message: "login failed" });
    }),
  );

  /** A library's error with a sentence for users, and internals in its `message`. */
  class QueryFailed extends Schema.TaggedError<QueryFailed, { readonly brand: unique symbol }>()(
    "QueryFailed",
    { message: Schema.String },
  ) {
    override get [CliError.userMessage]() {
      return "the package index could not be read";
    }
  }
  const queryFailed = failingWith(new QueryFailed({ message: "SELECT * FROM packages: locked" }));

  it.effect("an error's userMessage is its sentence in text, before its message", () =>
    Effect.gen(function* () {
      expect(yield* runIn(queryFailed, ["pkg", "sync"])).toBe(1);
      const errors = (yield* stderr).join("\n");
      expect(errors).toContain("the package index could not be read");
      expect(errors).not.toContain("SELECT");
    }),
  );

  it.effect("an error's userMessage is its message under --json", () =>
    Effect.gen(function* () {
      expect(yield* runIn(queryFailed, ["pkg", "sync", "--json"])).toBe(1);
      expect(yield* json).toEqual({
        _tag: "QueryFailed",
        message: "the package index could not be read",
      });
    }),
  );
});

describe("an error that can't be encoded", () => {
  /** A service the run doesn't provide. */
  class Redactor extends Context.Service<Redactor, { readonly redact: (s: string) => string }>()(
    "test/Redactor",
  ) {}

  /** A field whose encoding asks `Redactor` for its value. */
  const Redacted = Schema.String.pipe(
    Schema.decodeTo(Schema.String, {
      decode: SchemaGetter.transform((s: string) => s),
      encode: SchemaGetter.transformEffect((s: string) =>
        Effect.gen(function* () {
          const redactor = yield* Redactor;
          return redactor.redact(s);
        }),
      ),
    }),
  );

  class TokenRejected extends Schema.TaggedError<
    TokenRejected,
    { readonly brand: unique symbol }
  >()("TokenRejected", { token: Redacted, message: Schema.String }) {}

  it.effect("under --json is still one value, its _tag and message, with its exit code", () =>
    Effect.gen(function* () {
      const rejected = Layer.effect(
        Workspace.Workspace,
        Effect.fail(new TokenRejected({ token: "abc", message: "the token was rejected" })),
      );
      expect(yield* runIn(rejected, ["pkg", "sync", "--json"])).toBe(1);
      expect(yield* json).toEqual({ _tag: "TokenRejected", message: "the token was rejected" });
    }),
  );
});

describe("paths", () => {
  it.effect("in text, render relative to the current directory", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(
        yield* run(workspace, ["pkg", "rm", "foo", "--dry-run"], { cwd: "/repo/packages" }),
      ).toBe(0);
      expect(yield* stdout).toEqual(["[Dry run] nothing written. Would:", "  remove foo"]);
    }),
  );

  it.effect("under --json, stay absolute wherever the run started", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(
        yield* run(workspace, ["pkg", "rm", "foo", "--dry-run", "--json"], {
          cwd: "/repo/packages",
        }),
      ).toBe(0);
      expect(yield* json).toMatchObject({
        changes: [{ _tag: "Remove", path: "/repo/packages/foo" }],
      });
    }),
  );
});

describe("--help", () => {
  it.effect.each([
    { args: [], example: "vpr cli pkg --help" },
    { args: ["pkg"], example: "vpr cli pkg add --help" },
    { args: ["pkg", "add"], example: "vpr cli pkg add widget --template pkg-effect --private" },
    { args: ["pkg", "make-public"], example: "vpr cli pkg make-public widget" },
    { args: ["pkg", "sync"], example: "vpr cli pkg sync --check" },
    { args: ["pkg", "rm"], example: "vpr cli pkg rm widget --yes" },
  ])("`$args --help` shows an example invocation", ({ args, example }) =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, [...args, "--help"])).toBe(0);
      expect((yield* stdout).join("\n")).toContain(example);
    }),
  );

  it.effect("commands that install say how to skip it", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      for (const command of ["add", "make-public", "rm"]) {
        const before = (yield* stdout).length;
        yield* run(workspace, ["pkg", command, "--help"]);
        expect((yield* stdout).slice(before).join("\n")).toContain("--no-install");
      }
    }),
  );

  it.effect("lists only the built-in flags this CLI supports", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      yield* run(workspace, ["pkg", "rm", "--help"]);
      const help = (yield* stdout).join("\n");
      expect(help).toContain("--help");
      expect(help).toContain("--version");
      expect(help).not.toContain("--wizard");
      expect(help).not.toContain("--log-level");
    }),
  );

  it.effect("stays text under --json", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      expect(yield* run(workspace, ["pkg", "rm", "--help", "--json"])).toBe(0);
      expect((yield* stdout).join("\n")).toContain("vpr cli pkg rm widget --yes");
    }),
  );
});
