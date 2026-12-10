/**
 * The pure core of every package operation.
 *
 * A planner reads a `Snapshot` of the Repo and returns a `Plan`: the steps that
 * would carry it out, decided in full before anything is written. Every refusal
 * happens here, so applying a plan only fails when the disk does.
 *
 * Paths are absolute inside, under the snapshot's real root, and relative only
 * at the edges: in text written into config files (relative, with `/`), and in
 * messages shown to people (relative to the root). Planners take the platform's
 * `Path` service from context, the same one the disk work uses.
 *
 * @since 1.0.0
 */
import { Data, Effect, Path, Schema } from "effect";
import * as Manifest from "./Manifest.ts";
import * as Rename from "./internal/rename.ts";
import type * as Model from "./Model.ts";
import * as RepoError from "./RepoError.ts";
import * as Snapshot from "./Snapshot.ts";
import * as Settings from "./Settings.ts";
import * as BuildConfig from "./internal/build-config.ts";
import * as Dependencies from "./internal/dependencies.ts";
import * as Json from "./internal/json.ts";
import * as Packages from "./internal/packages.ts";
import * as PublishFields from "./internal/publish-fields.ts";
import * as RepoDependencies from "./internal/repo-dependencies.ts";
import * as SourceImports from "./internal/source-imports.ts";
import * as SettingsBlock from "./internal/settings-block.ts";

/**
 * Something `sync` found out of place that it doesn't change itself.
 *
 * @category models
 * @since 1.0.0
 */
export interface Finding {
  /** Absolute path of the file the finding is about. */
  readonly path: string;
  /** Plain text, saying what to do about it. */
  readonly problem: string;
  /** `pkg sync` repairs it; otherwise it needs a decision made by hand. */
  readonly fixable: boolean;
}

/**
 * One step of a plan. Every path is absolute.
 *
 * @category models
 * @since 1.0.0
 */
export type Step = Data.TaggedEnum<{
  /** Copy a directory from outside the repo into it. */
  Copy: { readonly from: string; readonly to: string };
  /** Remove a file or directory. */
  Remove: { readonly path: string };
  /** Write a file the Repo did not have before the command, inside a copy too. */
  Create: { readonly path: string; readonly contents: string };
  /** Write over a file the Repo had before the command. */
  Update: { readonly path: string; readonly contents: string };
}>;
/**
 * Constructors and matching for `Step`.
 *
 * @category constructors
 * @since 1.0.0
 */
export const Step = Data.taggedEnum<Step>();

/**
 * The steps that carry out an operation, and what it found but didn't change.
 *
 * **Details**
 *
 * The `Repo` service's `commit` runs the steps in order. A plan with no steps changes nothing.
 *
 * @category models
 * @since 1.0.0
 */
export interface Plan {
  /** In the order they run. Copies come first, so later steps can write inside them. */
  readonly steps: ReadonlyArray<Step>;
  /** What the plan found out of place but doesn't change. */
  readonly findings: ReadonlyArray<Finding>;
  /**
   * Whether the plan adds, renames or removes a package, so the Repo must be
   * relinked before its own config, which may import packages by name, loads.
   */
  readonly relinks: boolean;
}

/**
 * The file a step writes, created or updated, or `undefined` for a step that
 * writes none.
 *
 * @category utils
 * @since 1.0.0
 */
export const fileWritten = (
  step: Step,
): { readonly path: string; readonly contents: string } | undefined =>
  Step.$match(step, {
    Copy: () => undefined,
    Remove: () => undefined,
    Create: (write) => write,
    Update: (write) => write,
  });

/**
 * The paths that steps write, created or updated, in step order.
 *
 * @category utils
 * @since 1.0.0
 */
export const written = (steps: ReadonlyArray<Step>): ReadonlyArray<string> =>
  steps.flatMap((step) => {
    const write = fileWritten(step);
    return write === undefined ? [] : [write.path];
  });

/**
 * A tool repokit runs after a plan's steps, as the operator would type it.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Tool = Schema.Literals(["vp install", "vp fmt"]);
/**
 * A tool repokit runs after a plan's steps, as the operator would type it.
 *
 * @category models
 * @since 1.0.0
 */
export type Tool = typeof Tool.Type;

/**
 * The tools that follow a plan's steps, each list in the order they run, as
 * Results report them too.
 *
 * @category schemas
 * @since 1.0.0
 */
export const ToolRuns = Schema.Struct({
  /** What repokit runs. */
  runs: Schema.Array(Tool),
  /** What the operator runs, because the install they need was not allowed. */
  userRuns: Schema.Array(Tool),
});
/**
 * The tools that follow a plan's steps, each list in the order they run.
 *
 * @category models
 * @since 1.0.0
 */
export interface ToolRuns extends Schema.Schema.Type<typeof ToolRuns> {}

/**
 * The tools that follow a plan's steps: the one place that decides them, so
 * what runs, what a dry run shows and what the operator is told to run agree.
 *
 * **Details**
 *
 * A plan that `relinks` installs, then formats what it wrote: the formatter
 * loads the Repo's config, which can import a package by a name only the
 * install links. Without the install the format can't run either, so both are
 * the operator's to run. A plan that doesn't relink only formats. A plan that writes nothing
 * never formats.
 *
 * **Example** (A new package under `--no-install`)
 *
 * ```ts
 * import * as Plan from "@camocado/repokit/Plan"
 *
 * const plan: Plan.Plan = {
 *   steps: [Plan.Step.Write({ path: "/repo/packages/widget/package.json", contents: "{}" })],
 *   findings: [],
 *   relinks: true
 * }
 * Plan.toolRuns(plan, { install: false })
 * // { runs: [], userRuns: ["vp install", "vp fmt"] }
 * ```
 *
 * @category utils
 * @since 1.0.0
 */
