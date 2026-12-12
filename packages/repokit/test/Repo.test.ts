import { NodeServices } from "@effect/platform-node";
import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, Ref } from "effect";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Findings from "@camocado/clikit/Findings";
import * as DraftDisk from "@camocado/clikit-fs/DraftDisk";
import { ProcessExited } from "@camocado/clikit/CliKitError";
import * as RepoError from "@camocado/repokit/RepoError";
import type { JsonObject } from "@camocado/repokit/Manifest";
import * as Model from "@camocado/repokit/Model";
import * as Plan from "@camocado/repokit/Plan";
import * as Toolchain from "@camocado/repokit/Toolchain";
import * as Repo from "@camocado/repokit/Repo";

/**
 * The service against a real directory, with the toolchain faked: members are
 * every directory the fixture gives a `package.json`, as pnpm would list them
 * for a `packages/*` glob, and installing and formatting record that they ran.
 */

const fixture = Effect.fnUntraced(function* (files: Record<string, JsonObject | string>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "repokit-repo-" });
  const all: Record<string, JsonObject | string> = {
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "package.json": { name: "monorepo", private: true, repokit: { publicScope: "@acme" } },
    ...files,
  };
  for (const [file, contents] of Object.entries(all)) {
    const full = path.join(root, file);
    yield* fs.makeDirectory(path.dirname(full), { recursive: true });
    yield* fs.writeFileString(
      full,
      typeof contents === "string" ? contents : `${JSON.stringify(contents, null, 2)}\n`,
    );
  }
  const memberDirs = Object.keys(all)
    .filter((file) => path.basename(file) === "package.json")
    .map((file) => path.dirname(file));
  return { root, memberDirs };
});

/** One call to the Repo's tools, as the fake toolchain saw it. */
type ToolCall =
  | { readonly tool: "install" }
  | { readonly tool: "format"; readonly files: ReadonlyArray<string> };

/** What the fake toolchain saw: its installs and formats in order, and how often members were listed. */
interface Observed {
  readonly ran: Ref.Ref<ReadonlyArray<ToolCall>>;
  readonly listed: Ref.Ref<number>;
}

const makeObserved = Effect.gen(function* () {
  return {
    ran: yield* Ref.make<ReadonlyArray<ToolCall>>([]),
    listed: yield* Ref.make(0),
  } satisfies Observed;
});

const fakeToolchain = (options: {
  readonly memberDirs: ReadonlyArray<string>;
  readonly observed: Observed;
  readonly formatFails?: boolean;
}) =>
  Layer.succeed(
    Toolchain.Toolchain,
    Toolchain.Toolchain.of({
      listMembers: (root) =>
        Ref.update(options.observed.listed, (count) => count + 1).pipe(
          Effect.as(options.memberDirs.map((dir) => (dir === "." ? root : `${root}/${dir}`))),
        ),
      format: (_root, files) =>
        Ref.update(options.observed.ran, (ran): ReadonlyArray<ToolCall> => [
          ...ran,
          { tool: "format", files },
        ]).pipe(
          Effect.andThen(
            options.formatFails === true
              ? Effect.fail(new ProcessExited({ command: "vp fmt", exitCode: 1 }))
              : Effect.void,
          ),
        ),
      typecheck: () => Effect.succeed({ output: "", exitCode: 0, command: "tsc" }),
      install: () =>
        Ref.update(options.observed.ran, (ran): ReadonlyArray<ToolCall> => [
          ...ran,
          { tool: "install" },
        ]),
    }),
  );

/** Build a fixture and run `use` against a repo rooted there. */
const inRepo = Effect.fnUntraced(function* <A, E, R>(
  files: Record<string, JsonObject | string>,
  use: (repo: Repo.Service, root: string) => Effect.Effect<A, E, R>,
  options: { readonly observed?: Observed; readonly formatFails?: boolean } = {},
) {
  const { root, memberDirs } = yield* fixture(files);
  const observed = options.observed ?? (yield* makeObserved);
  const formatFails = options.formatFails ?? false;
  return yield* Effect.gen(function* () {
    return yield* use(yield* Repo.Repo, root);
  }).pipe(
    Effect.provide(
      Layer.merge(
        Repo.layerAt(root).pipe(
          Layer.provide(fakeToolchain({ memberDirs, observed, formatFails })),
        ),
        DraftDisk.layer,
      ),
    ),
  );
});

