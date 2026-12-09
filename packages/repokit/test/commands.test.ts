import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Option, Schema } from "effect";
import { CliError } from "effect/cli";
import { rk } from "@camocado/repokit";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Plan from "@camocado/repokit/Plan";
import * as RepoError from "@camocado/repokit/RepoError";
import * as Settings from "@camocado/repokit/Settings";
import * as Snapshot from "@camocado/repokit/Snapshot";
import * as Repo from "@camocado/repokit/Repo";
import * as Testing from "@camocado/clikit/Testing";

/**
 * The CLI as `bin.ts` runs it, over a stub repo, so these test its own
 * decisions: when to prompt, refuse, apply, print or install, what reaches
 * stdout and stderr, and the exit code. stdin is not a terminal unless a test
 * says so, as under an agent or the task runner.
 */

/**
 * Guards the package boundary: `src/internal`, where the commands live, must
 * stay unreachable from outside. If the `exports` map ever stops blocking it,
 * this suppression becomes unused and `vpr check` fails. Type-only, so nothing
 * resolves at runtime.
 */
// @ts-expect-error internals are not importable across the package boundary
export type BoundaryGuard = typeof import("@camocado/repokit/internal/commands/pkg");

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
  dir: "/repo/packages/repokit/templates/pkg-effect",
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
    readonly publicScope?: string;
    /** Replaces the matching methods of the stub. */
    readonly overrides?: Partial<Repo.Service>;
  } = {},
) => {
  const applied: Array<Plan.Plan> = [];
  /** The scope each `planCreate` call was given. */
  const scopes: Array<string | undefined> = [];
  let installs = 0;
  const unused = Effect.die("not used by this test");
  const repo = Repo.Repo.of({
    root,
    templates: Effect.succeed(["pkg-effect"]),
    template: () => Effect.succeed(template),
    publicScope: Effect.succeed(
      options.publicScope === undefined ? undefined : Settings.Scope.make(options.publicScope),
    ),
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
  return { applied, scopes, installs: () => installs, repo };
};

/**
 * Run the CLI on `args` over `layer`, with `/repo` as the root, from the repo
 * root unless `machine` says otherwise.
 */
const runIn = <E>(
  layer: Layer.Layer<Repo.Repo, E>,
  args: ReadonlyArray<string>,
  machine: Testing.Machine = {},
) =>
  Testing.exitCode(
    CliKit.run({ command: rk, invocation: "vpr rk", version: "0.0.0", args, layer }).pipe(
      Effect.provide(Layer.succeed(CliKit.Root, Option.some(root))),
    ),
    {
      ...machine,
      cwd: machine.cwd ?? root,
    },
  );

/** stderr as one string: where a failure's message goes, under `--json` too. */
const stderr = Effect.map(Testing.stderr, (lines) => lines.join("\n"));

/** Run the CLI on `args` over the stub repo. */
const run = (repo: Repo.Service, args: ReadonlyArray<string>, machine: Testing.Machine = {}) =>
  runIn(Layer.succeed(Repo.Repo, repo), args, machine);

describe("pkg rm", () => {
  it.effect("without --yes and without a terminal, refuses with the command to run", () =>
    Effect.gen(function* () {
      const { applied, repo } = stub();
      expect(yield* run(repo, ["pkg", "rm", "foo"])).toBe(1);
      expect(yield* stderr).toContain("vpr rk pkg rm foo --yes");
      expect(yield* Testing.stdout).toEqual([]);
      expect(applied).toEqual([]);
    }),
  );

  it.effect("the same refusal under --json leaves stdout empty, its message on stderr", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, ["pkg", "rm", "foo", "--json"])).toBe(1);
      expect(yield* Testing.stdout).toEqual([]);
      expect(yield* stderr).toContain(
        "ERROR\n  no prompt can be answered here, so pass --yes\n  vpr rk pkg rm foo --json --yes",
      );
    }),
  );

  it.effect("--dry-run prints the plan and neither applies nor installs", () =>
    Effect.gen(function* () {
      const { applied, installs, repo } = stub();
      expect(yield* run(repo, ["pkg", "rm", "foo", "--dry-run"])).toBe(0);
      expect(yield* Testing.stdout).toEqual([
        "[Dry run] nothing written. Would:",
        "  remove packages/foo",
      ]);
      expect(applied).toEqual([]);
      expect(installs()).toBe(0);
    }),
  );

  it.effect("--dry-run --json reports the same plan as a result, with absolute paths", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, ["pkg", "rm", "foo", "--dry-run", "--json"])).toBe(0);
      expect(yield* Testing.json).toEqual({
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
      const { applied, installs, repo } = stub();
      expect(yield* run(repo, ["pkg", "rm", "foo", "--yes"])).toBe(0);
      expect(applied).toEqual([removePlan]);
      expect(installs()).toBe(1);
      expect(yield* Testing.stdout).toEqual(["[Removed] @repo/foo at packages/foo"]);
      expect(yield* Testing.stderr).toEqual([]);
    }),
  );

  it.effect("--no-install applies the plan and says on stderr what is left to do", () =>
    Effect.gen(function* () {
      const { applied, installs, repo } = stub();
      expect(yield* run(repo, ["pkg", "rm", "foo", "--yes", "--no-install"])).toBe(0);
      expect(applied).toEqual([removePlan]);
      expect(installs()).toBe(0);
      expect(yield* Testing.stdout).toEqual(["[Removed] @repo/foo at packages/foo"]);
      expect(yield* Testing.stderr).toEqual([
        "[Next] run vp install to relink the repo's packages",
      ]);
    }),
  );

  it.effect(
    "--no-install --json prints the Result on stdout and what is left to do on stderr",
    () =>
      Effect.gen(function* () {
        const { repo } = stub();
        expect(yield* run(repo, ["pkg", "rm", "foo", "--yes", "--no-install", "--json"])).toBe(0);
        expect(yield* Testing.json).toMatchObject({ _tag: "Removed", installed: false });
        expect(yield* Testing.stderr).toEqual([
          "[Next] run vp install to relink the repo's packages",
        ]);
      }),
  );

  it.effect(
    "a public package's removal notes on stderr that npm is untouched, also under --json",
    () =>
      Effect.gen(function* () {
        const { repo } = stub({
          overrides: { planRemove: () => Effect.succeed({ ...removePlan, wasPublic: true }) },
        });
        expect(yield* run(repo, ["pkg", "rm", "foo", "--yes", "--json"])).toBe(0);
        expect(yield* Testing.json).toMatchObject({ _tag: "Removed", wasPublic: true });
        expect(yield* Testing.stderr).toEqual([
          "[Note] any release already on npm is untouched; deprecate it there if needed",
        ]);
      }),
  );

  it.effect("Ctrl-C at the confirmation (input ends) exits 130 and deletes nothing", () =>
    Effect.gen(function* () {
      const { applied, repo } = stub();
      expect(yield* run(repo, ["pkg", "rm", "foo"], { terminal: true, cancelled: true })).toBe(130);
      expect(yield* Testing.stdout).toEqual([]);
      expect(applied).toEqual([]);
    }),
  );

  it.effect("--no-input never prompts, even at a terminal", () =>
    Effect.gen(function* () {
      const { applied, repo } = stub();
      expect(yield* run(repo, ["pkg", "rm", "foo", "--no-input"], { terminal: true })).toBe(1);
      expect(yield* stderr).toContain("vpr rk pkg rm foo --no-input --yes");
      expect(applied).toEqual([]);
    }),
  );

  it.effect("of a package that does not exist, fails listing the packages it could remove", () =>
    Effect.gen(function* () {
      const { applied, repo } = stub({
        overrides: {
          planRemove: () =>
            Effect.fail(new RepoError.PackageNotFound({ dir: "/repo/packages/nope" })),
        },
      });
      expect(yield* run(repo, ["pkg", "rm", "nope", "--yes"])).toBe(1);
      expect(yield* stderr).toContain(
        "ERROR\n  packages/nope is not a package in the repo. Available: foo",
      );
      expect(applied).toEqual([]);
    }),
  );

  it.effect("without a name or a terminal, refuses listing the packages it could remove", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, ["pkg", "rm"])).toBe(1);
      expect(yield* stderr).toContain(
        "so pass <name>. Available: foo\n  vpr rk pkg rm <name> --yes",
      );
    }),
  );
});