export const toolRuns = (plan: Plan, options: { readonly install: boolean }): ToolRuns => {
  const install: ReadonlyArray<Tool> = plan.relinks ? ["vp install"] : [];
  const format: ReadonlyArray<Tool> = written(plan.steps).length > 0 ? ["vp fmt"] : [];
  const tools = [...install, ...format];
  return plan.relinks && !options.install
    ? { runs: [], userRuns: tools }
    : { runs: tools, userRuns: [] };
};

/**
 * The package a plan creates or removes, as Results report it too.
 *
 * @category schemas
 * @since 1.0.0
 */
export const PackageTarget = Schema.Struct({
  /** The package's name, scope included. */
  packageName: Schema.String,
  /** Absolute. */
  packagePath: Schema.String,
});
/**
 * The package a plan creates or removes, as Results report it too.
 *
 * @category models
 * @since 1.0.0
 */
export interface PackageTarget extends Schema.Schema.Type<typeof PackageTarget> {}

/**
 * The plan `create` returns, with the package it creates.
 *
 * @category models
 * @since 1.0.0
 */
export interface CreatePlan extends Plan, PackageTarget {}

/**
 * The plan `makePublic` returns, with the package name before and after the
 * rename.
 *
 * @category models
 * @since 1.0.0
 */
export interface MakePublicPlan extends Plan {
  /** The package's name before, in the private scope. */
  readonly from: string;
  /** The package's name after, in the public scope. */
  readonly to: string;
}

/**
 * The plan `remove` returns, with the package it removes.
 *
 * @category models
 * @since 1.0.0
 */
export interface RemovePlan extends Plan, PackageTarget {
  /** A public package may also be on npm, which removing it here leaves untouched. */
  readonly wasPublic: boolean;
}

/**
 * The problem `sync` reports when the Repo has public packages and no public
 * scope set.
 *
 * @category constants
 * @since 1.0.0
 */
export const PUBLIC_SCOPE_UNSET = `public packages exist but ${SettingsBlock.asWritten("publicScope")} is not set; set it to your npm scope, as ${SettingsBlock.asWritten("publicScope", "@your-scope")}`;

const dependentsOf = (
  snapshot: Snapshot.Snapshot,
  name: string,
  path: Path.Path,
): ReadonlyArray<{ readonly path: string; readonly field: string }> =>
  snapshot.members.flatMap((member) =>
    Dependencies.ALL_DEPENDENCY_FIELDS.filter(
      (field) => name in (member.manifest[field] ?? {}),
    ).map((field) => ({ path: Packages.manifestPath({ path, member }), field })),
  );

/** Sync never deletes, so what a private package should not carry is reported instead. */
const privateLeftovers = (member: Snapshot.Member, path: Path.Path): ReadonlyArray<Finding> => {
  const leftovers: Array<Finding> = [];
  const advice = "delete it or make the package public";
  if (member.buildConfig !== undefined) {
    leftovers.push({
      path: path.join(member.dir, BuildConfig.BUILD_CONFIG),
      problem: `private package has a build config; ${advice}`,
      fixable: false,
    });
  }
  if (member.manifest.publishConfig !== undefined) {
    leftovers.push({
      path: Packages.manifestPath({ path, member }),
      problem: `private package has publishConfig; ${advice}`,
      fixable: false,
    });
  }
  return leftovers;
};

/** A package name split into its scope, if it has one, and the rest. */
const splitName = (
  name: string,
): { readonly scope: string | undefined; readonly unscoped: string } => {
  const [own = "", ...rest] = name.split("/");
  return own.startsWith("@") && rest.length > 0
    ? { scope: own, unscoped: rest.join("/") }
    : { scope: undefined, unscoped: name };
};

/**
 * Each `workspace:` dependency whose name no member has, which pnpm would
 * refuse at the next install. A member of the same unscoped name is the likely fix.
 */
const unresolvedWorkspaceDependencies = (options: {
  readonly member: Snapshot.Member;
  readonly names: ReadonlySet<string>;
  readonly path: Path.Path;
}): ReadonlyArray<Finding> => {
  const { member, names, path } = options;
  return Dependencies.workspaceEntries(member.manifest)
    .filter(({ name }) => !names.has(name))
    .map(({ field, name, specifier }) => {
      const candidates = [...names].filter(
        (candidate) =>
          candidate !== name && splitName(candidate).unscoped === splitName(name).unscoped,
      );
      const advice =
        candidates.length === 0
          ? "rename it or remove it"
          : `did you mean ${candidates.sort().join(" or ")}?`;
      return {
        path: Packages.manifestPath({ path, member }),
        problem: `${field} has ${name} (${specifier}), but no package in the Repo is named that; ${advice}`,
        fixable: false,
      };
    });
};

const outsideScope = (name: string, scope: string): string => {
  const { scope: own, unscoped } = splitName(name);
  const setting = SettingsBlock.asWrittenInRoot("publicScope", scope);
  const renamed = `${scope}/${unscoped}`;
  return own !== undefined
    ? `public package ${name} has scope ${own}, which does not match ${setting}; rename it to ${renamed}`
    : `public package ${name} has no scope, but ${setting} sets one; rename it to ${renamed}`;
};

/**
 * Each `protectedPackages` entry no package in `packages/` is named, such as
 * one renamed or removed by hand: only a person knows which it was.
 */
const staleProtections = (snapshot: Snapshot.Snapshot, path: Path.Path): ReadonlyArray<Finding> => {
  const named = new Set(
    Packages.inDirs({ snapshot, path, dirs: [Packages.PACKAGES_DIR] }).flatMap((member) =>
      member.manifest.name === undefined ? [] : [member.manifest.name],
    ),
  );
  return SettingsBlock.protectedPackages(Packages.settingsOf(snapshot))
    .filter((name) => !named.has(name))
    .map((name) => ({
      path: path.join(snapshot.root, "package.json"),
      problem: `protectedPackages has ${name}, which no package in ${Packages.PACKAGES_DIR}/ is named; unprotect it or fix the name`,
      fixable: false,
    }));
};