/** An existing package as a person names it: its package.json name. */
const ref = (value: string) => Model.PackageRef.make(value);
/** A new package's package.json name, decoded as `pkg add` decodes it. */
const newName = (value: string) => Effect.runSync(Model.decodeNewPackageName(value));

/** The names a list of packages gives back when picked. */
const names = (listed: ReadonlyArray<Model.ListedPackage>) => listed.map((one) => one.packageName);

const read = Effect.fnUntraced(function* (root: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.readFileString(`${root}/${file}`);
});

const exists = Effect.fnUntraced(function* (root: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.exists(`${root}/${file}`);
});

/** Commit what the run's Draft holds, or under a dry run only report it. */
const commit = (options: { readonly dryRun: boolean } = { dryRun: false }) =>
  Effect.flatMap(Draft.Draft, (draft) =>
    draft.commit.pipe(Effect.provideService(DryRun.DryRun, options.dryRun)),
  );

/** Check the Repo and commit what it holds, or under a dry run only report it. */
const checkAndCommit = Effect.fnUntraced(function* (
  repo: Repo.Service,
  options: { readonly dryRun: boolean },
) {
  yield* repo.check.pipe(Effect.provideServiceEffect(Findings.Findings, Findings.make));
  return yield* commit(options);
});

layer(NodeServices.layer)("Repo", (it) => {
  describe("check", () => {
    it.effect(
      "writes nothing until the Draft commits, then formats, and a second check is empty",
      () =>
        Effect.gen(function* () {
          const observed = yield* makeObserved;
          yield* inRepo(
            {
              "packages/foo/package.json": {
                name: "@acme/foo",
                exports: { ".": "./src/index.ts" },
                dependencies: { "@acme/bar": "workspace:*" },
              },
              "packages/bar/package.json": { name: "@acme/bar" },
              "packages/bar/tsconfig.build.json": `{\n  // keep me\n  "extends": "./tsconfig.json",\n  "references": []\n}\n`,
            },
            (repo, root) =>
              Effect.gen(function* () {
                expect(yield* checkAndCommit(repo, { dryRun: true })).toMatchObject({
                  runs: ["vp fmt"],
                });
                expect(yield* exists(root, "packages/foo/tsconfig.build.json")).toBe(false);
                expect(yield* Ref.get(observed.ran)).toEqual([]);

                const committed = yield* checkAndCommit(repo, { dryRun: false });
                const files = committed.changes.flatMap((change) =>
                  "path" in change ? [change.path] : [],
                );
                expect(files).toContain(`${repo.root}/packages/foo/tsconfig.build.json`);
                expect(committed).toMatchObject({ runs: ["vp fmt"], userRuns: [] });
                expect(yield* Ref.get(observed.ran)).toEqual([{ tool: "format", files }]);
                expect(yield* read(root, "packages/foo/tsconfig.build.json")).toContain(
                  '{ "path": "../bar/tsconfig.build.json" }',
                );
                expect(yield* read(root, "packages/bar/tsconfig.build.json")).toContain(
                  "// keep me",
                );
                expect(yield* checkAndCommit(repo, { dryRun: false })).toMatchObject({
                  changes: [],
                  runs: [],
                });
              }),
            { observed },
          );
        }),
    );
  });

  describe("the repo at CliKit's root", () => {
    /** The root `Repo.layer` loads, with `root` as CliKit's `Root`. */
    const loadedAt = Effect.fnUntraced(function* (root: string) {
      const repo = Repo.layer.pipe(
        Layer.provide(fakeToolchain({ memberDirs: [], observed: yield* makeObserved })),
        Layer.provide(Layer.succeed(CliKit.Root, root)),
      );
      return yield* Effect.map(Repo.Repo, ({ root }) => root).pipe(Effect.provide(repo));
    });

    it.effect("loads from a root holding the marker", () =>
      Effect.gen(function* () {
        const { root } = yield* fixture({});
        expect(yield* loadedAt(root)).toBe(yield* (yield* FileSystem.FileSystem).realPath(root));
      }),
    );

    it.effect("fails with NoRepoRoot when the root holds no marker", () =>
      Effect.gen(function* () {
        const { root } = yield* fixture({});
        const outside = (yield* Path.Path).join(root, "packages");
        yield* (yield* FileSystem.FileSystem).makeDirectory(outside, { recursive: true });
        expect(yield* Effect.flip(loadedAt(outside))).toBeInstanceOf(RepoError.NoRepoRoot);
      }),
    );
  });

  describe("reading the repo", () => {
    it.effect("lists its members once, and sees what the run changes, committed or not", () =>
      Effect.gen(function* () {
        const observed = yield* makeObserved;
        yield* inRepo(
          { "packages/foo/package.json": { name: "@repo/foo", private: true } },
          (repo) =>
            Effect.gen(function* () {
              expect(yield* repo.publicScope).toBe("@acme");
              const template = yield* repo.template("pkg-effect");
              const name = newName("@repo/widget");
              yield* repo.planCreate({ template, name, visibility: "private", install: false });
              expect(names(yield* repo.privatePackages)).toEqual(["@repo/foo", "@repo/widget"]);
              yield* commit();
              expect(names(yield* repo.privatePackages)).toEqual(["@repo/foo", "@repo/widget"]);

              yield* repo.planMakePublic({ name: ref("@repo/widget"), install: false });
              expect(names(yield* repo.privatePackages)).toEqual(["@repo/foo"]);
              yield* repo.planRemove({ name: ref("@repo/foo"), install: false });
              expect(names(yield* repo.removablePackages)).toEqual(["@acme/widget"]);
              yield* commit();
              expect(names(yield* repo.removablePackages)).toEqual(["@acme/widget"]);
              expect(yield* Ref.get(observed.listed)).toBe(1);
            }),
          { observed },
        );
      }),
    );
  });

  describe("planMakePublic", () => {
    it.effect("renames in dotfiles and dot-directories, never inside pruned directories", () =>
      inRepo(
        {
          "packages/foo/package.json": { name: "@repo/foo", private: true },
          "packages/app/src/index.ts": 'import * as Foo from "@repo/foo";\n',
          "packages/app/.oxlintrc.json": '{ "uses": "@repo/foo" }\n',
          ".config/settings.json": '{ "uses": "@repo/foo" }\n',
          "node_modules/cache.json": '{ "uses": "@repo/foo" }\n',
          "packages/app/node_modules/x.ts": 'import "@repo/foo";\n',
          "packages/app/dist/index.ts": 'import "@repo/foo";\n',
          ".git/state.json": '{ "uses": "@repo/foo" }\n',
        },
        (repo, root) =>
          Effect.gen(function* () {
            yield* repo.planMakePublic({ name: ref("@repo/foo"), install: false });
            const { changes } = yield* commit({ dryRun: true });
            const written = changes.flatMap((change) =>
              "path" in change ? [change.path.slice(root.length + 1)] : [],
            );
            expect(written).toEqual(
              expect.arrayContaining([
                "packages/app/src/index.ts",
                "packages/app/.oxlintrc.json",
                ".config/settings.json",
              ]),
            );
            for (const pruned of [
              "node_modules/cache.json",
              "packages/app/node_modules/x.ts",
              "packages/app/dist/index.ts",
              ".git/state.json",
            ]) {
              expect(written).not.toContain(pruned);
            }
          }),
      ),
    );
  });

  describe("planCreate and commit", () => {
    it.effect("copies the real template, prunes its install, and writes the renamed copy", () =>
      inRepo({}, (repo, root) =>
        Effect.gen(function* () {
          const template = yield* repo.template("pkg-effect");
          const plan = yield* repo.planCreate({
            template,
            name: newName("@acme/widget"),
            visibility: "public",
            install: false,
          });
          yield* commit();

          expect(plan.packageName).toBe("@acme/widget");
          const manifest = JSON.parse(yield* read(root, "packages/widget/package.json"));
          expect(manifest.name).toBe("@acme/widget");
          expect(manifest.publishConfig.exports["."]).toBe("./dist/index.js");
          expect(manifest.engines).toEqual({ node: ">=26" });
          expect(yield* exists(root, "packages/widget/node_modules")).toBe(false);
          expect(yield* exists(root, "packages/widget/tsconfig.build.json")).toBe(true);
          expect(yield* read(root, "packages/widget/test/Greeter.test.ts")).toContain(
            'from "@acme/widget"',
          );
          // The template's name is repointed wherever it appears, service ids included.
          expect(yield* read(root, "packages/widget/src/Greeter.ts")).toContain(
            '"@acme/widget/Greeter"',
          );
        }),
      ),
    );

    it.effect("refuses a directory that exists but is not a member", () =>
      Effect.gen(function* () {
        const error = yield* inRepo({ "packages/widget/notes.txt": "" }, (repo) =>
          Effect.gen(function* () {
            const template = yield* repo.template("pkg-effect");
            return yield* Effect.flip(
              repo.planCreate({
                template,
                name: newName("@repo/widget"),
                visibility: "private",
                install: false,
              }),
            );
          }),
        );
        expect(error).toMatchObject({ _tag: "AlreadyExists" });
      }),
    );

    it.effect("refuses a taken directory without listing the Repo's members", () =>
      Effect.gen(function* () {
        const observed = yield* makeObserved;
        const error = yield* inRepo(
          { "packages/widget/notes.txt": "" },
          (repo) =>
            Effect.gen(function* () {
              const template = yield* repo.template("pkg-effect");
              const name = newName("@repo/widget");
              return yield* Effect.flip(
                repo.planCreate({ template, name, visibility: "private", install: false }),
              );
            }),
          { observed },
        );
        expect(error).toMatchObject({ _tag: "AlreadyExists" });
        expect(yield* Ref.get(observed.listed)).toBe(0);
      }),
    );

    it.effect("refuses an unknown template, listing the ones there are", () =>
      Effect.gen(function* () {
        const error = yield* inRepo({}, (repo) => Effect.flip(repo.template("nope")));
        expect(error).toMatchObject({ _tag: "UnknownTemplate", template: "nope" });
        if (error._tag === "UnknownTemplate") {
          expect(error.available).toContain("pkg-effect");
        }
      }),
    );
  });

  describe("the tools after a commit", () => {
    /** A new package, as `pkg add` plans it. */
    const planWidget = Effect.fnUntraced(function* (
      repo: Repo.Service,
      options: { readonly install: boolean },
    ) {
      const template = yield* repo.template("pkg-effect");
      const name = newName("@repo/widget");
      yield* repo.planCreate({ template, name, visibility: "private", ...options });
    });

    it.effect("install before they format each file the plan wrote", () =>
      Effect.gen(function* () {
        const observed = yield* makeObserved;
        yield* inRepo(
          {},
          (repo) =>
            Effect.gen(function* () {
              yield* planWidget(repo, { install: true });
              const committed = yield* commit();
              expect(committed).toMatchObject({ runs: ["vp install", "vp fmt"], userRuns: [] });
              const files = committed.changes.flatMap((change) =>
                change._tag === "Create" || change._tag === "Update" ? [change.path] : [],
              );
              expect(files.length).toBeGreaterThan(0);
              expect(yield* Ref.get(observed.ran)).toEqual([
                { tool: "install" },
                { tool: "format", files },
              ]);
            }),
          { observed },
        );
      }),
    );

    it.effect("without the install, are both left to the user, and the files are written", () =>
      Effect.gen(function* () {
        const observed = yield* makeObserved;
        yield* inRepo(
          {},
          (repo, root) =>
            Effect.gen(function* () {
              yield* planWidget(repo, { install: false });
              expect(yield* commit()).toMatchObject({
                runs: [],
                userRuns: ["vp install", "vp fmt"],
              });
              expect(yield* exists(root, "packages/widget/package.json")).toBe(true);
              expect(yield* Ref.get(observed.ran)).toEqual([]);
            }),
          { observed },
        );
      }),
    );

    it.effect("a format failure after the install fails, and leaves what it copied and wrote", () =>
      inRepo(
        {},
        (repo, root) =>
          Effect.gen(function* () {
            yield* planWidget(repo, { install: true });
            expect(yield* Effect.flip(commit())).toMatchObject({ _tag: "ProcessExited" });
            expect(yield* exists(root, "packages/widget/src/index.ts")).toBe(true);
            expect(yield* read(root, "packages/widget/package.json")).toContain("@repo/widget");
          }),
        { formatFails: true },
      ),
    );

    it.effect("never format when the plan wrote nothing", () =>
      inRepo({ "packages/app/package.json": { name: "@repo/app", private: true } }, (repo) =>
        Effect.gen(function* () {
          yield* repo.planRemove({ name: ref("@repo/app"), install: true });
          expect(yield* commit({ dryRun: true })).toMatchObject({
            runs: ["vp install"],
            userRuns: [],
          });
          yield* repo.planRemove({ name: ref("@repo/app"), install: false });
          expect(yield* commit({ dryRun: true })).toMatchObject({
            runs: [],
            userRuns: ["vp install"],
          });
        }),
      ),
    );

    it.effect("are none when a dependency is already as asked", () =>
      inRepo(
        {
          "packages/a/package.json": { name: "@repo/a", private: true },
          "packages/b/package.json": {
            name: "@repo/b",
            private: true,
            dependencies: { "@repo/a": "workspace:*" },
          },
        },
        (repo) =>
          Effect.gen(function* () {
            yield* repo.planAddDependency({
              target: ref("@repo/b"),
              dependency: ref("@repo/a"),
              field: "dependencies",
              install: true,
            });
            yield* repo.planRemoveDependency({
              target: ref("@repo/a"),
              dependency: ref("@repo/b"),
              install: false,
            });
            expect(yield* commit()).toEqual({
              dryRun: false,
              changes: [],
              runs: [],
              userRuns: [],
            });
          }),
      ),
    );
  });

  describe("commit", () => {
    it.effect("removes a copied directory again when a later step fails", () =>
      Effect.gen(function* () {
        const observed = yield* makeObserved;
        yield* inRepo(
          { "seed/package.json": { name: "seed" } },
          (repo, root) =>
            Effect.gen(function* () {
              const failure = yield* Effect.flip(
                repo.commit(
                  {
                    relinks: true,
                    steps: [
                      Plan.Step.Copy({ from: `${root}/seed`, to: `${root}/packages/copy` }),
                      // A file where a directory is needed, so the write cannot succeed.
                      Plan.Step.Create({ path: `${root}/seed/package.json/x`, contents: "" }),
                    ],
                  },
                  { install: true },
                ),
              );
              expect(failure._tag).toBe("FileSystemFailed");
              expect(yield* exists(root, "packages/copy")).toBe(false);
              expect(yield* Ref.get(observed.ran)).toEqual([]);
            }),
          { observed },
        );
      }),
    );
  });

  describe("planRemove and commit", () => {
    it.effect("deletes a package nothing depends on", () =>
      inRepo({ "packages/app/package.json": { name: "@repo/app", private: true } }, (repo, root) =>
        Effect.gen(function* () {
          yield* repo.planRemove({ name: ref("@repo/app"), install: false });
          yield* commit();
          expect(yield* exists(root, "packages/app")).toBe(false);
        }),
      ),
    );
  });

  describe("planAddDependency, planRemoveDependency and commit", () => {
    it.effect("writes the entry and the reference, then takes both out again", () =>
      inRepo(
        {
          "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - packages/*\n",
          "packages/a/package.json": { name: "@acme/a" },
          "packages/b/package.json": { name: "@acme/b" },
          "apps/web/package.json": { name: "@repo/web", private: true },
        },
        (repo, root) =>
          Effect.gen(function* () {
            expect(names(yield* repo.dependencyTargets)).toEqual([
              "@acme/a",
              "@acme/b",
              "@repo/web",
            ]);
            expect(
              names(
                yield* repo.addableDependencies({ target: ref("@acme/a"), field: "dependencies" }),
              ),
            ).toEqual(["@acme/b"]);

            yield* repo.planAddDependency({
              target: ref("@acme/a"),
              dependency: ref("@acme/b"),
              field: "dependencies",
              install: false,
            });
            yield* commit();
            expect(JSON.parse(yield* read(root, "packages/a/package.json")).dependencies).toEqual({
              "@acme/b": "workspace:*",
            });
            expect(yield* read(root, "packages/a/tsconfig.build.json")).toContain(
              "../b/tsconfig.build.json",
            );
            expect(names(yield* repo.removableDependencies({ target: ref("@acme/a") }))).toEqual([
              "@acme/b",
            ]);

            yield* repo.planRemoveDependency({
              target: ref("@acme/a"),
              dependency: ref("@acme/b"),
              install: false,
            });
            yield* commit();
            expect(JSON.parse(yield* read(root, "packages/a/package.json"))).not.toHaveProperty(
              "dependencies",
            );
            expect(yield* read(root, "packages/a/tsconfig.build.json")).not.toContain(
              "../b/tsconfig.build.json",
            );
          }),
      ),
    );
  });

  describe("the names dep add and dep rm offer", () => {
    const files = {
      "pnpm-workspace.yaml":
        "packages:\n  - apps/*\n  - packages/*\n  - packages/repokit/templates/*\n",
      "packages/a/package.json": {
        name: "@repo/a",
        private: true,
        devDependencies: { "@repo/b": "workspace:*", zod: "^4.0.0" },
      },
      "packages/b/package.json": { name: "@repo/b", private: true },
      "packages/c/package.json": { name: "@repo/c", private: true },
      "apps/web/package.json": {
        name: "@repo/web",
        private: true,
        dependencies: { "@repo/gone": "workspace:*" },
      },
      "packages/repokit/package.json": { name: "@camocado/repokit" },
      "packages/repokit/templates/pkg-effect/package.json": { name: "@repo/pkg-effect" },
    };

    it.effect("targets are the packages in apps/ and packages/; never a template or the root", () =>
      inRepo(files, (repo) =>
        Effect.gen(function* () {
          expect(names(yield* repo.dependencyTargets)).toEqual([
            "@camocado/repokit",
            "@repo/a",
            "@repo/b",
            "@repo/c",
            "@repo/web",
          ]);
        }),
      ),
    );

    it.effect("dep add offers packages/ but the target and what is already in the field", () =>
      inRepo(files, (repo) =>
        Effect.gen(function* () {
          const offered = (target: string, field: Plan.AddableField) =>
            repo.addableDependencies({ target: ref(target), field });
          expect(names(yield* offered("@repo/a", "devDependencies"))).toEqual([
            "@camocado/repokit",
            "@repo/c",
          ]);
          expect(names(yield* offered("@repo/a", "dependencies"))).toEqual([
            "@camocado/repokit",
            "@repo/b",
            "@repo/c",
          ]);
        }),
      ),
    );

    it.effect("dep rm offers the target's Repo dependencies, those no package has included", () =>
      inRepo(files, (repo, root) =>
        Effect.gen(function* () {
          expect(yield* repo.removableDependencies({ target: ref("@repo/a") })).toEqual([
            { packageName: "@repo/b", packagePath: `${root}/packages/b` },
          ]);
          // No package has it, so there is nowhere to show beside it.
          expect(yield* repo.removableDependencies({ target: ref("@repo/web") })).toEqual([
            { packageName: "@repo/gone", packagePath: undefined },
          ]);
        }),
      ),
    );

    it.effect("an unknown target fails before anything is offered", () =>
      inRepo(files, (repo) =>
        Effect.gen(function* () {
          const failed = yield* Effect.flip(
            repo.removableDependencies({ target: ref("@repo/pkg-effect") }),
          );
          expect(failed).toMatchObject({ _tag: "UnknownPackage", packageName: "@repo/pkg-effect" });
        }),
      ),
    );
  });

  describe("removablePackages and privatePackages", () => {
    it.effect("offer packages/<name> members; rm offers every one", () =>
      Effect.gen(function* () {
        const [removable, publishable] = yield* inRepo(
          {
            "package.json": {
              name: "monorepo",
              private: true,
              repokit: { protectedPackages: ["clikit", "repokit"] },
            },
            "packages/repokit/package.json": { name: "@camocado/repokit", private: true },
            "packages/clikit/package.json": { name: "@camocado/clikit", private: true },
            "packages/b/package.json": { name: "@repo/b", private: true },
            "packages/a/package.json": { name: "@acme/a" },
          },
          (repo) => Effect.all([repo.removablePackages, repo.privatePackages]),
        );
        expect(names(removable)).toEqual([
          "@acme/a",
          "@camocado/clikit",
          "@camocado/repokit",
          "@repo/b",
        ]);
        expect(names(publishable)).toEqual(["@camocado/clikit", "@camocado/repokit", "@repo/b"]);
      }),
    );
  });
});
