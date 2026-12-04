import { Context, Effect, FileSystem, Layer, Option, Path, Ref } from "effect";
import { decodeText } from "./internal/manifest.ts";
import * as Rename from "./internal/rename.ts";
import { BUILD_CONFIG } from "./internal/tsconfig.ts";
import type * as Model from "./Model.ts";
import * as RepoCliError from "./RepoCliError.ts";
import * as Plan from "./Plan.ts";
import * as Snapshot from "./Snapshot.ts";
import * as Toolchain from "./Toolchain.ts";

/**
 * The repo the CLI is working in. Every operation is a plan first: the
 * `plan*` methods read the workspace and return what they would do, refusing
 * before anything is written, and `apply` carries a plan out. Commands decide
 * in between whether to confirm, print the plan instead, or install after.
 */

/** The file that marks the workspace root. */
const MARKER = "pnpm-workspace.yaml";

/** Failures reading the workspace from disk. */
export type LoadError =
  | RepoCliError.FileSystemFailure
  | RepoCliError.InvalidManifest
  | Toolchain.Failed
  | RepoCliError.UnexpectedOutput;

export interface Service {
  /** Absolute path of the workspace root, with symlinks resolved. */
  readonly root: string;
  /** Template names `pkg add` offers. */
  readonly templates: Effect.Effect<ReadonlyArray<string>, RepoCliError.FileSystemFailure>;
  readonly template: (
    name: string,
  ) => Effect.Effect<
    Snapshot.Template,
    RepoCliError.UnknownTemplate | RepoCliError.FileSystemFailure
  >;
  /** The root manifest's `monorepoSettings.npmScope`, when one is set. */
  readonly npmScope: Effect.Effect<string | undefined, LoadError>;
  /** Private `packages/<name>` members `pkg make-public` may convert. */
  readonly privatePackages: Effect.Effect<ReadonlyArray<string>, LoadError>;
  /** `packages/<name>` members `pkg rm` may delete. */
  readonly removablePackages: Effect.Effect<ReadonlyArray<string>, LoadError>;
  readonly planSync: Effect.Effect<Plan.Plan, LoadError>;
  readonly planCreate: (
    input: Omit<Plan.CreateInput, "snapshot">,
  ) => Effect.Effect<Plan.CreatePlan, LoadError | Effect.Error<ReturnType<typeof Plan.create>>>;
  readonly planMakePublic: (
    input: Omit<Plan.MakePublicInput, "snapshot" | "sources">,
  ) => Effect.Effect<
    Plan.MakePublicPlan,
    LoadError | Effect.Error<ReturnType<typeof Plan.makePublic>>
  >;
  readonly planRemove: (
    name: Model.PackageName,
  ) => Effect.Effect<Plan.RemovePlan, LoadError | Effect.Error<ReturnType<typeof Plan.remove>>>;
  /**
   * Carry out a plan's steps in order, then format what it wrote, returning
   * those paths. A directory a copy created is removed again if any later step
   * fails, so a failed `pkg add` leaves nothing behind.
   */
  readonly apply: (
    plan: Plan.Plan,
  ) => Effect.Effect<ReadonlyArray<string>, RepoCliError.FileSystemFailure | Toolchain.Failed>;
  /** Relink the workspace after members were added, renamed or removed. */
  readonly install: Effect.Effect<void, Toolchain.Failed>;
}

export class Workspace extends Context.Service<Workspace, Service>()("@repo/cli/Workspace") {}

interface Walked {
  /** Text of each file with a matching extension, keyed by its path under the walk's root. */
  readonly files: Map<string, string>;
  /** Pruned directories that exist, by path under the walk's root. */
  readonly pruned: Array<string>;
}

/**
 * Build the workspace service for `given`, which must already be the workspace
 * root. Every path inside is absolute under its real path: pnpm ls reports real
 * paths, and on macOS /tmp is a symlink to /private/tmp, so a root reached
 * through a symlink is resolved once, here.
 */