describe("pkg add", () => {
  const args = ["pkg", "add", "widget", "--template", "pkg-effect"];

  it.effect("without --template and without a terminal, refuses listing the templates", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, ["pkg", "add", "widget"])).toBe(1);
      expect(yield* stderr).toContain(
        "so pass --template. Available: pkg-effect\n  vpr rk pkg add widget --template <template>",
      );
    }),
  );

  it.effect("without --visibility, adds a private package and never asks, even at a terminal", () =>
    Effect.gen(function* () {
      const { applied, repo } = stub();
      // Asking would meet an ended input and exit 130.
      expect(yield* run(repo, [...args, "--json"], { terminal: true, cancelled: true })).toBe(0);
      expect(yield* Testing.json).toMatchObject({ visibility: "private" });
      expect(applied).toEqual([createPlan]);
    }),
  );

  it.effect("an unknown --visibility is a bad command line, under --json too", () =>
    Effect.gen(function* () {
      const { applied, repo } = stub();
      expect(yield* run(repo, [...args, "--visibility", "secret", "--json"])).toBe(1);
      expect(yield* Testing.stdout).toEqual([]);
      expect(yield* stderr).toContain("--visibility");
      expect(applied).toEqual([]);
    }),
  );

  it.effect("an unknown --visibility shows the help and the error, in text mode", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, [...args, "--visibility", "secret"])).toBe(1);
      expect(yield* Testing.stdout).toEqual([]);
      const errors = (yield* Testing.stderr).join("\n");
      expect(errors).toContain("USAGE");
      expect(errors).toContain("--visibility");
    }),
  );

  it.effect("--json at a terminal still asks: Ctrl-C there exits 130 with stdout empty", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(
        yield* run(repo, ["pkg", "add", "widget", "--json"], {
          terminal: true,
          cancelled: true,
        }),
      ).toBe(130);
      expect(yield* Testing.stdout).toEqual([]);
    }),
  );

  it.effect("--json --no-input at a terminal refuses, naming both flags in the command", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(
        yield* run(repo, ["pkg", "add", "widget", "--json", "--no-input"], {
          terminal: true,
        }),
      ).toBe(1);
      expect(yield* stderr).toContain(
        "vpr rk pkg add widget --json --no-input --template <template>",
      );
    }),
  );

  it.effect("reports what it created, as text on stdout", () =>
    Effect.gen(function* () {
      const { applied, repo } = stub();
      expect(yield* run(repo, [...args, "--no-install"])).toBe(0);
      expect(applied).toEqual([createPlan]);
      expect(yield* Testing.stdout).toEqual([
        "[Created] private package @acme/widget at packages/widget from the template -> packages/repokit/templates/pkg-effect",
      ]);
      expect(yield* Testing.stderr).toEqual([
        "[Next] run vp install to relink the repo's packages",
      ]);
    }),
  );

  it.effect("reports what it created, as JSON", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, [...args, "--visibility", "private", "--json"])).toBe(0);
      expect(yield* Testing.json).toEqual({
        dryRun: false,
        changes: [{ _tag: "Write", path: "/repo/packages/widget/package.json" }],
        installed: true,
        packageName: "@acme/widget",
        packagePath: "/repo/packages/widget",
        visibility: "private",
        template: "/repo/packages/repokit/templates/pkg-effect",
      });
    }),
  );
});