/** `sync` with the path service in hand, for the draft to run mid-plan. */
const syncWith = (snapshot: Snapshot.Snapshot, path: Path.Path): Plan => {
  const byName = new Map(
    snapshot.members.flatMap((member) =>
      member.manifest.name === undefined ? [] : [[member.manifest.name, member] as const],
    ),
  );
  const scope = SettingsBlock.publicScope(Packages.settingsOf(snapshot));
  const steps: Array<Step> = [];
  const findings: Array<Finding> = [];
  const names = new Set(byName.keys());
  for (const member of snapshot.members) {
    findings.push(...unresolvedWorkspaceDependencies({ member, names, path }));
    if (member.kind === "root") {
      continue;
    }
    // Compared by value: the formatter owns layout, so text differences are not drift.
    // Key order is safe too: the merge keeps every existing key where it was.
    const manifest = Packages.manifestPath({ path, member });
    if (Packages.isPrivate(member)) {
      findings.push(...privateLeftovers(member, path));
      const withImports = SourceImports.withSourceImports(member.json);
      if (withImports !== member.json) {
        steps.push(Step.Update({ path: manifest, contents: Json.serialize(withImports) }));
        findings.push({ path: manifest, problem: `package.json is out of sync`, fixable: true });
      }
      continue;
    }
    // After the merge, which may add the `exports` that call for `imports`.
    const json = SourceImports.withSourceImports(
      PublishFields.withPublishFields(member.json, snapshot.fragments.manifest),
    );
    if (JSON.stringify(json) !== JSON.stringify(member.json)) {
      steps.push(Step.Update({ path: manifest, contents: Json.serialize(json) }));
      findings.push({
        path: manifest,
        problem: `package.json is out of sync`,
        fixable: true,
      });
    }
    // The scope is the single source of truth once set; moving a package into it is a rename, by hand.
    const name = member.manifest.name;
    if (scope !== undefined && name !== undefined && !name.startsWith(`${scope}/`)) {
      findings.push({ path: manifest, problem: outsideScope(name, scope), fixable: false });
    }

    const inRepoDeps = Dependencies.dependencyNames(
      member.manifest,
      Dependencies.BUILD_DEPENDENCY_FIELDS,
    ).flatMap((name) => {
      const dependency = byName.get(name);
      return dependency === undefined ? [] : [{ name, dependency }];
    });
    for (const { name, dependency } of inRepoDeps) {
      if (Packages.isPrivate(dependency)) {
        findings.push({
          path: manifest,
          problem: `depends on private package ${name}; make ${name} public, or drop the dependency`,
          fixable: false,
        });
      }
    }
    // Written into the file, so relative to the package and with `/` on every platform.
    const references = inRepoDeps
      .filter(({ dependency }) => !Packages.isPrivate(dependency))
      .map(({ dependency }) =>
        BuildConfig.toPosix(
          path,
          path.join(path.relative(member.dir, dependency.dir), BuildConfig.BUILD_CONFIG),
        ),
      )
      .sort();
    const buildConfigPath = path.join(member.dir, BuildConfig.BUILD_CONFIG);
    const buildConfig = member.buildConfig ?? snapshot.fragments.buildConfig;
    const referencesStale =
      JSON.stringify(BuildConfig.referencesIn(buildConfig)) !== JSON.stringify(references);
    if (member.buildConfig === undefined || referencesStale) {
      const contents = BuildConfig.spliceReferences(buildConfig, references);
      steps.push(
        member.buildConfig === undefined
          ? Step.Create({ path: buildConfigPath, contents })
          : Step.Update({ path: buildConfigPath, contents }),
      );
      findings.push({
        path: buildConfigPath,
        problem:
          member.buildConfig === undefined
            ? `${BuildConfig.BUILD_CONFIG} is missing`
            : `references are out of sync`,
        fixable: true,
      });
    }
  }
  findings.push(...staleProtections(snapshot, path));
  const anyPublic = snapshot.members.some((m) => m.kind !== "root" && !Packages.isPrivate(m));
  if (anyPublic && scope === undefined) {
    findings.push({
      path: path.join(snapshot.root, "package.json"),
      problem: PUBLIC_SCOPE_UNSET,
      fixable: false,
    });
  }
  return { steps, findings, relinks: false };
};

/**
 * Plans what every public package must carry, derived from its manifest and
 * the fragments.
 *
 * **When to use**
 *
 * Use to check the Repo, or to repair it. Every other planner runs it as its last
 * step, so their plans leave the Repo in sync.
 *
 * **Details**
 *
 * A public package carries the publish fields, and a build config referencing
 * each public package in the Repo it builds against. What `sync` won't change,
 * such as a private package that still carries publish fields, comes back as a
 * `Finding`, since sync never deletes.
 *
 * **Example** (Checking the Repo)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as Plan from "@camocado/repokit/Plan"
 * import * as Snapshot from "@camocado/repokit/Snapshot"
 *
 * declare const snapshot: Snapshot.Snapshot
 *
 * const check = Effect.map(
 *   Plan.sync(snapshot),
 *   (plan) => plan.steps.length === 0 && plan.findings.length === 0
 * )
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const sync = Effect.fn("Plan.sync")(function* (snapshot: Snapshot.Snapshot) {
  return syncWith(snapshot, yield* Path.Path);
});

/**
 * A plan under construction. Writing a member's manifest or build config also
 * updates the snapshot, so a sync run on the draft sees the repo as the
 * plan leaves it. Writes are keyed by path, so a later write to a file replaces
 * an earlier one rather than adding a second step.
 *
 * A write is a `Create` only when the draft knows the file is new: inside a
 * directory the plan copies, or the build config a member of `initial` lacks.
 * Any other write is an `Update`, so a file the draft wasn't told about is
 * shown as changed, never as new.
 */