export const make = Effect.fnUntraced(function* (given: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const toolchain = yield* Toolchain.Toolchain;
  const root = yield* fs.realPath(given).pipe(RepoCliError.fileSystemFailure("resolve", given));

  /** Planners take the same platform path service the disk work uses. */
  const withPath = Effect.provideService(Path.Path, path);

  /** Fragments and templates ship inside the CLI package, wherever it runs from. */
  const fragmentsDir = path.resolve(import.meta.dirname, "../fragments");
  const templatesDir = path.resolve(import.meta.dirname, "../templates");

  const readManifest = Effect.fnUntraced(function* (file: string) {
    const text = yield* fs.readFileString(file).pipe(RepoCliError.fileSystemFailure("read", file));
    return yield* decodeText(text, file);
  });

  const readIfExists = Effect.fnUntraced(function* (file: string) {
    return (yield* fs.exists(file).pipe(RepoCliError.fileSystemFailure("stat", file)))
      ? yield* fs.readFileString(file).pipe(RepoCliError.fileSystemFailure("read", file))
      : undefined;
  });

  /** Every member's manifest and build config, plus the fragments. */
  const readSnapshot = Effect.fn("Workspace.readSnapshot")(function* () {
    const templates = yield* fs
      .realPath(templatesDir)
      .pipe(RepoCliError.fileSystemFailure("resolve", templatesDir));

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
          .pipe(RepoCliError.fileSystemFailure("read", buildConfigFragment)),
        manifest: (yield* readManifest(path.join(fragmentsDir, "package.public.json"))).json,
      },
    };
    return snapshot;
  });

  /** Collect the text files under `dir`, recording rather than entering pruned directories. */
  const walk = (
    dir: string,
    prune: ReadonlySet<string>,
    extensions: ReadonlyArray<string>,
    under = "",
    found: Walked = { files: new Map(), pruned: [] },
  ): Effect.Effect<Walked, RepoCliError.FileSystemFailure> =>
    Effect.gen(function* () {
      for (const entry of yield* fs
        .readDirectory(dir)
        .pipe(RepoCliError.fileSystemFailure("read", dir))) {
        const relative = under === "" ? entry : path.join(under, entry);
        if (prune.has(entry)) {
          found.pruned.push(relative);
          continue;
        }
        const full = path.join(dir, entry);
        const info = yield* fs.stat(full).pipe(RepoCliError.fileSystemFailure("stat", full));
        if (info.type === "Directory") {
          yield* walk(full, prune, extensions, relative, found);
        } else if (Rename.hasExtension(entry, extensions)) {
          found.files.set(
            relative,
            yield* fs.readFileString(full).pipe(RepoCliError.fileSystemFailure("read", full)),
          );
        }
      }
      return found;
    });

  /** Every source file and manifest a workspace-wide rename could touch. */
  const readSources = Effect.fn("Workspace.readSources")(function* () {
    const { files } = yield* walk(root, Rename.WORKSPACE_PRUNE, Rename.WORKSPACE_EXTENSIONS);
    const sources: Snapshot.Sources = new Map(
      [...files].map(([file, contents]) => [path.join(root, file), contents]),
    );
    return sources;
  });

  /**
   * The snapshot and sources are read once and kept until `apply` writes, so
   * one command plans from one view of the repo and runs `pnpm ls` once.
   */
  const snapshotRef = yield* Ref.make(Option.none<Snapshot.Snapshot>());
  const sourcesRef = yield* Ref.make(Option.none<Snapshot.Sources>());
  const kept = <A, E>(ref: Ref.Ref<Option.Option<A>>, read: Effect.Effect<A, E>) =>
    Effect.flatMap(
      Ref.get(ref),
      Option.match({
        onSome: (value) => Effect.succeed(value),
        onNone: () => Effect.tap(read, (value) => Ref.set(ref, Option.some(value))),
      }),
    );
  const forget = Effect.andThen(
    Ref.set(snapshotRef, Option.none()),
    Ref.set(sourcesRef, Option.none()),
  );
  const load = () => kept(snapshotRef, readSnapshot());
  const loadSources = () => kept(sourcesRef, readSources());

  /**
   * Every template directory that looks like a package. Read from disk so
   * adding a directory is all it takes to offer a new choice.
   */
  const templates = Effect.gen(function* () {
    const entries = yield* fs
      .readDirectory(templatesDir)
      .pipe(RepoCliError.fileSystemFailure("read", templatesDir));
    const found: Array<string> = [];
    for (const entry of [...entries].sort()) {
      const manifest = path.join(templatesDir, entry, "package.json");
      if (yield* fs.exists(manifest).pipe(RepoCliError.fileSystemFailure("stat", manifest))) {
        found.push(entry);
      }
    }
    return found;
  });

  const template = Effect.fn("Workspace.template")(function* (name: string) {
    const available = yield* templates;
    if (!available.includes(name)) {
      return yield* new RepoCliError.UnknownTemplate({ template: name, available });
    }
    const dir = path.join(templatesDir, name);
    const { files, pruned } = yield* walk(dir, Rename.TEMPLATE_PRUNE, Rename.TEMPLATE_EXTENSIONS);
    return { name, dir, files, pruned } satisfies Snapshot.Template;
  });

  const planCreateIn = Effect.fn("Workspace.planCreate")(function* (
    input: Omit<Plan.CreateInput, "snapshot">,
  ) {
    // A directory that is not a workspace member still blocks the copy.
    const target = path.join(root, Snapshot.PACKAGES_DIR, input.name);
    if (yield* fs.exists(target).pipe(RepoCliError.fileSystemFailure("stat", target))) {
      return yield* new RepoCliError.AlreadyExists({ dir: target });
    }
    return yield* Plan.create({ ...input, snapshot: yield* load() }).pipe(withPath);
  });

  const planMakePublicIn = Effect.fn("Workspace.planMakePublic")(function* (
    input: Omit<Plan.MakePublicInput, "snapshot" | "sources">,
  ) {
    const snapshot = yield* load();
    return yield* Plan.makePublic({ ...input, snapshot, sources: yield* loadSources() }).pipe(
      withPath,
    );
  });

  const planRemoveIn = Effect.fn("Workspace.planRemove")(function* (name: Model.PackageName) {
    return yield* Plan.remove(yield* load(), name).pipe(withPath);
  });

  const apply = Effect.fn("Workspace.apply")(function* (plan: Plan.Plan) {
    const copied: Array<string> = [];
    const run = Effect.forEach(
      plan.steps,
      Plan.Step.$match({
        Copy: ({ from, to }) => {
          copied.push(to);
          return fs.copy(from, to).pipe(RepoCliError.fileSystemFailure("copy", from));
        },
        Remove: (step) =>
          fs
            .remove(step.path, { recursive: true, force: true })
            .pipe(RepoCliError.fileSystemFailure("remove", step.path)),
        Write: (step) =>
          fs
            .writeFileString(step.path, step.contents)
            .pipe(RepoCliError.fileSystemFailure("write", step.path)),
      }),
      { discard: true },
    );
    const rollback = Effect.forEach(
      copied,
      (dir) => fs.remove(dir, { recursive: true, force: true }).pipe(Effect.ignore),
      { discard: true },
    );

    const written = plan.steps.flatMap((step) => (step._tag === "Write" ? [step.path] : []));
    // Whatever happened, the disk may have changed: the next read starts fresh.
    yield* run.pipe(
      Effect.andThen(toolchain.format(root, written)),
      Effect.onError(() => rollback),
      Effect.ensuring(forget),
    );
    return written;
  });

  return Workspace.of({
    root,
    templates,
    template,
    npmScope: Effect.map(load(), Snapshot.npmScope),
    privatePackages: load().pipe(Effect.flatMap(Snapshot.privatePackages), withPath),
    removablePackages: load().pipe(Effect.flatMap(Snapshot.removablePackages), withPath),
    planSync: load().pipe(Effect.flatMap(Plan.sync), withPath),
    planCreate: planCreateIn,
    planMakePublic: planMakePublicIn,
    planRemove: planRemoveIn,
    apply,
    install: toolchain.install(root),
  });
});

/** The workspace rooted at `root`, which must already be its root. */
export const layerAt = (root: string) => Layer.effect(Workspace, make(root));

/**
 * Walk up from `start` until the workspace root is found, so the command works
 * from any directory in the repo.
 */
const findRoot = Effect.fn("Workspace.findRoot")(function* (start: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  let current = path.resolve(start);
  for (;;) {
    const marker = path.join(current, MARKER);
    if (yield* fs.exists(marker).pipe(RepoCliError.fileSystemFailure("stat", marker))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return yield* new RepoCliError.NoWorkspaceRoot({ start, marker: MARKER });
    }
    current = parent;
  }
});

/** The workspace containing the current directory. */
export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const path = yield* Path.Path;
    return layerAt(yield* findRoot(path.resolve()));
  }),
);
