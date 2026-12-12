/**
 * The Repo the CLI is working in.
 *
 * Every operation is decided before anything is written. `check` and the
 * `plan*` methods hold their changes in the Draft, with the tools that follow
 * them queued as after-commit actions, for the command to commit; commands
 * decide in between whether to confirm. Every read goes through the Draft too,
 * so a later step of a run sees what an earlier one changed.
 *
 * @since 1.0.0
 */
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Path,
  PathFilter,
  type PlatformError,
  Ref,
  Schema,
} from "effect";
import * as CliKit from "@camocado/clikit/CliKit";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
import type * as Findings from "@camocado/clikit/Findings";
import { decodeText } from "./Manifest.ts";
import * as Members from "./Members.ts";
import * as Rename from "./internal/rename.ts";
import { BUILD_CONFIG } from "./internal/build-config.ts";
import type * as Model from "./Model.ts";
import * as RepoError from "./RepoError.ts";
import * as Plan from "./Plan.ts";
import type * as Snapshot from "./Snapshot.ts";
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
export type LoadError = Members.LoadError;

/**
 * Failures finding a package named on one side of a Repo dependency.
 *
 * @category errors
 * @since 1.0.0
 */
export type LookupError = RepoError.UnknownPackage | RepoError.AppAsDependency;

/**
 * Whether a command may install once its changes are written.
 *
 * @category models
 * @since 1.0.0
 */
