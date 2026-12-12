/**
 * The Repo the CLI is working in.
 *
 * Every operation is decided before anything is written. `check` holds its
 * changes in the Draft, for its command to commit. The `plan*` methods read the
 * Repo and return what they would do, and `commit` carries a plan out; commands
 * decide in between whether to confirm, print the plan instead, or allow the
 * install.
 *
 * @since 1.0.0
 */
import {
  Context,
  Duration,
  Effect,
  FileSystem,
  Layer,
  Path,
  PathFilter,
  type PlatformError,
  Schema,
} from "effect";
import * as CliKit from "@camocado/clikit/CliKit";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
import type * as Findings from "@camocado/clikit/Findings";
import { decodeText } from "./Manifest.ts";
import * as Rename from "./internal/rename.ts";
import { BUILD_CONFIG } from "./internal/build-config.ts";
import type * as Model from "./Model.ts";
import * as RepoError from "./RepoError.ts";
import * as Plan from "./Plan.ts";
import * as Snapshot from "./Snapshot.ts";
import * as Toolchain from "./Toolchain.ts";
import * as Settings from "./Settings.ts";
import { fileSystemFailed } from "./internal/file-system.ts";
import * as DocExamples from "./internal/doc-examples.ts";
import * as Packages from "./internal/packages.ts";
import * as RepoDependencies from "./internal/repo-dependencies.ts";
import * as SettingsBlock from "./internal/settings-block.ts";

/**
 * Failures reading the Repo from disk.
 *
 * @category errors
 * @since 1.0.0
 */
export type LoadError =
  | RepoError.FileSystemFailed
  | RepoError.InvalidManifest
  | CliKitError.ProcessFailed
  | RepoError.UnexpectedOutput;

/**
 * Failures finding a package named on one side of a Repo dependency.
 *
 * @category errors
 * @since 1.0.0
 */
export type LookupError = RepoError.UnknownPackage | RepoError.AppAsDependency;

