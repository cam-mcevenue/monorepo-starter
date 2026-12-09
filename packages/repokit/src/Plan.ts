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

const recordSettings = Effect.fnUntraced(function* (
  draft: Draft,
  path: Path.Path,
  recorded: SettingsBlock.Recorded,
) {
  const root = draft.snapshot().members.find((member) => member.kind === "root");
  if (root === undefined) {
    return yield* new RepoError.PackageNotFound({ dir: "package.json" });
  }
  const file = Packages.manifestPath({ path, member: root });
  // Read through the draft: an earlier step may already have written the root manifest.
  const current = draft.read(file);
  const json = current === undefined ? root.json : (yield* Manifest.decodeText(current, file)).json;
  yield* draft.write(file, Json.serialize(SettingsBlock.record(json, recorded)));
});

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
  /** The directory name under `packages/`. */
  readonly name: Model.PackageName;
  /** Names a scope for a repo that has none yet; the plan then records it. */
  readonly scope?: Settings.Scope | undefined;
}

/**
 * Plans making `packages/<name>` public.
 *
 * **Details**
 *
 * It renames the package into the Repo's public scope in every source file and
 * manifest, drops `private`, and syncs. It refuses a directory that isn't a
 * package, a package that is already public, and one that depends on private
 * packages.
 *
 * @category constructors
 * @since 1.0.0
 */
export const makePublic = Effect.fn("Plan.makePublic")(function* (input: MakePublicInput) {
  const { snapshot, sources, name, scope } = input;
  const path = yield* Path.Path;
  const dir = path.join(snapshot.root, Packages.PACKAGES_DIR, name);
  const target = snapshot.members.find((member) => member.dir === dir);
  if (target === undefined) {
    return yield* new RepoError.PackageNotFound({ dir: dir });
  }
  if (!Packages.isPrivate(target)) {
    return yield* new RepoError.RefusedAlreadyPublic({ dir: dir });
  }
  const draft = makeDraft(snapshot, path);
  const resolved = yield* resolvePublicScope(draft, path, scope);
  yield* ensurePublishable(snapshot, target);
  const from = target.manifest.name;
  if (from === undefined) {
    return yield* new RepoError.MissingName({
      path: Packages.manifestPath({ path, member: target }),
    });
  }
  const to = `${resolved}/${from.split("/").pop() ?? name}`;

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
  /** The new package's directory name under `packages/`. */
  readonly name: Model.PackageName;
  /** Whether the new package is published to npm. */
  readonly visibility: Model.Visibility;
  /** Names a scope for a repo that has none yet; the plan then records it. */
  readonly scope?: Settings.Scope | undefined;
}

/**
 * Plans copying a template to `packages/<name>`.
 *
 * **Details**
 *
 * The copy repoints the template's own package name at the new one, and its
 * tsconfig `extends` at the new depth. A public package is named into the scope
 * as it is copied, then published exactly as `makePublic` would. It refuses a
 * directory that is already there.
 *
 * @category constructors
 * @since 1.0.0
 */
export const create = Effect.fn("Plan.create")(function* (input: CreateInput) {
  const { snapshot, template, name, visibility, scope } = input;
  const path = yield* Path.Path;
  const packagePath = path.join(snapshot.root, Packages.PACKAGES_DIR, name);
  if (snapshot.members.some((member) => member.dir === packagePath)) {
    return yield* new RepoError.AlreadyExists({ dir: packagePath });
  }
  const draft = makeDraft(snapshot, path);
  const packageName =
    visibility === "public"
      ? `${yield* resolvePublicScope(draft, path, scope)}/${name}`
      : `${yield* resolvePrivateScope(draft, path)}/${name}`;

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
  /** The directory name under `packages/`. */
  readonly name: Model.PackageName;
}

/**
 * Plans deleting `packages/<name>`, then syncing.
 *
 * **Details**
 *
 * It refuses a protected name, a directory that isn't a package in the Repo, and
 * a package any member still depends on.
 *
 * @category constructors
 * @since 1.0.0
 */
export const remove = Effect.fn("Plan.remove")(function* (input: RemoveInput) {
  const { snapshot, name } = input;
  const path = yield* Path.Path;
  const packagePath = path.join(snapshot.root, Packages.PACKAGES_DIR, name);
  const settings = Packages.settingsOf(snapshot);
  if (SettingsBlock.isProtected(settings, name)) {
    return yield* new RepoError.ProtectedPackage({ dir: packagePath });
  }
  const target = snapshot.members.find((member) => member.dir === packagePath);
  if (target === undefined) {
    return yield* new RepoError.PackageNotFound({ dir: packagePath });
  }
  const packageName = target.manifest.name ?? `${SettingsBlock.privateScope(settings)}/${name}`;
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