export interface InstallOption {
  /** `false` under `--no-install`: the install, and the format that needs it, are left to the user. */
  readonly install: boolean;
}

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
  readonly publicScope: Effect.Effect<Settings.Scope | undefined, LoadError, Draft.Draft>;
  /** Private `packages/<name>` members `pkg make-public` may convert. */
  readonly privatePackages: Effect.Effect<
    ReadonlyArray<Model.ListedPackage>,
    LoadError,
    Draft.Draft
  >;
  /** `packages/<name>` members `pkg rm` may delete. */
  readonly removablePackages: Effect.Effect<
    ReadonlyArray<Model.ListedPackage>,
    LoadError,
    Draft.Draft
  >;
  /** The packages `dep add` and `dep rm` may change: those in `apps/` and `packages/`. */
  readonly dependencyTargets: Effect.Effect<
    ReadonlyArray<Model.ListedPackage>,
    LoadError,
    Draft.Draft
  >;
  /** What `dep add` offers as a dependency of `target` in `field`, by name. */
  readonly addableDependencies: (input: {
    readonly target: Model.PackageRef;
    readonly field: Plan.AddableField;
  }) => Effect.Effect<ReadonlyArray<Model.ListedPackage>, LoadError | LookupError, Draft.Draft>;
  /** The Repo dependencies `dep rm` offers to remove from `target`, by name. */
  readonly removableDependencies: (input: {
    readonly target: Model.PackageRef;
  }) => Effect.Effect<ReadonlyArray<Model.ListedPackage>, LoadError | LookupError, Draft.Draft>;
  /**
   * `Plan.addDependency`, with `vp install` and `vp fmt` queued to run once the
   * Draft is committed, or neither when it changes nothing.
   */
  readonly planAddDependency: (
    input: Plan.AddDependencyInput & InstallOption,
  ) => Effect.Effect<
    Plan.AddDependencyPlan,
    Effect.Error<ReturnType<typeof Plan.addDependency>>,
    Draft.Draft
  >;
  /**
   * `Plan.removeDependency`, with `vp install` and `vp fmt` queued to run once
   * the Draft is committed, or neither when it changes nothing.
   */
  readonly planRemoveDependency: (
    input: Plan.RemoveDependencyInput & InstallOption,
  ) => Effect.Effect<
    Plan.RemoveDependencyPlan,
    Effect.Error<ReturnType<typeof Plan.removeDependency>>,
    Draft.Draft
  >;
  /**
   * `Plan.check` over the Repo as the run has left it, with `vp fmt` queued to run on
   * what it wrote to the Draft once that is committed.
   */
  readonly check: Effect.Effect<
    void,
    LoadError | PlatformError.PlatformError,
    Draft.Draft | Findings.Findings
  >;
  /**
   * `Plan.create`, with `vp install` and `vp fmt` queued to run once the Draft
   * is committed.
   */
  readonly planCreate: (
    input: Plan.CreateInput & InstallOption,
  ) => Effect.Effect<Plan.CreatePlan, Effect.Error<ReturnType<typeof Plan.create>>, Draft.Draft>;
  /**
   * `Plan.makePublic` over every source file on the disk, with `vp install` and
   * `vp fmt` queued to run once the Draft is committed. A package the same run
   * created and hasn't committed has its manifest renamed, but not its sources.
   */
  readonly planMakePublic: (
    input: Omit<Plan.MakePublicInput, "sources"> & InstallOption,
  ) => Effect.Effect<
    Plan.MakePublicPlan,
    Effect.Error<ReturnType<typeof Plan.makePublic>>,
    Draft.Draft
  >;
  /**
   * `Plan.remove`, with `vp install` queued to run once the Draft is committed,
   * and `vp fmt` when removing it changed another package's files.
   */
  readonly planRemove: (
    input: Plan.RemoveInput & InstallOption,
  ) => Effect.Effect<Plan.RemovePlan, Effect.Error<ReturnType<typeof Plan.remove>>, Draft.Draft>;
  /**
   * Typecheck the `ts` examples in the doc comments of every package's
   * `src/` with `compiler`, each as a file in its own package, with the package's
   * `tsconfig.json` and repokit's `tsconfig.examples.json` fragment. Writes
   * nothing that outlives the check.
   */
  readonly checkExamples: (options: {
    /** The Repo's tsc-compatible compiler, such as `["effect-tsgo", "tsrs"]`. */
    readonly compiler: Toolchain.Compiler;
  }) => Effect.Effect<ExamplesChecked, LoadError | RepoError.CompilerFailed, Draft.Draft>;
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
 * import * as Draft from "@camocado/clikit/Draft"
 * import * as Model from "@camocado/repokit/Model"
 * import * as Repo from "@camocado/repokit/Repo"
 *
 * const add = Effect.gen(function* () {
 *   const repo = yield* Repo.Repo
 *   const template = yield* repo.template("pkg-effect")
 *   const name = yield* Model.decodeNewPackageName("widget")
 *   yield* repo.planCreate({ template, name, visibility: "private", install: true })
 *   return yield* (yield* Draft.Draft).commit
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

  /** Fragments and templates ship inside the CLI package, wherever it runs from. */
  const fragmentsDir = path.resolve(import.meta.dirname, "../fragments");
  const templatesDir = path.resolve(import.meta.dirname, "../templates");

  const readFragment = Effect.fnUntraced(function* (name: string) {
    const file = path.join(fragmentsDir, name);
    return { file, text: yield* fs.readFileString(file).pipe(fileSystemFailed("read", file)) };
  });
  const publicManifest = yield* readFragment("package.public.json");

  const members = yield* Members.make({
    root,
    templatesDir: yield* fs.realPath(templatesDir).pipe(fileSystemFailed("resolve", templatesDir)),
    fragments: {
      buildConfig: (yield* readFragment(BUILD_CONFIG)).text,
      manifest: (yield* decodeText(publicManifest.text, publicManifest.file)).json,
    },
    listed: toolchain.listMembers(root),
  });

  /** Planners read this Repo's members, with the same platform path service the disk work uses. */
  const inRepo = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(Members.Members, members),
      Effect.provideService(Path.Path, path),
    );

  /** `{a,b}`: one glob segment matching any of `names`; a single name as itself, which braces don't expand. */
  const anyOf = (names: Iterable<string>) => {
    const all = [...names];
    return all.length === 1 ? (all[0] ?? "") : `{${all.join(",")}}`;
  };

  /**
   * The `/`-separated path of each file under `dir` with one of `extensions`.
   * Directories named in `prune` are never read.
   */
  const filesIn = (dir: string, prune: ReadonlySet<string>, extensions: ReadonlyArray<string>) =>
    fs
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

  /** The text of each file `filesIn` finds, keyed by its path. */
  const collect = Effect.fnUntraced(function* (
    dir: string,
    prune: ReadonlySet<string>,
    extensions: ReadonlyArray<string>,
  ) {
    const files = new Map<string, string>();
    for (const file of yield* filesIn(dir, prune, extensions)) {
      const full = path.join(dir, file);
      files.set(file, yield* fs.readFileString(full).pipe(fileSystemFailed("read", full)));
    }
    return files;
  });

  /** Every source file and manifest a repo-wide rename could touch. */
  const sources = Effect.map(filesIn(root, Rename.REPO_PRUNE, Rename.REPO_EXTENSIONS), (files) =>
    files.map((file) => path.join(root, file)),
  ).pipe(Effect.withSpan("Repo.sources"));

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

  /**
   * Runs a planner, then queues the tools that follow what it held: the one
   * place that decides them. One that relinks installs, then formats what it
   * wrote: the formatter loads the Repo's config, which can import a package by
   * a name only the install links. So without the install, the format is the
   * user's to run too.
   */
  const withTools = Effect.fnUntraced(function* <A, E, R>(
    planner: Effect.Effect<A, E, R>,
    options: InstallOption & {
      /** Whether the plan adds, renames, removes or links a package. */
      readonly relinks: (plan: A) => boolean;
    },
  ) {
    const draft = yield* Draft.Draft;
    const written = yield* Ref.make<ReadonlySet<string>>(new Set());
    const recording = Draft.Draft.of({
      ...draft,
      writeFileString: (file, contents) =>
        draft
          .writeFileString(file, contents)
          .pipe(Effect.andThen(Ref.update(written, (files) => new Set([...files, file])))),
    });
    const plan = yield* planner.pipe(Effect.provideService(Draft.Draft, recording), inRepo);
    const relinks = options.relinks(plan);
    const leaveToUser = relinks && !options.install;
    if (relinks) {
      yield* draft.afterCommitAction("vp install", toolchain.install(root), { leaveToUser });
    }
    const files = [...(yield* Ref.get(written))];
    if (files.length > 0) {
      yield* draft.afterCommitAction("vp fmt", toolchain.format(root, files), { leaveToUser });
    }
    return plan;
  });

  const always = () => true;
  /** A dependency plan that changed nothing has nothing to link. */
  const changed = ({ change }: { readonly change: Plan.AddChange | Plan.RemoveChange }) =>
    change._tag !== "Unchanged";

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
    const checked = yield* Effect.forEach(
      yield* members.all,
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
    yield* run.pipe(Effect.onError(() => rollback));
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
    publicScope: Effect.map(members.all, (all) =>
      SettingsBlock.publicScope(Packages.settingsOf(all)),
    ),
    privatePackages: inRepo(Packages.privatePackages),
    removablePackages: inRepo(Packages.removablePackages),
    dependencyTargets: Effect.map(inRepo(Packages.current), (repo) =>
      RepoDependencies.candidates({ ...repo, side: "target" }).map(
        ({ member, name }): Model.ListedPackage => ({ packageName: name, packagePath: member.dir }),
      ),
    ),
    addableDependencies: (input) => inRepo(RepoDependencies.addChoices(input)),
    removableDependencies: (input) => inRepo(RepoDependencies.removeChoices(input)),
    check: withTools(Plan.check(), { install: true, relinks: () => false }),
    planCreate: ({ install, ...input }) =>
      withTools(Plan.create(input), { install, relinks: always }),
    planMakePublic: ({ install, ...input }) =>
      withTools(Plan.makePublic({ ...input, sources }), { install, relinks: always }),
    planRemove: ({ install, ...input }) =>
      withTools(Plan.remove(input), { install, relinks: always }),
    planAddDependency: ({ install, ...input }) =>
      withTools(Plan.addDependency(input), { install, relinks: changed }),
    planRemoveDependency: ({ install, ...input }) =>
      withTools(Plan.removeDependency(input), { install, relinks: changed }),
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