/**
 * The shape of the `Repo` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Absolute path of the repo root, with symlinks resolved. */
  readonly root: string;
  /** Template names `pkg add` offers. */
  readonly templates: Effect.Effect<ReadonlyArray<string>, RepoError.FileSystemFailed>;
  /** The template `pkg add` copies for `name`, read from disk. */
  readonly template: (
    name: string,
  ) => Effect.Effect<Snapshot.Template, RepoError.UnknownTemplate | RepoError.FileSystemFailed>;
  /** The Repo's public scope, when one is set. */
  readonly publicScope: Effect.Effect<Settings.Scope | undefined, LoadError>;
  /** Private `packages/<name>` members `pkg make-public` may convert. */
  readonly privatePackages: Effect.Effect<ReadonlyArray<Model.ListedPackage>, LoadError>;
  /** `packages/<name>` members `pkg rm` may delete. */
  readonly removablePackages: Effect.Effect<ReadonlyArray<Model.ListedPackage>, LoadError>;
  /** The packages `dep add` and `dep rm` may change: those in `apps/` and `packages/`. */
  readonly dependencyTargets: Effect.Effect<ReadonlyArray<Model.ListedPackage>, LoadError>;
  /** What `dep add` offers as a dependency of `target` in `field`, by name. */
  readonly addableDependencies: (input: {
    readonly target: Model.PackageRef;
    readonly field: Plan.AddableField;
  }) => Effect.Effect<ReadonlyArray<Model.ListedPackage>, LoadError | LookupError>;
  /** The Repo dependencies `dep rm` offers to remove from `target`, by name. */
  readonly removableDependencies: (input: {
    readonly target: Model.PackageRef;
  }) => Effect.Effect<ReadonlyArray<Model.ListedPackage>, LoadError | LookupError>;
  /** `Plan.addDependency` over the Repo as it is now. */
  readonly planAddDependency: (
    input: Omit<Plan.AddDependencyInput, "snapshot">,
  ) => Effect.Effect<
    Plan.AddDependencyPlan,
    LoadError | Effect.Error<ReturnType<typeof Plan.addDependency>>
  >;
  /** `Plan.removeDependency` over the Repo as it is now. */
  readonly planRemoveDependency: (
    input: Omit<Plan.RemoveDependencyInput, "snapshot">,
  ) => Effect.Effect<
    Plan.RemoveDependencyPlan,
    LoadError | Effect.Error<ReturnType<typeof Plan.removeDependency>>
  >;
  /**
   * `Plan.check` over the Repo as it is now, with `vp fmt` queued to run on
   * what it wrote to the Draft once that is committed.
   */
  readonly check: Effect.Effect<
    void,
    LoadError | PlatformError.PlatformError,
    Draft.Draft | Findings.Findings
  >;
  /** `Plan.create` over the Repo as it is now, refusing a directory already on disk. */
  readonly planCreate: (
    input: Omit<Plan.CreateInput, "snapshot">,
  ) => Effect.Effect<Plan.CreatePlan, LoadError | Effect.Error<ReturnType<typeof Plan.create>>>;
  /** `Plan.makePublic` over the Repo and its source files as they are now. */
  readonly planMakePublic: (
    input: Omit<Plan.MakePublicInput, "snapshot" | "sources">,
  ) => Effect.Effect<
    Plan.MakePublicPlan,
    LoadError | Effect.Error<ReturnType<typeof Plan.makePublic>>
  >;
  /** `Plan.remove` over the Repo as it is now. */
  readonly planRemove: (
    name: Model.PackageRef,
  ) => Effect.Effect<Plan.RemovePlan, LoadError | Effect.Error<ReturnType<typeof Plan.remove>>>;
  /**
   * Typecheck the `ts` examples in the doc comments of every package's
   * `src/` with `compiler`, each as a file in its own package, with the package's
   * `tsconfig.json` and repokit's `tsconfig.examples.json` fragment. Writes
   * nothing that outlives the check.
   */
  readonly checkExamples: (options: {
    /** The Repo's tsc-compatible compiler, such as `["effect-tsgo", "tsrs"]`. */
    readonly compiler: Toolchain.Compiler;
  }) => Effect.Effect<ExamplesChecked, LoadError | RepoError.CompilerFailed>;
  /**
   * Carry out a plan's steps in order, then run the tools `Plan.toolRuns`
   * names for it, in its order.
   *
   * A directory a copy created is removed again if a later step fails, so a
   * failed `pkg add` leaves nothing behind. Once the steps are done nothing is
   * undone: a failed install or format fails the commit and keeps what it wrote.
   */
  readonly commit: (
    plan: Plan.Plan,
    options: {
      /** Whether a plan that `relinks` may install; `false` under `--no-install`. */
      readonly install: boolean;
    },
  ) => Effect.Effect<Committed, RepoError.FileSystemFailed | CliKitError.ProcessFailed>;
}

/**
 * A package whose `src/` has examples in its doc comments, with how many.
 *
 * @category schemas
 * @since 1.0.0
 */
export const PackageExamples = Schema.Struct({
  packageName: Schema.String,
  /** Absolute. */
  packagePath: Schema.String,
  examples: Schema.Int,
});
/**
 * A package whose `src/` has examples in its doc comments, with how many.
 *
 * @category models
 * @since 1.0.0
 */
export interface PackageExamples extends Schema.Schema.Type<typeof PackageExamples> {}

/**
 * What `checkExamples` found: each package with examples, and every error in
 * them, in file and line order. No errors means every example typechecks.
 *
 * @category models
 * @since 1.0.0
 */
export interface ExamplesChecked {
  readonly packages: ReadonlyArray<PackageExamples>;
  readonly failures: ReadonlyArray<RepoError.ExampleFailure>;
}

/** The directory `checkExamples` writes a package's examples into, inside it. */
const EXAMPLES_DIR_PREFIX = ".rk-docs-";

/**
 * What a commit wrote, the tools it ran after, and the ones that are the
 * operator's to run, as `Plan.toolRuns` decided them.
 *
 * @category models
 * @since 1.0.0
 */
export interface Committed extends Plan.ToolRuns {
  /** The absolute paths the plan wrote. */
  readonly written: ReadonlyArray<string>;
}