describe("pkg add --visibility public", () => {
  const args = [
    "pkg",
    "add",
    "widget",
    "--template",
    "pkg-effect",
    "--visibility",
    "public",
    "--no-install",
  ];

  it.effect("in a repo with no scope and no terminal, refuses naming --public-scope", () =>
    Effect.gen(function* () {
      const { scopes, repo } = stub();
      expect(yield* run(repo, args)).toBe(1);
      expect(yield* stderr).toContain(
        "so pass --public-scope\n  vpr rk pkg add widget --template pkg-effect --visibility public --no-install --public-scope <scope>",
      );
      expect(scopes).toEqual([]);
    }),
  );

  it.effect("--public-scope is decoded, adding the @ when it was left off", () =>
    Effect.gen(function* () {
      const { scopes, repo } = stub();
      expect(yield* run(repo, [...args, "--public-scope", "acme"])).toBe(0);
      expect(scopes).toEqual(["@acme"]);
    }),
  );

  it.effect("in a repo with a scope, asks nothing and leaves it to the repo's", () =>
    Effect.gen(function* () {
      const { scopes, repo } = stub({ publicScope: "@acme" });
      expect(yield* run(repo, args)).toBe(0);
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
      const { applied, installs, repo } = stub({
        publicScope: "@acme",
        overrides: { planMakePublic: () => Effect.succeed(madePublic) },
      });
      expect(yield* run(repo, ["pkg", "make-public", "foo"])).toBe(0);
      expect(yield* Testing.stdout).toEqual(["[Made public] @repo/foo is now @acme/foo"]);
      expect(applied).toEqual([madePublic]);
      expect(installs()).toBe(1);
    }),
  );

  it.effect("reports the rename, as JSON", () =>
    Effect.gen(function* () {
      const { repo } = stub({
        publicScope: "@acme",
        overrides: { planMakePublic: () => Effect.succeed(madePublic) },
      });
      expect(yield* run(repo, ["pkg", "make-public", "foo", "--no-install", "--json"])).toBe(0);
      expect(yield* Testing.json).toEqual({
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
      const { applied, installs, repo } = stub({
        publicScope: "@acme",
        overrides: {
          planMakePublic: () =>
            Effect.fail(new RepoError.RefusedAlreadyPublic({ dir: "/repo/packages/foo" })),
        },
      });
      expect(yield* run(repo, ["pkg", "make-public", "foo"])).toBe(0);
      expect(yield* Testing.stdout).toEqual(["[Already public] packages/foo; nothing to change"]);
      expect(applied).toEqual([]);
      expect(installs()).toBe(0);
    }),
  );

  it.effect("already public, under --json, is its own result", () =>
    Effect.gen(function* () {
      const { repo } = stub({
        publicScope: "@acme",
        overrides: {
          planMakePublic: () =>
            Effect.fail(new RepoError.RefusedAlreadyPublic({ dir: "/repo/packages/foo" })),
        },
      });
      expect(yield* run(repo, ["pkg", "make-public", "foo", "--json"])).toBe(0);
      expect(yield* Testing.json).toEqual({
        _tag: "AlreadyPublic",
        path: "/repo/packages/foo",
      });
    }),
  );

  it.effect("in a repo with no scope, refuses an unknown package before asking for a scope", () =>
    Effect.gen(function* () {
      const { repo } = stub({
        overrides: {
          planMakePublic: () =>
            Effect.fail(new RepoError.PackageNotFound({ dir: "/repo/packages/nope" })),
        },
      });
      expect(yield* run(repo, ["pkg", "make-public", "nope"])).toBe(1);
      expect(yield* stderr).toContain("ERROR\n  packages/nope is not a package in the repo");
    }),
  );

  it.effect("in a repo with no scope and no terminal, refuses naming --public-scope", () =>
    Effect.gen(function* () {
      const { repo } = stub({
        overrides: {
          planMakePublic: ({ scope }) =>
            scope === undefined ? Effect.fail(new RepoError.ScopeUnset()) : Effect.die("unused"),
        },
      });
      expect(yield* run(repo, ["pkg", "make-public", "foo", "--dry-run"])).toBe(1);
      expect(yield* stderr).toContain(
        "so pass --public-scope\n  vpr rk pkg make-public foo --dry-run --public-scope <scope>",
      );
    }),
  );

  it.effect("of a package that does not exist, fails listing the private packages", () =>
    Effect.gen(function* () {
      const { repo } = stub({
        publicScope: "@acme",
        overrides: {
          privatePackages: Effect.succeed(["bar"]),
          planMakePublic: () =>
            Effect.fail(new RepoError.PackageNotFound({ dir: "/repo/packages/nope" })),
        },
      });
      expect(yield* run(repo, ["pkg", "make-public", "nope"])).toBe(1);
      expect(yield* stderr).toContain(
        "ERROR\n  packages/nope is not a package in the repo. Available: bar",
      );
    }),
  );

  it.effect("a missing root manifest is not reported with a package list", () =>
    Effect.gen(function* () {
      const { repo } = stub({
        publicScope: "@acme",
        overrides: {
          planMakePublic: () =>
            Effect.fail(new RepoError.PackageNotFound({ dir: "/repo/package.json" })),
        },
      });
      expect(yield* run(repo, ["pkg", "make-public", "foo"])).toBe(1);
      const errors = yield* stderr;
      expect(errors).toContain("ERROR\n  package.json is not a package in the repo");
      expect(errors).not.toContain("Available");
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
        problem: "package.json is out of sync",
        fixable: true,
      },
    ],
  };

  it.effect("writes what is out of sync, and lists each file on stdout", () =>
    Effect.gen(function* () {
      const { applied, repo } = stub({
        overrides: { planSync: Effect.succeed(outOfSync) },
      });
      expect(yield* run(repo, ["pkg", "sync"])).toBe(0);
      expect(applied).toEqual([outOfSync]);
      expect(yield* Testing.stdout).toEqual(["[Wrote] packages/foo/package.json"]);
    }),
  );

  it.effect("--check fails with each finding, and writes nothing", () =>
    Effect.gen(function* () {
      const { applied, repo } = stub({
        overrides: { planSync: Effect.succeed(outOfSync) },
      });
      expect(yield* run(repo, ["pkg", "sync", "--check"])).toBe(1);
      expect(yield* stderr).toContain(
        "[packages/foo/package.json]: package.json is out of sync (run vpr rk pkg sync)",
      );
      expect(applied).toEqual([]);
    }),
  );

  it.effect(
    "a failure after writing names what it wrote and every problem left in its message",
    () =>
      Effect.gen(function* () {
        const byHand: Plan.Plan = {
          steps: outOfSync.steps,
          findings: [
            {
              path: manifest,
              problem: "needs a decision; do this, or do that",
              fixable: false,
            },
          ],
        };
        const { repo } = stub({ overrides: { planSync: Effect.succeed(byHand) } });
        expect(yield* run(repo, ["pkg", "sync"])).toBe(1);
        expect(yield* Testing.stdout).toEqual([]);
        expect(yield* stderr).toContain(
          [
            "ERROR",
            "  Wrote packages/foo/package.json",
            "  [packages/foo/package.json]: needs a decision; do this, or do that",
            "  pkg sync: 1 problem found",
          ].join("\n"),
        );
      }),
  );

  it.effect("--check --json leaves stdout empty and lists the findings on stderr", () =>
    Effect.gen(function* () {
      const { repo } = stub({ overrides: { planSync: Effect.succeed(outOfSync) } });
      expect(yield* run(repo, ["pkg", "sync", "--check", "--json"])).toBe(1);
      expect(yield* Testing.stdout).toEqual([]);
      const errors = yield* stderr;
      expect(errors).toContain("[packages/foo/package.json]: package.json is out of sync");
      expect(errors).not.toContain("Wrote");
    }),
  );

  it.effect("--check --json on a repo in sync prints the result", () =>
    Effect.gen(function* () {
      const { repo } = stub({
        overrides: { planSync: Effect.succeed({ steps: [], findings: [] }) },
      });
      expect(yield* run(repo, ["pkg", "sync", "--check", "--json"])).toBe(0);
      expect(yield* Testing.json).toMatchObject({
        dryRun: true,
        changes: [],
      });
    }),
  );
});

describe("a group with no command", () => {
  it.effect.each([
    { args: ["pkg"], lists: "make-public" },
    { args: [], lists: "pkg" },
  ])("$args shows its help on stdout and exits 0", ({ args, lists }) =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, args)).toBe(0);
      expect((yield* Testing.stdout).join("\n")).toContain(lists);
    }),
  );

  it.effect("repo is no longer a command", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, ["repo", "pkg", "sync", "--json"])).toBe(1);
      expect(yield* Testing.stdout).toEqual([]);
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
      const { repo } = stub();
      // Asking meets an ended input, so a question interrupts the run (130).
      const code = yield* run(repo, ["pkg", "rm", "foo", flag], {
        terminal: true,
        cancelled: true,
      });
      expect(code).toBe(asks ? 130 : 1);
    }),
  );
});