const makeDraft = (initial: Snapshot.Snapshot, path: Path.Path) => {
  let snapshot = initial;
  const structural: Array<Step> = [];
  const writes = new Map<string, string>();
  const missingBuildConfigs = new Set(
    initial.members.flatMap((member) =>
      member.kind !== "root" && member.buildConfig === undefined
        ? [path.join(member.dir, BuildConfig.BUILD_CONFIG)]
        : [],
    ),
  );
  const copiedTo: Array<string> = [];
  const isNew = (file: string) =>
    missingBuildConfigs.has(file) ||
    copiedTo.some((dir) => {
      const relative = path.relative(dir, file);
      return !relative.startsWith("..") && !path.isAbsolute(relative);
    });

  const updateMember = (dir: string, update: (member: Snapshot.Member) => Snapshot.Member) => {
    snapshot = {
      ...snapshot,
      members: snapshot.members.map((member) => (member.dir === dir ? update(member) : member)),
    };
  };

  const write = Effect.fnUntraced(function* (file: string, contents: string) {
    writes.set(file, contents);
    for (const member of snapshot.members) {
      if (file === Packages.manifestPath({ path, member })) {
        const decoded = yield* Manifest.decodeText(contents, file);
        updateMember(member.dir, (m) => ({ ...m, ...decoded }));
      } else if (file === path.join(member.dir, BuildConfig.BUILD_CONFIG)) {
        updateMember(member.dir, (m) => ({ ...m, buildConfig: contents }));
      }
    }
  });

  return {
    snapshot: () => snapshot,
    /** The text this plan has given `file` so far, if any. */
    read: (file: string) => writes.get(file),
    write,
    copy: (from: string, to: string) => {
      structural.push(Step.Copy({ from, to }));
      copiedTo.push(to);
    },
    remove: (target: string) => {
      structural.push(Step.Remove({ path: target }));
      snapshot = { ...snapshot, members: snapshot.members.filter((m) => m.dir !== target) };
    },
    addMember: (member: Snapshot.Member) => {
      snapshot = { ...snapshot, members: [...snapshot.members, member] };
    },
    /** Fold in the writes sync would make to the repo as this plan leaves it. */
    sync: Effect.fnUntraced(function* () {
      for (const step of syncWith(snapshot, path).steps) {
        // The draft decides Create or Update itself: sync sees only the snapshot.
        const fileWrite = fileWritten(step);
        if (fileWrite !== undefined) {
          yield* write(fileWrite.path, fileWrite.contents);
        }
      }
    }),
    steps: (): ReadonlyArray<Step> => [
      ...structural,
      ...[...writes].map(([file, contents]) =>
        isNew(file) ? Step.Create({ path: file, contents }) : Step.Update({ path: file, contents }),
      ),
    ],
  };
};

type Draft = ReturnType<typeof makeDraft>;

/** Write the root manifest as `update` gives it, from its contents as the draft has them. */
const updateRoot = Effect.fnUntraced(function* (
  draft: Draft,
  path: Path.Path,
  update: (json: Schema.JsonObject) => Schema.JsonObject,
) {
  const root = draft.snapshot().members.find((member) => member.kind === "root");
  if (root === undefined) {
    return yield* new RepoError.PackageNotFound({ dir: "package.json" });
  }
  const file = Packages.manifestPath({ path, member: root });
  // Read through the draft: an earlier step may already have written the root manifest.
  const current = draft.read(file);
  const json = current === undefined ? root.json : (yield* Manifest.decodeText(current, file)).json;
  yield* draft.write(file, Json.serialize(update(json)));
});

const recordSettings = (draft: Draft, path: Path.Path, recorded: SettingsBlock.Recorded) =>
  updateRoot(draft, path, (json) => SettingsBlock.record(json, recorded));

/** Set the protected packages to `names`, as the draft's settings now have them plus or minus. */
const writeProtected = (draft: Draft, path: Path.Path, names: ReadonlyArray<string>) =>
  updateRoot(draft, path, (json) => SettingsBlock.withProtectedPackages(json, names));

/**
 * The scope a public package is named into: the repo's own, or `given` when
 * the repo has none yet, in which case the plan also records it as the
 * public scope.
 */
const resolvePublicScope = Effect.fnUntraced(function* (
  draft: Draft,
  path: Path.Path,
  given: Settings.Scope | undefined,
) {
  const configured = SettingsBlock.publicScope(Packages.settingsOf(draft.snapshot()));
  if (given === undefined) {
    return configured ?? (yield* new RepoError.ScopeUnset());
  }
  if (configured !== undefined) {
    return configured === given
      ? configured
      : yield* new RepoError.ScopeMismatch({ configured, given });
  }
  yield* recordSettings(draft, path, { publicScope: given });
  return given;
});

/** The scope a private package is named into, recorded when the Repo's settings name none yet. */
const resolvePrivateScope = Effect.fnUntraced(function* (draft: Draft, path: Path.Path) {
  const settings = Packages.settingsOf(draft.snapshot());
  const scope = SettingsBlock.privateScope(settings);
  if (settings.privateScope === undefined) {
    yield* recordSettings(draft, path, { privateScope: scope });
  }
  return scope;
});

/** The package in `packages/` a person named by its `package.json` name. */
const findInPackages = (options: {
  readonly snapshot: Snapshot.Snapshot;
  readonly path: Path.Path;
  readonly input: Model.PackageRef;
}) =>
  Packages.find({ ...options, dirs: [Packages.PACKAGES_DIR], where: `${Packages.PACKAGES_DIR}/` });

