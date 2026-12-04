import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Stdio } from "effect";
import { Command, TerminalCapabilities } from "effect/cli";
import { TestConsole } from "effect/testing";
import { cli } from "@repo/cli";
import * as PackageError from "@repo/cli/PackageError";
import * as Plan from "@repo/cli/Plan";
import * as Workspace from "@repo/cli/Workspace";

/**
 * The commands over a stub workspace, so these test the CLI's own decisions:
 * when to prompt, when to refuse, and when to apply, print, or install. stdin
 * is never a terminal here, as under an agent or the task runner.
 */

const removePlan: Plan.RemovePlan = {
  steps: [Plan.Step.Remove({ path: "/repo/packages/foo" })],
  findings: [],
  packageName: "@repo/foo",
  packagePath: "/repo/packages/foo",
  wasPublic: false,
};

const template: Plan.Template = { name: "pkg-effect", dir: "/t", files: new Map(), pruned: [] };

const createPlan: Plan.CreatePlan = {
  steps: [],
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
    root: "/repo",
    templates: Effect.succeed(["pkg-effect"]),
    template: () => Effect.succeed(template),
    npmScope: Effect.succeed(options.npmScope),
    privatePackages: Effect.succeed([]),
    removablePackages: Effect.succeed(["foo"]),
    planSync: unused,
    planCreate: (_template, _name, _visibility, scope) =>
      Effect.sync(() => (scopes.push(scope), createPlan)),
    planMakePublic: () => unused,
    planRemove: () => Effect.succeed(removePlan),
    apply: (plan) => Effect.sync(() => (applied.push(plan), [])),
    install: Effect.sync(() => void installs++),
    ...options.overrides,
  });
  return { applied, scopes, installs: () => installs, workspace };
};

const run = (workspace: Workspace.Service, args: ReadonlyArray<string>) =>
  Command.runWith(cli, { version: "0.0.0", renderErrors: false })(args).pipe(
    Effect.provide(
      Layer.mergeAll(
        NodeServices.layer,
        Stdio.layerTest({}),
        // Plain output, whatever the test runner does to colour.
        Layer.succeed(TerminalCapabilities.TerminalCapabilities, {
          canColor: false,
          canAnimate: false,
          canPrompt: false,
        }),
        Layer.succeed(Workspace.Workspace, workspace),
      ),
    ),
  );

describe("pkg rm", () => {
  it.effect("without --yes and without a terminal, refuses naming --yes, and deletes nothing", () =>
    Effect.gen(function* () {
      const { applied, workspace } = stub();
      const error = yield* Effect.flip(run(workspace, ["pkg", "rm", "foo"]));
      expect(error).toMatchObject({
        _tag: "MissingInput",
        flags: ["--yes"],
        usage: "vpr cli pkg rm foo --yes",
      });
      expect(applied).toEqual([]);
    }),
  );

  it.effect("--dry-run prints the plan and neither applies nor installs", () =>
    Effect.gen(function* () {
      const { applied, installs, workspace } = stub();
      yield* run(workspace, ["pkg", "rm", "foo", "--dry-run"]);
      expect(yield* TestConsole.logLines).toEqual([
        "[Dry run] nothing written. Would:",
        "  remove packages/foo",
      ]);
      expect(applied).toEqual([]);
      expect(installs()).toBe(0);
    }),
  );

  it.effect("--yes applies the plan, then installs", () =>
    Effect.gen(function* () {
      const { applied, installs, workspace } = stub();
      yield* run(workspace, ["pkg", "rm", "foo", "--yes"]);
      expect(applied).toEqual([removePlan]);
      expect(installs()).toBe(1);
    }),
  );

  it.effect("--no-install applies the plan and says what is left to do", () =>
    Effect.gen(function* () {
      const { applied, installs, workspace } = stub();
      yield* run(workspace, ["pkg", "rm", "foo", "--yes", "--no-install"]);
      expect(applied).toEqual([removePlan]);
      expect(installs()).toBe(0);
      expect(yield* TestConsole.logLines).toContain(
        "[Next] run vp install to relink the workspace",
      );
    }),
  );
});

describe("pkg rm, of a package that does not exist", () => {
  it.effect("fails listing the packages it could remove", () =>
    Effect.gen(function* () {
      const { applied, workspace } = stub({
        overrides: {
          planRemove: () => Effect.fail(new PackageError.PackageNotFound({ dir: "packages/nope" })),
        },
      });
      const error = yield* Effect.flip(run(workspace, ["pkg", "rm", "nope", "--yes"]));
      expect(error).toMatchObject({
        _tag: "PackageNotFound",
        dir: "packages/nope",
        available: ["foo"],
      });
      expect(applied).toEqual([]);
    }),
  );
});

describe("pkg add", () => {
  it.effect("without --template and without a terminal, refuses naming --template", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      const error = yield* Effect.flip(run(workspace, ["pkg", "add", "widget"]));
      expect(error).toMatchObject({
        _tag: "MissingInput",
        flags: ["--template"],
        usage: "vpr cli pkg add widget --template <template> --private",
        available: ["pkg-effect"],
      });
    }),
  );
});

describe("pkg add, without a terminal", () => {
  it.effect("refuses a missing package type, naming both flags", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      const error = yield* Effect.flip(
        run(workspace, ["pkg", "add", "widget", "--template", "pkg-effect", "--no-install"]),
      );
      expect(error).toMatchObject({
        _tag: "MissingInput",
        flags: ["--public", "--private"],
        usage: "vpr cli pkg add widget --template pkg-effect --private --no-install",
      });
    }),
  );
});