describe("colour", () => {
  it.effect("styles a Result's text by meaning on a colour terminal", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, ["pkg", "rm", "foo", "--yes"], { colors: true })).toBe(0);
      expect(yield* Testing.stdout).toEqual([
        "[\x1b[1m\x1b[32mRemoved\x1b[39m\x1b[22m] \x1b[36m@repo/foo\x1b[39m at \x1b[36mpackages/foo\x1b[39m",
      ]);
    }),
  );

  it.effect("with colour off, puts no escape code in a Result or its advice", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, ["pkg", "rm", "foo", "--yes", "--no-install"])).toBe(0);
      const output = [...(yield* Testing.stdout), ...(yield* Testing.stderr)].join("\n");
      expect(output).toContain("[Removed]");
      expect(output).toContain("[Next]");
      expect(output).not.toContain("\x1b[");
    }),
  );
});

describe("a command line that doesn't parse", () => {
  it.effect.each([{ extra: [] }, { extra: ["--json"] }])(
    "with $extra exits 1, with its help and errors on stderr and nothing on stdout",
    ({ extra }) =>
      Effect.gen(function* () {
        const { repo } = stub();
        expect(yield* run(repo, ["pkg", "rm", "--bogus", ...extra])).toBe(1);
        expect(yield* Testing.stdout).toEqual([]);
        const errors = yield* stderr;
        expect(errors).toContain("Unrecognized flag: --bogus");
        expect(errors).toContain("USAGE");
      }),
  );
});