/** Refuse a member that would publish against a private package. */
const ensurePublishable = (snapshot: Snapshot.Snapshot, member: Snapshot.Member) => {
  const byName = new Map(snapshot.members.map((m) => [m.manifest.name, m]));
  const privateDeps = Dependencies.dependencyNames(
    member.manifest,
    Dependencies.BUILD_DEPENDENCY_FIELDS,
  ).filter((dep) => {
    const dependency = byName.get(dep);
    return dependency !== undefined && Packages.isPrivate(dependency);
  });
  return privateDeps.length > 0
    ? Effect.fail(
        new RepoError.DependsOnPrivate({
          dir: member.dir,
          dependencies: privateDeps,
        }),
      )
    : Effect.void;
};

/**
 * The step `pkg add --public` and `pkg make-public` share: drop `private` from
 * the member's manifest, then sync so it gains everything a public package carries.
 */
const publish = Effect.fnUntraced(function* (draft: Draft, dir: string, path: Path.Path) {
  const member = draft.snapshot().members.find((m) => m.dir === dir);
  if (member === undefined) {
    return yield* new RepoError.PackageNotFound({ dir: dir });
  }
  const { private: _private, ...json } = member.json;
  yield* draft.write(Packages.manifestPath({ path, member }), Json.serialize(json));
  yield* draft.sync();
});

/**
 * The input to `makePublic`.
 *
 * @category models
 * @since 1.0.0
 */
export interface MakePublicInput {
  /** The Repo as it is now. */
  readonly snapshot: Snapshot.Snapshot;
  /** Every source file the rename may touch. */
  readonly sources: Snapshot.Sources;
  /** The package's `package.json` name. */
  readonly name: Model.PackageRef;
  /** Names a scope for a repo that has none yet; the plan then records it. */
  readonly scope?: Settings.Scope | undefined;
}

/**
 * Plans making `packages/<name>` public.
 *
 * **Details**
 *
 * It renames the package into the Repo's public scope in every source file and
 * manifest, drops `private`, and syncs. It refuses a name no package in
 * `packages/` has, a package that is already public, and one that depends on
 * private packages.
 *
 * @category constructors
 * @since 1.0.0
 */
export const makePublic = Effect.fn("Plan.makePublic")(function* (input: MakePublicInput) {
  const { snapshot, sources, scope } = input;
  const path = yield* Path.Path;
  const { member: target, folder } = yield* findInPackages({ snapshot, path, input: input.name });
  const dir = target.dir;
  if (!Packages.isPrivate(target)) {
    return yield* new RepoError.RefusedAlreadyPublic({ dir: dir });
  }
  const draft = makeDraft(snapshot, path);
  const resolved = yield* resolvePublicScope(draft, path, scope);
  yield* ensurePublishable(snapshot, target);
  // Found by its name, so this is it.
  const from: string = input.name;
  const to = `${resolved}/${from.split("/").pop() ?? folder}`;

  for (const [file, original] of sources) {
    // Read through the draft: the scope may already have been written to the root manifest.
    const contents = draft.read(file) ?? original;
    const renamed = Rename.inText(contents, from, to);
    if (renamed !== contents) {
      yield* draft.write(file, renamed);
    }
  }
  yield* publish(draft, dir, path);
  return { steps: draft.steps(), findings: [], relinks: true, from, to } satisfies MakePublicPlan;
});

/**
 * The input to `create`.
 *
 * @category models
 * @since 1.0.0
 */
export interface CreateInput {
  /** The Repo as it is now. */
  readonly snapshot: Snapshot.Snapshot;
  /** The template to copy. */
  readonly template: Snapshot.Template;
  /** The new package's name: its directory under `packages/`, and the scope it was given in, if any. */
  readonly name: Model.NewPackageName;
  /** Whether the new package is published to npm. */
  readonly visibility: Model.Visibility;
  /** Names a scope for a repo that has none yet; the plan then records it. */
  readonly scope?: Settings.Scope | undefined;
  /** Also list the new package in `protectedPackages`, so `pkg rm` refuses it. */
  readonly protect?: boolean | undefined;
}

/**
 * Plans copying a template to `packages/<name>`.
 *
 * **Details**
 *
 * The copy repoints the template's own package name at the new one, and its
 * tsconfig `extends` at the new depth. A public package is named into the scope
 * as it is copied, then published exactly as `makePublic` would. It refuses a
 * directory that is already there, and a public package named outside the
 * public scope. A private package named in a scope of its own keeps it, and
 * the plan says which private scope it left. With `protect`, the same plan
 * lists the package in `protectedPackages`.
 *
 * @category constructors
 * @since 1.0.0
 */