describe("pkg rm, without a name or a terminal", () => {
  it.effect("refuses, listing the packages it could remove", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      const error = yield* Effect.flip(run(workspace, ["pkg", "rm"]));
      expect(error).toMatchObject({
        _tag: "MissingInput",
        flags: ["<name>"],
        usage: "vpr cli pkg rm <name> --yes",
        available: ["foo"],
      });
    }),
  );
});

describe("pkg add --public", () => {
  const args = ["pkg", "add", "widget", "--template", "pkg-effect", "--public", "--no-install"];

  it.effect("in a repo with no scope and no terminal, refuses naming --npm-scope", () =>
    Effect.gen(function* () {
      const { scopes, workspace } = stub();
      const error = yield* Effect.flip(run(workspace, args));
      expect(error).toMatchObject({
        _tag: "MissingInput",
        flags: ["--npm-scope"],
        usage:
          "vpr cli pkg add widget --template pkg-effect --public --npm-scope <scope> --no-install",
      });
      expect(scopes).toEqual([]);
    }),
  );

  it.effect("--npm-scope is decoded, adding the @ when it was left off", () =>
    Effect.gen(function* () {
      const { scopes, workspace } = stub();
      yield* run(workspace, [...args, "--npm-scope", "acme"]);
      expect(scopes).toEqual(["@acme"]);
    }),
  );

  it.effect("in a repo with a scope, asks nothing and leaves it to the repo's", () =>
    Effect.gen(function* () {
      const { scopes, workspace } = stub({ npmScope: "@acme" });
      yield* run(workspace, args);
      expect(scopes).toEqual([undefined]);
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
      yield* run(workspace, [...args, "--help"]);
      expect((yield* TestConsole.logLines).join("\n")).toContain(example);
    }),
  );

  it.effect("commands that install say how to skip it", () =>
    Effect.gen(function* () {
      const { workspace } = stub();
      for (const command of ["add", "make-public", "rm"]) {
        const before = (yield* TestConsole.logLines).length;
        yield* run(workspace, ["pkg", command, "--help"]);
        expect((yield* TestConsole.logLines).slice(before).join("\n")).toContain("--no-install");
      }
    }),
  );
});

describe("pkg make-public", () => {
  it.effect("in a repo with no scope, refuses an unknown package before asking for a scope", () =>
    Effect.gen(function* () {
      const { workspace } = stub({
        overrides: {
          planMakePublic: () =>
            Effect.fail(new PackageError.PackageNotFound({ dir: "packages/nope" })),
        },
      });
      const error = yield* Effect.flip(run(workspace, ["pkg", "make-public", "nope"]));
      expect(error).toMatchObject({ _tag: "PackageNotFound", dir: "packages/nope" });
    }),
  );

  it.effect("in a repo with no scope and no terminal, refuses naming --npm-scope", () =>
    Effect.gen(function* () {
      const { workspace } = stub({
        overrides: {
          planMakePublic: (_name, scope) =>
            scope === undefined ? Effect.fail(new PackageError.ScopeUnset()) : Effect.die("unused"),
        },
      });
      const error = yield* Effect.flip(run(workspace, ["pkg", "make-public", "foo", "--dry-run"]));
      expect(error).toMatchObject({
        _tag: "MissingInput",
        flags: ["--npm-scope"],
        usage: "vpr cli pkg make-public foo --npm-scope <scope> --dry-run",
      });
    }),
  );

  it.effect("a missing root manifest is not reported with a package list", () =>
    Effect.gen(function* () {
      const { workspace } = stub({
        npmScope: "@acme",
        overrides: {
          planMakePublic: () =>
            Effect.fail(new PackageError.PackageNotFound({ dir: "package.json" })),
        },
      });
      const error = yield* Effect.flip(run(workspace, ["pkg", "make-public", "foo"]));
      expect(error).toMatchObject({ _tag: "PackageNotFound", dir: "package.json" });
      expect(error).not.toHaveProperty("available");
    }),
  );

  it.effect("of a package that does not exist, fails listing the private packages", () =>
    Effect.gen(function* () {
      const { workspace } = stub({
        npmScope: "@acme",
        overrides: {
          privatePackages: Effect.succeed(["bar"]),
          planMakePublic: () =>
            Effect.fail(new PackageError.PackageNotFound({ dir: "packages/nope" })),
        },
      });
      const error = yield* Effect.flip(run(workspace, ["pkg", "make-public", "nope"]));
      expect(error).toMatchObject({ _tag: "PackageNotFound", available: ["bar"] });
    }),
  );

  it.effect("on a package that is already public, succeeds and changes nothing", () =>
    Effect.gen(function* () {
      const { applied, installs, workspace } = stub({
        npmScope: "@acme",
        overrides: {
          planMakePublic: () =>
            Effect.fail(new PackageError.AlreadyPublic({ dir: "packages/foo" })),
        },
      });
      yield* run(workspace, ["pkg", "make-public", "foo"]);
      expect(yield* TestConsole.logLines).toEqual([
        "[Already public] packages/foo; nothing to change",
      ]);
      expect(applied).toEqual([]);
      expect(installs()).toBe(0);
    }),
  );
});