/**
 * The Repo the CLI is working in.
 *
 * **Example** (Adding a package)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as Model from "@camocado/repokit/Model"
 * import * as Repo from "@camocado/repokit/Repo"
 *
 * const add = Effect.gen(function* () {
 *   const repo = yield* Repo.Repo
 *   const template = yield* repo.template("pkg-effect")
 *   const name = yield* Model.decodeNewPackageName("widget")
 *   const plan = yield* repo.planCreate({ template, name, visibility: "private" })
 *   const committed = yield* repo.commit(plan, { install: true })
 *   return committed.written
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Repo extends Context.Service<Repo, Service>()("@camocado/repokit/Repo") {}

/**
 * Builds the `Repo` service for `given`, which must already be the Repo root.
 *
 * **Details**
 *
 * Every path inside is absolute under the root's real path. pnpm reports real
 * paths, and on macOS `/tmp` is a symlink to `/private/tmp`, so a root reached
 * through a symlink is resolved once, here.
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = Effect.fnUntraced(function* (given: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const toolchain = yield* Toolchain.Toolchain;
  const root = yield* fs.realPath(given).pipe(fileSystemFailed("resolve", given));

  /** Planners take the same platform path service the disk work uses. */
  const withPath = Effect.provideService(Path.Path, path);

  /** Fragments and templates ship inside the CLI package, wherever it runs from. */
  const fragmentsDir = path.resolve(import.meta.dirname, "../fragments");
  const templatesDir = path.resolve(import.meta.dirname, "../templates");

  const readManifest = Effect.fnUntraced(function* (file: string) {
    const text = yield* fs.readFileString(file).pipe(fileSystemFailed("read", file));
    return yield* decodeText(text, file);
  });

  const readIfExists = Effect.fnUntraced(function* (file: string) {
    return (yield* fs.exists(file).pipe(fileSystemFailed("stat", file)))
      ? yield* fs.readFileString(file).pipe(fileSystemFailed("read", file))
      : undefined;
  });

  const readSnapshot = Effect.fn("Repo.readSnapshot")(function* () {
    const templates = yield* fs
      .realPath(templatesDir)
      .pipe(fileSystemFailed("resolve", templatesDir));

    const members: Array<Snapshot.Member> = [];
    for (const dir of yield* toolchain.listMembers(root)) {
      members.push({
        dir,
        kind:
          dir === root
            ? "root"
            : path.relative(templates, dir).startsWith("..")
              ? "package"
              : "template",
        ...(yield* readManifest(path.join(dir, "package.json"))),
        buildConfig: yield* readIfExists(path.join(dir, BUILD_CONFIG)),
      });
    }

    const buildConfigFragment = path.join(fragmentsDir, BUILD_CONFIG);
    const snapshot: Snapshot.Snapshot = {
      root,
      members,
      fragments: {
        buildConfig: yield* fs
          .readFileString(buildConfigFragment)
          .pipe(fileSystemFailed("read", buildConfigFragment)),
        manifest: (yield* readManifest(path.join(fragmentsDir, "package.public.json"))).json,
      },
    };
    return snapshot;
  });

  /** `{a,b}`: one glob segment matching any of `names`; a single name as itself, which braces don't expand. */
  const anyOf = (names: Iterable<string>) => {
    const all = [...names];
    return all.length === 1 ? (all[0] ?? "") : `{${all.join(",")}}`;
  };

  /**
   * The text of each file under `dir` with one of `extensions`, keyed by its
   * `/`-separated path. Directories named in `prune` are never read.
   */
  const collect = Effect.fnUntraced(function* (
    dir: string,
    prune: ReadonlySet<string>,
    extensions: ReadonlyArray<string>,
  ) {
    const matching = yield* fs
      .glob(
        PathFilter.select(
          [
            `**/*.${anyOf(extensions.map((extension) => extension.slice(1)))}`,
            `!**/${anyOf(prune)}`,
          ],
          { dot: true },
        ),
        { root: dir },
      )
      .pipe(fileSystemFailed("read", dir));
    const files = new Map<string, string>();
    for (const file of matching) {
      const full = path.join(dir, file);
      files.set(file, yield* fs.readFileString(full).pipe(fileSystemFailed("read", full)));
    }
    return files;
  });

  /** Every source file and manifest a repo-wide rename could touch. */
  const readSources = Effect.fn("Repo.readSources")(function* () {
    const files = yield* collect(root, Rename.REPO_PRUNE, Rename.REPO_EXTENSIONS);
    const sources: Snapshot.Sources = new Map(
      [...files].map(([file, contents]) => [path.join(root, file), contents]),
    );
    return sources;
  });

  /**
   * The snapshot and sources are read once and kept until `apply` writes, so
   * one command plans from one view of the repo and runs `pnpm ls` once.
   */
  const [load, forgetSnapshot] = yield* Effect.cachedInvalidateWithTTL(
    readSnapshot(),
    Duration.infinity,
  );
  const [loadSources, forgetSources] = yield* Effect.cachedInvalidateWithTTL(
    readSources(),
    Duration.infinity,
  );
  const forget = Effect.andThen(forgetSnapshot, forgetSources);

  /**
   * Every template directory that looks like a package. Read from disk so
   * adding a directory is all it takes to offer a new choice.
   */
  const templates = Effect.gen(function* () {
    const entries = yield* fs
      .readDirectory(templatesDir)
      .pipe(fileSystemFailed("read", templatesDir));
    const found: Array<string> = [];
    for (const entry of [...entries].sort()) {
      const manifest = path.join(templatesDir, entry, "package.json");
      if (yield* fs.exists(manifest).pipe(fileSystemFailed("stat", manifest))) {
        found.push(entry);
      }
    }
    return found;
  });

  const template = Effect.fn("Repo.template")(function* (name: string) {
    const available = yield* templates;
    if (!available.includes(name)) {
      return yield* new RepoError.UnknownTemplate({ template: name, available });
    }
    const dir = path.join(templatesDir, name);
    const files = yield* collect(dir, Rename.TEMPLATE_PRUNE, Rename.TEMPLATE_EXTENSIONS);
    // The pruned directories themselves, but nothing inside them: `x/**` would include `x`.
    const pruned = yield* fs
      .glob(
        PathFilter.select(
          [`**/${anyOf(Rename.TEMPLATE_PRUNE)}`, `!**/${anyOf(Rename.TEMPLATE_PRUNE)}/**/*`],
          { dot: true },
        ),
        { root: dir },
      )
      .pipe(fileSystemFailed("read", dir));
    return { name, dir, files, pruned } satisfies Snapshot.Template;
  });

  // Read afresh: the Draft's commit, unlike `commit`, doesn't forget what was loaded.
  const check = Effect.gen(function* () {
    const written = yield* Plan.check(yield* readSnapshot()).pipe(withPath);
    if (written.length > 0) {
      const draft = yield* Draft.Draft;
      yield* draft.afterCommitAction("vp fmt", toolchain.format(root, written));
    }
  }).pipe(Effect.withSpan("Repo.check"));

  const planCreateIn = Effect.fn("Repo.planCreate")(function* (
    input: Omit<Plan.CreateInput, "snapshot">,
  ) {
    // A directory that is not a package in the repo still blocks the copy.
    const target = path.join(root, Packages.PACKAGES_DIR, input.name.name);
    if (yield* fs.exists(target).pipe(fileSystemFailed("stat", target))) {
      return yield* new RepoError.AlreadyExists({ dir: target });
    }
    return yield* Plan.create({ ...input, snapshot: yield* load }).pipe(withPath);
  });

  const planMakePublicIn = Effect.fn("Repo.planMakePublic")(function* (
    input: Omit<Plan.MakePublicInput, "snapshot" | "sources">,
  ) {
    const snapshot = yield* load;
    return yield* Plan.makePublic({ ...input, snapshot, sources: yield* loadSources }).pipe(
      withPath,
    );
  });

  const planRemoveIn = Effect.fn("Repo.planRemove")(function* (name: Model.PackageRef) {
    return yield* Plan.remove({ snapshot: yield* load, name }).pipe(withPath);
  });

  const addableDependenciesIn = Effect.fn("Repo.addableDependencies")(function* (input: {
    readonly target: Model.PackageRef;
    readonly field: Plan.AddableField;
  }) {
    return yield* RepoDependencies.addChoices({ ...input, snapshot: yield* load, path });
  });

  const removableDependenciesIn = Effect.fn("Repo.removableDependencies")(function* (input: {
    readonly target: Model.PackageRef;
  }) {
    return yield* RepoDependencies.removeChoices({ ...input, snapshot: yield* load, path });
  });

  const planAddDependencyIn = Effect.fn("Repo.planAddDependency")(function* (
    input: Omit<Plan.AddDependencyInput, "snapshot">,
  ) {
    return yield* Plan.addDependency({ ...input, snapshot: yield* load }).pipe(withPath);
  });

  const planRemoveDependencyIn = Effect.fn("Repo.planRemoveDependency")(function* (
    input: Omit<Plan.RemoveDependencyInput, "snapshot">,
  ) {
    return yield* Plan.removeDependency({ ...input, snapshot: yield* load }).pipe(withPath);
  });

  const examplesFragment = path.join(fragmentsDir, "tsconfig.examples.json");

  /** The examples in one package's `src/`, checked; none when it has no `src/` or `tsconfig.json`. */
  const checkPackageExamples = Effect.fn("Repo.checkPackageExamples")(function* (
    dir: string,
    compiler: Toolchain.Compiler,
  ) {
    const src = path.join(dir, "src");
    const config = path.join(dir, "tsconfig.json");
    const checkable =
      (yield* fs.exists(src).pipe(fileSystemFailed("stat", src))) &&
      (yield* fs.exists(config).pipe(fileSystemFailed("stat", config)));
    if (!checkable) {
      return { examples: 0, failures: [] };
    }
    // A run killed outright never removed its directory: this one does.
    for (const entry of yield* fs.readDirectory(dir).pipe(fileSystemFailed("read", dir))) {
      if (entry.startsWith(EXAMPLES_DIR_PREFIX)) {
        const left = path.join(dir, entry);
        yield* fs
          .remove(left, { recursive: true, force: true })
          .pipe(fileSystemFailed("remove", left));
      }
    }
    const sources = yield* collect(src, new Set(["node_modules"]), [".ts"]);
    const examples = [...sources].flatMap(([file, text]) =>
      DocExamples.examplesIn(text).map((example): DocExamples.Written => ({
        source: path.join(src, file),
        example,
      })),
    );
    if (examples.length === 0) {
      return { examples: 0, failures: [] };
    }
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const tmp = yield* fs
          .makeTempDirectoryScoped({ directory: dir, prefix: EXAMPLES_DIR_PREFIX })
          .pipe(fileSystemFailed("write", dir));
        const written = new Map<string, DocExamples.Written>();
        for (const [index, one] of examples.entries()) {
          const file = path.join(tmp, `example-${index + 1}.ts`);
          yield* fs.writeFileString(file, one.example.code).pipe(fileSystemFailed("write", file));
          written.set(file, one);
        }
        const project = path.join(tmp, "tsconfig.json");
        const tsconfig = { extends: [config, examplesFragment], include: ["example-*.ts"] };
        yield* fs
          .writeFileString(project, JSON.stringify(tsconfig, null, 2))
          .pipe(fileSystemFailed("write", project));
        const { output, exitCode } = yield* toolchain.typecheck({ root, project, compiler });
        const failures = DocExamples.failuresIn({
          output,
          resolve: (file) => path.resolve(root, file),
          written,
          config,
        });
        // A failed run that reported nothing we can read is a failure of the tool.
        if (exitCode !== 0 && failures.length === 0) {
          return yield* new RepoError.CompilerFailed({ compiler: compiler.join(" "), exitCode });
        }
        return { examples: examples.length, failures };
      }),
    );
  });

  const checkExamples = Effect.fn("Repo.checkExamples")(function* (options: {
    readonly compiler: Toolchain.Compiler;
  }) {
    const snapshot = yield* load;
    const checked = yield* Effect.forEach(
      snapshot.members,
      (member) =>
        Effect.map(checkPackageExamples(member.dir, options.compiler), (result) => ({
          member,
          ...result,
        })),
      { concurrency: 4 },
    );
    const withExamples = checked.filter((one) => one.examples > 0);
    return {
      packages: withExamples.map(({ member, examples }) => ({
        packageName: member.manifest.name ?? path.relative(root, member.dir),
        packagePath: member.dir,
        examples,
      })),
      failures: withExamples
        .flatMap((one) => one.failures)
        // By code point, not locale, so the order is the same on every machine.
        .sort(
          (a, b) =>
            (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) ||
            a.line - b.line ||
            a.column - b.column,
        ),
    } satisfies ExamplesChecked;
  });

  const commit = Effect.fn("Repo.commit")(function* (
    plan: Plan.Plan,
    options: { readonly install: boolean },
  ) {
    const copied: Array<string> = [];
    const writeFile = (path: string, contents: string) =>
      fs.writeFileString(path, contents).pipe(fileSystemFailed("write", path));
    const run = Effect.forEach(
      plan.steps,
      Plan.Step.$match({
        Copy: ({ from, to }) => {
          copied.push(to);
          return fs.copy(from, to).pipe(fileSystemFailed("copy", from));
        },
        Remove: (step) =>
          fs
            .remove(step.path, { recursive: true, force: true })
            .pipe(fileSystemFailed("remove", step.path)),
        Create: (step) => writeFile(step.path, step.contents),
        Update: (step) => writeFile(step.path, step.contents),
      }),
      { discard: true },
    );
    const rollback = Effect.forEach(
      copied,
      (dir) => fs.remove(dir, { recursive: true, force: true }).pipe(Effect.ignore),
      { discard: true },
    );

    const written = Plan.written(plan.steps);
    // Whatever happened, the disk may have changed: the next read starts fresh.
    yield* run.pipe(
      Effect.onError(() => rollback),
      Effect.ensuring(forget),
    );
    const tools = Plan.toolRuns(plan, options);
    const runTool: Record<Plan.Tool, Effect.Effect<void, CliKitError.ProcessFailed>> = {
      "vp install": toolchain.install(root),
      "vp fmt": toolchain.format(root, written),
    };
    yield* Effect.forEach(tools.runs, (tool) => runTool[tool], { discard: true });
    return { written, ...tools } satisfies Committed;
  });

  return Repo.of({
    root,
    templates,
    template,
    publicScope: Effect.map(load, (snapshot) =>
      SettingsBlock.publicScope(Packages.settingsOf(snapshot)),
    ),
    privatePackages: load.pipe(Effect.flatMap(Packages.privatePackages), withPath),
    removablePackages: load.pipe(Effect.flatMap(Packages.removablePackages), withPath),
    dependencyTargets: Effect.map(load, (snapshot) =>
      RepoDependencies.candidates({ snapshot, path, side: "target" }).map(
        ({ member, name }): Model.ListedPackage => ({ packageName: name, packagePath: member.dir }),
      ),
    ),
    addableDependencies: addableDependenciesIn,
    removableDependencies: removableDependenciesIn,
    planAddDependency: planAddDependencyIn,
    planRemoveDependency: planRemoveDependencyIn,
    check,
    planCreate: planCreateIn,
    planMakePublic: planMakePublicIn,
    planRemove: planRemoveIn,
    checkExamples,
    commit,
  });
});