export const create = Effect.fn("Plan.create")(function* (input: CreateInput) {
  const { snapshot, template, visibility, scope } = input;
  const { name, scope: nameScope } = input.name;
  const path = yield* Path.Path;
  const packagePath = path.join(snapshot.root, Packages.PACKAGES_DIR, name);
  if (snapshot.members.some((member) => member.dir === packagePath)) {
    return yield* new RepoError.AlreadyExists({ dir: packagePath });
  }
  const draft = makeDraft(snapshot, path);
  const privateScope = SettingsBlock.privateScope(Packages.settingsOf(snapshot));
  let namedInto: Settings.Scope;
  if (visibility === "public") {
    namedInto = yield* resolvePublicScope(draft, path, scope);
    // Every public package is in the public scope: sync reports any other.
    if (nameScope !== undefined && nameScope !== namedInto) {
      return yield* new RepoError.OutsidePublicScope({
        given: nameScope,
        scope: namedInto,
        unscoped: name,
      });
    }
  } else if (nameScope === undefined || nameScope === privateScope) {
    namedInto = yield* resolvePrivateScope(draft, path);
  } else {
    // A private package may be named anywhere; nothing records the private scope it left.
    namedInto = nameScope;
  }
  const packageName = `${namedInto}/${name}`;

  // The template's own package name is the string to repoint, so templates are
  // free to name themselves anything without the CLI knowing about it.
  const templateManifestPath = path.join(template.dir, "package.json");
  const templateManifest = template.files.get("package.json");
  if (templateManifest === undefined) {
    return yield* new RepoError.MissingName({ path: templateManifestPath });
  }
  const templatePackageName = (yield* Manifest.decodeText(templateManifest, templateManifestPath))
    .manifest.name;
  if (templatePackageName === undefined) {
    return yield* new RepoError.MissingName({ path: templateManifestPath });
  }

  draft.copy(template.dir, packagePath);
  for (const pruned of template.pruned) {
    draft.remove(path.join(packagePath, pruned));
  }

  const copied = new Map<string, string>();
  for (const [file, contents] of template.files) {
    if (!Rename.hasExtension(file, Rename.TEMPLATE_EXTENSIONS)) {
      continue;
    }
    const renamed = contents.replaceAll(templatePackageName, packageName);
    copied.set(
      file,
      file === "tsconfig.json"
        ? BuildConfig.retargetExtends(renamed, template.dir, packagePath, path)
        : renamed,
    );
  }

  const manifestFile = path.join(packagePath, "package.json");
  const manifestText = copied.get("package.json") ?? templateManifest;
  const decoded = yield* Manifest.decodeText(manifestText, manifestFile);
  const member: Snapshot.Member = {
    dir: packagePath,
    kind: "package",
    ...decoded,
    buildConfig: copied.get(BuildConfig.BUILD_CONFIG),
  };
  if (visibility === "public") {
    yield* ensurePublishable(snapshot, member);
  }
  draft.addMember(member);
  for (const [file, contents] of copied) {
    if (contents !== template.files.get(file)) {
      yield* draft.write(path.join(packagePath, file), contents);
    }
  }

  if (visibility === "public") {
    yield* publish(draft, packagePath, path);
  }
  if (input.protect === true) {
    const current = SettingsBlock.protectedPackages(Packages.settingsOf(draft.snapshot()));
    yield* writeProtected(draft, path, [...current, packageName]);
  }
  return {
    steps: draft.steps(),
    findings: [],
    relinks: true,
    packageName,
    packagePath,
  } satisfies CreatePlan;
});

/**
 * The input to `remove`.
 *
 * @category models
 * @since 1.0.0
 */
export interface RemoveInput {
  /** The Repo as it is now. */
  readonly snapshot: Snapshot.Snapshot;
  /** The package's `package.json` name. */
  readonly name: Model.PackageRef;
}

/**
 * Plans deleting `packages/<name>`, then syncing.
 *
 * **Details**
 *
 * It refuses a name no package in `packages/` has, a protected package, and a
 * package any member still depends on.
 *
 * @category constructors
 * @since 1.0.0
 */
export const remove = Effect.fn("Plan.remove")(function* (input: RemoveInput) {
  const { snapshot } = input;
  const path = yield* Path.Path;
  const { member: target } = yield* findInPackages({ snapshot, path, input: input.name });
  const packagePath = target.dir;
  const packageName: string = input.name;
  if (SettingsBlock.isProtected(Packages.settingsOf(snapshot), packageName)) {
    return yield* new RepoError.ProtectedPackage({ packageName, invocation: "rk" });
  }
  const dependents = dependentsOf(snapshot, packageName, path);
  if (dependents.length > 0) {
    return yield* new RepoError.HasDependents({ packageName, dependents });
  }

  const draft = makeDraft(snapshot, path);
  draft.remove(packagePath);
  yield* draft.sync();
  return {
    steps: draft.steps(),
    findings: [],
    relinks: true,
    packageName,
    packagePath,
    wasPublic: !Packages.isPrivate(target),
  } satisfies RemovePlan;
});

/**
 * The plan `protect` or `unprotect` returns, with the names it changes and
 * those already as asked, each sorted.
 *
 * @category models
 * @since 1.0.0
 */
export interface ProtectionPlan extends Plan {
  /** The names the plan adds to, or removes from, `protectedPackages`. */
  readonly changed: ReadonlyArray<string>;
  /** The names that were already protected, or already not. */
  readonly unchanged: ReadonlyArray<string>;
}

/**
 * The input to `protect` and `unprotect`.
 *
 * @category models
 * @since 1.0.0
 */
export interface ProtectionInput {
  /** The Repo as it is now. */
  readonly snapshot: Snapshot.Snapshot;
  /** The packages' `package.json` names. */
  readonly names: ReadonlyArray<Model.PackageRef>;
}

/** `names` split by whether each is a change, both deduplicated and sorted. */
const splitNames = (names: ReadonlyArray<string>, isChange: (name: string) => boolean) => {
  const unique = [...new Set(names)].sort();
  return {
    changed: unique.filter(isChange),
    unchanged: unique.filter((name) => !isChange(name)),
  };
};

/**
 * Plans adding packages to the Repo's protected packages, which `pkg rm`
 * refuses.
 *
 * **Details**
 *
 * It writes only the root manifest, keeping the list sorted. It refuses a
 * name no package in `packages/` has. A name already protected is reported
 * unchanged; when every one is, the plan has no steps.
 *
 * @category constructors
 * @since 1.0.0
 */
export const protect = Effect.fn("Plan.protect")(function* (input: ProtectionInput) {
  const { snapshot } = input;
  const path = yield* Path.Path;
  for (const name of input.names) {
    yield* findInPackages({ snapshot, path, input: name });
  }
  const current = SettingsBlock.protectedPackages(Packages.settingsOf(snapshot));
  const { changed, unchanged } = splitNames(input.names, (name) => !current.includes(name));
  const draft = makeDraft(snapshot, path);
  if (changed.length > 0) {
    yield* writeProtected(draft, path, [...current, ...changed]);
  }
  return {
    steps: draft.steps(),
    findings: [],
    relinks: false,
    changed,
    unchanged,
  } satisfies ProtectionPlan;
});