describe("a repo that can't be loaded", () => {
  it.effect("under --json prints its message on stderr, with stdout empty", () =>
    Effect.gen(function* () {
      const failing = Layer.effect(
        Repo.Repo,
        Effect.fail(new RepoError.NoRepoRoot({ start: "/nowhere" })),
      );
      expect(yield* runIn(failing, ["pkg", "sync", "--json"])).toBe(1);
      expect(yield* Testing.stdout).toEqual([]);
      expect(yield* stderr).toContain(
        "ERROR\n  Could not find pnpm-workspace.yaml in /nowhere or any parent directory",
      );
    }),
  );
});

describe("an error from code that knows nothing of CliKit", () => {
  /** A layer that fails with `error`, as a library the repo calls might. */
  const failingWith = <E>(error: E) => Layer.effect(Repo.Repo, Effect.fail(error));

  /** A plain error: no exit code, no `userMessage`. */
  class Offline extends Schema.TaggedError<Offline, { readonly brand: unique symbol }>()(
    "Offline",
    { registry: Schema.String, message: Schema.String },
  ) {}

  it.effect("without userMessage exits 1, left to the runtime to report", () =>
    Effect.gen(function* () {
      const offline = failingWith(
        new Offline({ registry: "npm", message: "the registry is offline" }),
      );
      expect(yield* runIn(offline, ["pkg", "sync"])).toBe(1);
      expect(yield* Testing.stdout).toEqual([]);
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

  it.effect.each([{ extra: [] }, { extra: ["--json"] }])(
    "with $extra, prints its userMessage on stderr, not its message",
    ({ extra }) =>
      Effect.gen(function* () {
        expect(yield* runIn(queryFailed, ["pkg", "sync", ...extra])).toBe(1);
        expect(yield* Testing.stdout).toEqual([]);
        const errors = yield* stderr;
        expect(errors).toContain("the package index could not be read");
        expect(errors).not.toContain("SELECT");
      }),
  );
});

describe("paths", () => {
  it.effect("in an error, show relative to the Repo root, and stay absolute outside it", () =>
    Effect.gen(function* () {
      const { repo } = stub({
        overrides: {
          planRemove: () =>
            Effect.fail(
              new RepoError.HasDependents({
                packageName: "@repo/foo",
                dependents: [
                  { path: "/repo/packages/bar/package.json", field: "dependencies" },
                  { path: "/elsewhere/package.json", field: "devDependencies" },
                ],
              }),
            ),
        },
      });
      expect(
        yield* run(repo, ["pkg", "rm", "foo", "--yes", "--json"], { cwd: "/repo/packages" }),
      ).toBe(1);
      expect(yield* Testing.stdout).toEqual([]);
      expect(yield* stderr).toContain(
        "  packages/bar/package.json (dependencies)\n  /elsewhere/package.json (devDependencies)",
      );
    }),
  );

  it.effect("in text, render relative to the Repo root, wherever the run started", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, ["pkg", "rm", "foo", "--dry-run"], { cwd: "/repo/packages" })).toBe(
        0,
      );
      expect(yield* Testing.stdout).toEqual([
        "[Dry run] nothing written. Would:",
        "  remove packages/foo",
      ]);
    }),
  );

  it.effect("under --json, stay absolute wherever the run started", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(
        yield* run(repo, ["pkg", "rm", "foo", "--dry-run", "--json"], {
          cwd: "/repo/packages",
        }),
      ).toBe(0);
      expect(yield* Testing.json).toMatchObject({
        changes: [{ _tag: "Remove", path: "/repo/packages/foo" }],
      });
    }),
  );
});