/**
 * The Repo rooted at `root`, which must already be its root.
 *
 * **When to use**
 *
 * Use in a test, or anywhere the root is already known. A CLI uses `layer`.
 *
 * @category layers
 * @since 1.0.0
 */
export const layerAt = (root: string) => Layer.effect(Repo, make(root));

/**
 * The file that marks a Repo root, and so what a Repo is: a pnpm workspace,
 * which `pnpm ls` reads its members from.
 *
 * **Details**
 *
 * repokit is for monorepos only. CliKit's `Root` is found from it, and `layer`
 * checks the root holds it.
 *
 * @category constants
 * @since 1.0.0
 */
export const ROOT_MARKER = "pnpm-workspace.yaml";

/**
 * The Repo containing the current directory, at CliKit's `Root`.
 *
 * **Details**
 *
 * `Root` is the nearest directory above holding `ROOT_MARKER`, so a command works
 * from any directory in the Repo. Outside a Repo, `Root` falls back to the
 * current directory, which holds no marker, so this fails with
 * `RepoError.NoRepoRoot`.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const start = path.resolve();
    const root = yield* CliKit.Root;
    const marker = path.join(root, ROOT_MARKER);
    if (!(yield* fs.exists(marker).pipe(fileSystemFailed("stat", marker)))) {
      return yield* new RepoError.NoRepoRoot({ marker: ROOT_MARKER, start });
    }
    return layerAt(root);
  }),
);