/**
 * Plans taking packages out of the Repo's protected packages.
 *
 * **Details**
 *
 * It writes only the root manifest. A name no package has is removed like any
 * other, so a stale entry can be cleaned. A name not protected is reported
 * unchanged; when none is, the plan has no steps.
 *
 * @category constructors
 * @since 1.0.0
 */
export const unprotect = Effect.fn("Plan.unprotect")(function* (input: ProtectionInput) {
  const { snapshot } = input;
  const path = yield* Path.Path;
  const current = SettingsBlock.protectedPackages(Packages.settingsOf(snapshot));
  const { changed, unchanged } = splitNames(input.names, (name) => current.includes(name));
  const draft = makeDraft(snapshot, path);
  if (changed.length > 0) {
    yield* writeProtected(
      draft,
      path,
      current.filter((name) => !changed.includes(name)),
    );
  }
  return {
    steps: draft.steps(),
    findings: [],
    relinks: false,
    changed,
    unchanged,
  } satisfies ProtectionPlan;
});

/**
 * The field `addDependency` writes a Repo dependency into: there is no
 * optional one, since a package in the Repo is never missing.
 *
 * @category models
 * @since 1.0.0
 */
export type AddableField = Exclude<Manifest.DependencyField, "optionalDependencies">;

/** The manifest was already as asked: nothing to do. */
const Unchanged = Schema.TaggedStruct("Unchanged", {});

/**
 * What `addDependency` does to the target's manifest, as Results report it too.
 *
 * @category schemas
 * @since 1.0.0
 */
export const AddChange = Schema.Union([
  /** The dependency is new to the target. */
  Schema.TaggedStruct("Added", { field: Manifest.DependencyField }),
  /** The dependency moved to `to` from the other fields that listed it. */
  Schema.TaggedStruct("Moved", {
    from: Schema.NonEmptyArray(Manifest.DependencyField),
    to: Manifest.DependencyField,
  }),
  Unchanged,
]).pipe(Schema.toTaggedUnion("_tag"));
/**
 * What `addDependency` does to the target's manifest.
 *
 * @category models
 * @since 1.0.0
 */
export type AddChange = typeof AddChange.Type;

/**
 * What `removeDependency` does to the target's manifest, as Results report it too.
 *
 * @category schemas
 * @since 1.0.0
 */
export const RemoveChange = Schema.Union([
  /** The dependency is gone from every field that listed it. */
  Schema.TaggedStruct("Removed", { fields: Schema.NonEmptyArray(Manifest.DependencyField) }),
  Unchanged,
]).pipe(Schema.toTaggedUnion("_tag"));
/**
 * What `removeDependency` does to the target's manifest.
 *
 * @category models
 * @since 1.0.0
 */
export type RemoveChange = typeof RemoveChange.Type;

/**
 * What every dependency plan says about its two parties: the package whose
 * manifest changes, and the dependency.
 *
 * @category models
 * @since 1.0.0
 */
export interface DependencyParties {
  /** The package whose manifest changes. */
  readonly target: PackageTarget;
  /** Whether the target is published to npm. */
  readonly targetVisibility: Model.Visibility;
  /** The dependency's name. */
  readonly dependency: string;
}

/**
 * The plan `addDependency` returns.
 *
 * @category models
 * @since 1.0.0
 */
export interface AddDependencyPlan extends Plan, DependencyParties {
  /** Whether the dependency is published to npm. */
  readonly dependencyVisibility: Model.Visibility;
  /** What changes in the target's manifest. */
  readonly change: AddChange;
}

/**
 * The plan `removeDependency` returns.
 *
 * @category models
 * @since 1.0.0
 */
export interface RemoveDependencyPlan extends Plan, DependencyParties {
  /** What changes in the target's manifest. */
  readonly change: RemoveChange;
}

/**
 * The input to `addDependency`.
 *
 * @category models
 * @since 1.0.0
 */
export interface AddDependencyInput {
  /** The Repo as it is now. */
  readonly snapshot: Snapshot.Snapshot;
  /** The package in `apps/` or `packages/` that gains the dependency. */
  readonly target: Model.PackageRef;
  /** The package in `packages/` it depends on. */
  readonly dependency: Model.PackageRef;
  /** The field to list it in. */
  readonly field: AddableField;
}

const visibilityOf = (member: Snapshot.Member): Model.Visibility =>
  Packages.isPrivate(member) ? "private" : "public";

/** The entry from npm among `entries`, which neither planner touches. */
const npmEntryIn = (entries: ReturnType<typeof RepoDependencies.entriesFor>) =>
  entries.find(({ specifier }) => !RepoDependencies.isRepoSpecifier(specifier));

/** What a dependency plan says about its two parties. */
const partiesOf = (options: {
  readonly target: RepoDependencies.Candidate;
  readonly dependency: string;
}) => ({
  target: { packageName: options.target.name, packagePath: options.target.member.dir },
  targetVisibility: visibilityOf(options.target.member),
  dependency: options.dependency,
});

/** The plan fields of a dependency plan that changes nothing. */
const changesNothing = { steps: [], findings: [], relinks: false } as const;

/** Write the target's new manifest into a draft, and sync the Repo as it leaves it. */
const planManifest = Effect.fnUntraced(function* (options: {
  readonly snapshot: Snapshot.Snapshot;
  readonly path: Path.Path;
  readonly member: Snapshot.Member;
  readonly json: Manifest.JsonObject;
}) {
  const { snapshot, path, member, json } = options;
  const draft = makeDraft(snapshot, path);
  yield* draft.write(Packages.manifestPath({ path, member }), Json.serialize(json));
  yield* draft.sync();
  return draft.steps();
});