describe("--help", () => {
  it.effect.each([
    { args: [], example: "vpr rk pkg --help" },
    { args: ["pkg"], example: "vpr rk pkg add --help" },
    {
      args: ["pkg", "add"],
      example: "vpr rk pkg add widget --template pkg-effect --visibility public",
    },
    { args: ["pkg", "make-public"], example: "vpr rk pkg make-public widget" },
    { args: ["pkg", "sync"], example: "vpr rk pkg sync --check" },
    { args: ["pkg", "rm"], example: "vpr rk pkg rm widget --yes" },
  ])("`$args --help` shows an example invocation", ({ args, example }) =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, [...args, "--help"])).toBe(0);
      expect((yield* Testing.stdout).join("\n")).toContain(example);
    }),
  );

  it.effect("commands that install say how to skip it", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      for (const command of ["add", "make-public", "rm"]) {
        const before = (yield* Testing.stdout).length;
        yield* run(repo, ["pkg", command, "--help"]);
        expect((yield* Testing.stdout).slice(before).join("\n")).toContain("--no-install");
      }
    }),
  );

  it.effect("lists only the built-in flags this CLI supports", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      yield* run(repo, ["pkg", "rm", "--help"]);
      const help = (yield* Testing.stdout).join("\n");
      expect(help).toContain("--help");
      expect(help).toContain("--version");
      expect(help).not.toContain("--wizard");
      expect(help).not.toContain("--log-level");
    }),
  );

  it.effect("stays text under --json", () =>
    Effect.gen(function* () {
      const { repo } = stub();
      expect(yield* run(repo, ["pkg", "rm", "--help", "--json"])).toBe(0);
      expect((yield* Testing.stdout).join("\n")).toContain("vpr rk pkg rm widget --yes");
    }),
  );
});