/**
 * Plans listing `dependency` as a Repo dependency of `target`, in `field`
 * alone, then syncing so build references follow.
 *
 * **Details**
 *
 * The entry is written with `workspace:*`, or `workspace:^` in
 * `peerDependencies`, where an exact version would make the consumer match it
 * exactly. One the target lists in another
 * field moves to `field`. One already in `field`, and only there, gives a
 * plan that changes nothing. It refuses, before anything is written:
 *
 * - a target that isn't a package in `apps/` or `packages/`, and a dependency
 *   that isn't one in `packages/`, with `UnknownPackage`, or `AppAsDependency`
 *   for an app;
 * - a package depending on itself, with `SelfDependency`;
 * - a dependency the target installs from npm, with `InstalledFromNpm`;
 * - a public target and a private dependency in a field its consumers install,
 *   with `PrivateDependency`;
 * - a cycle through `dependencies` and `peerDependencies`, with `DependencyCycle`.
 *
 * @category constructors
 * @since 1.0.0
 */
export const addDependency = Effect.fn("Plan.addDependency")(function* (input: AddDependencyInput) {
  const { snapshot, field } = input;
  const path = yield* Path.Path;
  const target = yield* RepoDependencies.find({
    snapshot,
    path,
    side: "target",
    name: input.target,
  });
  // Before the lookup, so an app named as its own dependency is told so, not that apps can't be one.
  if (input.dependency === target.name) {
    return yield* new RepoError.SelfDependency({ packageName: target.name });
  }
  const dependency = yield* RepoDependencies.find({
    snapshot,
    path,
    side: "dependency",
    name: input.dependency,
  });
  const entries = RepoDependencies.entriesFor({
    manifest: target.member.manifest,
    name: dependency.name,
  });
  const npmEntry = npmEntryIn(entries);
  if (npmEntry !== undefined) {
    return yield* new RepoError.InstalledFromNpm({
      target: target.name,
      dependency: dependency.name,
      specifier: npmEntry.specifier,
      operation: "add",
    });
  }
  const parties = {
    ...partiesOf({ target, dependency: dependency.name }),
    dependencyVisibility: visibilityOf(dependency.member),
  };
  if (entries.length === 1 && entries[0]?.field === field) {
    return {
      ...changesNothing,
      ...parties,
      change: AddChange.cases.Unchanged.make({}),
    } satisfies AddDependencyPlan;
  }
  const consumersInstall = Dependencies.BUILD_DEPENDENCY_FIELDS.includes(field);
  if (
    consumersInstall &&
    parties.targetVisibility === "public" &&
    parties.dependencyVisibility === "private"
  ) {
    return yield* new RepoError.PrivateDependency({
      target: target.name,
      dependency: dependency.name,
    });
  }
  const cycle = consumersInstall
    ? RepoDependencies.cycleThrough({ snapshot, target: target.name, dependency: dependency.name })
    : undefined;
  if (cycle !== undefined) {
    return yield* new RepoError.DependencyCycle({ cycle });
  }

  const steps = yield* planManifest({
    snapshot,
    path,
    member: target.member,
    json: RepoDependencies.withEntry({
      json: target.member.json,
      name: dependency.name,
      field,
      specifier: RepoDependencies.specifierFor(field),
    }),
  });
  const [first, ...rest] = entries.map((entry) => entry.field).filter((other) => other !== field);
  return {
    steps,
    findings: [],
    relinks: true,
    ...parties,
    change:
      first === undefined
        ? AddChange.cases.Added.make({ field })
        : AddChange.cases.Moved.make({ from: [first, ...rest], to: field }),
  } satisfies AddDependencyPlan;
});

/**
 * The input to `removeDependency`.
 *
 * @category models
 * @since 1.0.0
 */
export interface RemoveDependencyInput {
  /** The Repo as it is now. */
  readonly snapshot: Snapshot.Snapshot;
  /** The package in `apps/` or `packages/` that loses the dependency. */
  readonly target: Model.PackageRef;
  /** The dependency's name, which no package in the Repo need have. */
  readonly dependency: Model.PackageRef;
}

/**
 * Plans removing `dependency` from every field of `target` that lists it as a
 * Repo dependency, then syncing so build references follow.
 *
 * **Details**
 *
 * Only the target is looked up: a dependency on a name no package in the Repo
 * has is removed like any other, which is how to act on the `sync` finding
 * for one. One the target doesn't list gives a plan that changes nothing. It
 * refuses a target that isn't a package in `apps/` or `packages/`, with
 * `UnknownPackage`, and a dependency the target installs from npm, with
 * `InstalledFromNpm`.
 *
 * @category constructors
 * @since 1.0.0
 */
export const removeDependency = Effect.fn("Plan.removeDependency")(function* (
  input: RemoveDependencyInput,
) {
  const { snapshot } = input;
  const path = yield* Path.Path;
  const target = yield* RepoDependencies.find({
    snapshot,
    path,
    side: "target",
    name: input.target,
  });
  const dependencyName: string = input.dependency;
  const entries = RepoDependencies.entriesFor({
    manifest: target.member.manifest,
    name: dependencyName,
  });
  const npmEntry = npmEntryIn(entries);
  if (npmEntry !== undefined) {
    return yield* new RepoError.InstalledFromNpm({
      target: target.name,
      dependency: dependencyName,
      specifier: npmEntry.specifier,
      operation: "rm",
    });
  }
  const parties = partiesOf({ target, dependency: dependencyName });
  const [first, ...rest] = entries.map((entry) => entry.field);
  if (first === undefined) {
    return {
      ...changesNothing,
      ...parties,
      change: RemoveChange.cases.Unchanged.make({}),
    } satisfies RemoveDependencyPlan;
  }
  const steps = yield* planManifest({
    snapshot,
    path,
    member: target.member,
    json: RepoDependencies.withoutEntry({ json: target.member.json, name: dependencyName }),
  });
  return {
    steps,
    findings: [],
    relinks: true,
    ...parties,
    change: RemoveChange.cases.Removed.make({ fields: [first, ...rest] }),
  } satisfies RemoveDependencyPlan;
});
