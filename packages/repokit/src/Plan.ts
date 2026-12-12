/**
 * The core of every package operation.
 *
 * A planner reads the Repo through `Members` and holds what carries the
 * operation out in CliKit's Draft, for its command to commit. What it returns
 * is what it decided, such as the new package's name. Every refusal happens
 * before it holds anything, so a command can ask for what was missing and plan
 * again, and a commit only fails when the disk or a tool does.
 *
 * Each but `create` of a private package ends by writing what `check` would, so
 * it leaves nothing for a check to fix.
 *
 * Paths are absolute inside, under the Repo's real root, and relative only
 * at the edges: in text written into config files (relative, with `/`), and in
 * messages shown to people (relative to the root). Planners take the platform's
 * `Path` service from context, the same one the disk work uses.
 *
 * @since 1.0.0
 */
import { Data, Effect, Path, Schema } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as Manifest from "./Manifest.ts";
import * as Members from "./Members.ts";
import * as Rename from "./internal/rename.ts";
import type * as Model from "./Model.ts";
import * as RepoError from "./RepoError.ts";
import type * as Snapshot from "./Snapshot.ts";
import * as Settings from "./Settings.ts";
import * as BuildConfig from "./internal/build-config.ts";
import * as Dependencies from "./internal/dependencies.ts";
import * as Json from "./internal/json.ts";
import * as Packages from "./internal/packages.ts";
import * as PublishFields from "./internal/publish-fields.ts";
import * as RepoDependencies from "./internal/repo-dependencies.ts";
import * as SourceImports from "./internal/source-imports.ts";
import * as SettingsBlock from "./internal/settings-block.ts";

/** Something that needs a decision, as a check reports it to `Findings`. */
type Finding = Omit<Findings.Finding, "fixable">;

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
 * The steps that carry out an operation.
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
 *   steps: [Plan.Step.Create({ path: "/repo/packages/widget/package.json", contents: "{}" })],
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
 * What `create` decided: the package it creates.
 *
 * @category models
 * @since 1.0.0
 */
export interface CreatePlan extends PackageTarget {}

/**
 * What `makePublic` decided: the package's name before and after the rename.
 *
 * @category models
 * @since 1.0.0
 */
export interface MakePublicPlan {
  /** The package's name before, in the private scope. */
  readonly from: string;
  /** The package's name after, in the public scope. */
  readonly to: string;
}

/**
 * What `remove` decided: the package it removes.
 *
 * @category models
 * @since 1.0.0
 */
export interface RemovePlan extends PackageTarget {
  /** A public package may also be on npm, which removing it here leaves untouched. */
  readonly wasPublic: boolean;
}

/**
 * The problem `check` reports when the Repo has public packages and no public
 * scope set.
 *
 * @category constants
 * @since 1.0.0
 */
export const PUBLIC_SCOPE_UNSET = `public packages exist but ${SettingsBlock.asWritten("publicScope")} is not set; set it to your npm scope, as ${SettingsBlock.asWritten("publicScope", "@your-scope")}`;

const dependentsOf = (
  { members, path }: Packages.InRepo,
  name: string,
): ReadonlyArray<{ readonly path: string; readonly field: string }> =>
  members.flatMap((member) =>
    Dependencies.ALL_DEPENDENCY_FIELDS.filter(
      (field) => name in (member.manifest[field] ?? {}),
    ).map((field) => ({ path: Packages.manifestPath({ path, member }), field })),
  );

/** Sync never deletes, so what a private package should not carry is reported instead. */
const privateLeftovers = (member: Members.Member, path: Path.Path): ReadonlyArray<Finding> => {
  const leftovers: Array<Finding> = [];
  const advice = "delete it or make the package public";
  if (member.buildConfig !== undefined) {
    leftovers.push({
      location: path.join(member.dir, BuildConfig.BUILD_CONFIG),
      problem: `private package has a build config; ${advice}`,
    });
  }
  if (member.manifest.publishConfig !== undefined) {
    leftovers.push({
      location: Packages.manifestPath({ path, member }),
      problem: `private package has publishConfig; ${advice}`,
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
  readonly member: Members.Member;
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
        location: Packages.manifestPath({ path, member }),
        problem: `${field} has ${name} (${specifier}), but no package in the Repo is named that; ${advice}`,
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

/** A file a planner writes. */
interface Write {
  /** Absolute. */
  readonly path: string;
  readonly contents: string;
}

/**
 * What brings every package in line with the Repo: the files to write, which
 * can be derived, and what needs a decision.
 */
const outOfPlace = (repo: Packages.InRepo, fragments: Members.Fragments) => {
  const { root, members, path } = repo;
  const byName = new Map(
    members.flatMap((member) =>
      member.manifest.name === undefined ? [] : [[member.manifest.name, member] as const],
    ),
  );
  const scope = SettingsBlock.publicScope(Packages.settingsOf(members));
  const writes: Array<Write> = [];
  const findings: Array<Finding> = [];
  const names = new Set(byName.keys());
  for (const member of members) {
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
        writes.push({ path: manifest, contents: Json.serialize(withImports) });
      }
      continue;
    }
    // After the merge, which may add the `exports` that call for `imports`.
    const json = SourceImports.withSourceImports(
      PublishFields.withPublishFields(member.json, fragments.manifest),
    );
    if (JSON.stringify(json) !== JSON.stringify(member.json)) {
      writes.push({ path: manifest, contents: Json.serialize(json) });
    }
    // The scope is the single source of truth once set; moving a package into it is a rename, by hand.
    const name = member.manifest.name;
    if (scope !== undefined && name !== undefined && !name.startsWith(`${scope}/`)) {
      findings.push({ location: manifest, problem: outsideScope(name, scope) });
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
          location: manifest,
          problem: `depends on private package ${name}; make ${name} public, or drop the dependency`,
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
    const buildConfig = member.buildConfig ?? fragments.buildConfig;
    const referencesStale =
      JSON.stringify(BuildConfig.referencesIn(buildConfig)) !== JSON.stringify(references);
    if (member.buildConfig === undefined || referencesStale) {
      writes.push({
        path: buildConfigPath,
        contents: BuildConfig.spliceReferences(buildConfig, references),
      });
    }
  }
  const anyPublic = members.some((m) => m.kind !== "root" && !Packages.isPrivate(m));
  if (anyPublic && scope === undefined) {
    findings.push({
      location: path.join(root, "package.json"),
      problem: PUBLIC_SCOPE_UNSET,
    });
  }
  return { writes, findings };
};

/** Holds what can be derived for the Repo as the run has left it, and returns what can't. */
const sync = Effect.fnUntraced(function* () {
  const draft = yield* Draft.Draft;
  const { fragments } = yield* Members.Members;
  const { writes, findings } = outOfPlace(yield* Packages.current, fragments);
  yield* Effect.forEach(writes, (write) => draft.writeFileString(write.path, write.contents), {
    discard: true,
  });
  return findings;
});

/**
 * Checks every package's manifest and build config against the Repo: holds
 * what can be derived in the Draft, and reports the rest to `Findings`.
 *
 * **Details**
 *
 * A package with `exports` has the `#src/*` import its tests use. A public
 * package also carries the publish fields, and a build config referencing
 * each public package in the Repo it builds against. What needs a decision,
 * such as a private package that still carries publish fields, is reported,
 * since a check never deletes.
 *
 * **Example** (Checking the Repo)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as Draft from "@camocado/clikit/Draft"
 * import * as Plan from "@camocado/repokit/Plan"
 *
 * const fix = Effect.gen(function* () {
 *   const draft = yield* Draft.Draft
 *   yield* Plan.check()
 *   return yield* draft.commit
 * })
 * ```
 *
 * @category checks
 * @since 1.0.0
 */
export const check = Effect.fn("Plan.check")(function* () {
  const { report } = yield* Findings.Findings;
  yield* Effect.forEach(yield* sync(), report, { discard: true });
});

/** Holds a member's new manifest. */
const writeManifest = Effect.fnUntraced(function* (
  member: Members.Member,
  json: Manifest.JsonObject,
) {
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  yield* draft.writeFileString(Packages.manifestPath({ path, member }), Json.serialize(json));
});

const recordSettings = Effect.fnUntraced(function* (recorded: SettingsBlock.Recorded) {
  const { members } = yield* Packages.current;
  const root = members.find((member) => member.kind === "root");
  if (root === undefined) {
    return yield* new RepoError.PackageNotFound({ dir: "package.json" });
  }
  yield* writeManifest(root, SettingsBlock.record(root.json, recorded));
});

/** The scope a package is named into, and the settings to record when the Repo's named none. */
interface ResolvedScope {
  readonly scope: Settings.Scope;
  readonly toRecord?: SettingsBlock.Recorded;
}

/**
 * The scope a public package is named into: the Repo's own, or `given` when
 * the Repo has none yet, to be recorded as its public scope.
 */
const resolvePublicScope = Effect.fnUntraced(function* (
  { members }: Packages.InRepo,
  given: Settings.Scope | undefined,
) {
  const configured = SettingsBlock.publicScope(Packages.settingsOf(members));
  if (given === undefined) {
    return { scope: configured ?? (yield* new RepoError.ScopeUnset()) } satisfies ResolvedScope;
  }
  if (configured === undefined) {
    return { scope: given, toRecord: { publicScope: given } } satisfies ResolvedScope;
  }
  return configured === given
    ? ({ scope: configured } satisfies ResolvedScope)
    : yield* new RepoError.ScopeMismatch({ configured, given });
});

/** The scope a private package is named into, to be recorded when the Repo's settings name none. */
const resolvePrivateScope = ({ members }: Packages.InRepo): ResolvedScope => {
  const settings = Packages.settingsOf(members);
  const scope = SettingsBlock.privateScope(settings);
  return settings.privateScope === undefined
    ? { scope, toRecord: { privateScope: scope } }
    : { scope };
};

/** The package in `packages/` a person named by its `package.json` name. */
const findInPackages = (repo: Packages.InRepo, input: Model.PackageRef) =>
  Packages.find({
    ...repo,
    input,
    dirs: [Packages.PACKAGES_DIR],
    where: `${Packages.PACKAGES_DIR}/`,
  });

/** Refuse a member that would publish against a private package. */
const ensurePublishable = ({ members }: Packages.InRepo, member: Members.Member) => {
  const byName = new Map(members.map((m) => [m.manifest.name, m]));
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
const publish = Effect.fnUntraced(function* (dir: string) {
  const { members } = yield* Packages.current;
  const member = members.find((m) => m.dir === dir);
  if (member === undefined) {
    return yield* new RepoError.PackageNotFound({ dir: dir });
  }
  const { private: _private, ...json } = member.json;
  yield* writeManifest(member, json);
  yield* sync();
});

/**
 * The input to `makePublic`.
 *
 * @category models
 * @since 1.0.0
 */
export interface MakePublicInput {
  /** The package's `package.json` name. */
  readonly name: Model.PackageRef;
  /** Names a scope for a repo that has none yet; the plan then records it. */
  readonly scope?: Settings.Scope | undefined;
  /**
   * Every source file on the disk the rename may touch, absolute, read only
   * once nothing is refused. Their text is read through the Draft.
   */
  readonly sources: Effect.Effect<ReadonlyArray<string>, RepoError.FileSystemFailed>;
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
  const draft = yield* Draft.Draft;
  const repo = yield* Packages.current;
  const { member: target, folder } = yield* findInPackages(repo, input.name);
  const dir = target.dir;
  if (!Packages.isPrivate(target)) {
    return yield* new RepoError.RefusedAlreadyPublic({ dir: dir });
  }
  const { scope, toRecord } = yield* resolvePublicScope(repo, input.scope);
  yield* ensurePublishable(repo, target);
  // Found by its name, so this is it.
  const from: string = input.name;
  const to = `${scope}/${from.split("/").pop() ?? folder}`;

  if (toRecord !== undefined) {
    yield* recordSettings(toRecord);
  }
  // Less what the run has removed, which is still on the disk until it commits.
  for (const file of yield* Effect.filter(yield* input.sources, draft.exists)) {
    const contents = yield* draft.readFileString(file);
    const renamed = Rename.inText(contents, from, to);
    if (renamed !== contents) {
      yield* draft.writeFileString(file, renamed);
    }
  }
  yield* publish(dir);
  return { from, to } satisfies MakePublicPlan;
});

/**
 * The input to `create`.
 *
 * @category models
 * @since 1.0.0
 */
export interface CreateInput {
  /** The template to copy. */
  readonly template: Snapshot.Template;
  /** The new package's name: its directory under `packages/`, and the scope it was given in, if any. */
  readonly name: Model.NewPackageName;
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
 * directory that is already there, and a public package named outside the
 * public scope. A private package named in a scope of its own keeps it, and
 * the settings record nothing.
 *
 * @category constructors
 * @since 1.0.0
 */
export const create = Effect.fn("Plan.create")(function* (input: CreateInput) {
  const { template, visibility } = input;
  const { name, scope: nameScope } = input.name;
  const draft = yield* Draft.Draft;
  const repo = yield* Packages.current;
  const { path } = repo;
  const packagePath = path.join(repo.root, Packages.PACKAGES_DIR, name);
  // A directory that is not a package in the Repo still blocks the copy.
  if (yield* draft.exists(packagePath)) {
    return yield* new RepoError.AlreadyExists({ dir: packagePath });
  }
  const privateScope = SettingsBlock.privateScope(Packages.settingsOf(repo.members));
  let resolved: ResolvedScope;
  if (visibility === "public") {
    resolved = yield* resolvePublicScope(repo, input.scope);
    // Every public package is in the public scope: `check` reports any other.
    if (nameScope !== undefined && nameScope !== resolved.scope) {
      return yield* new RepoError.OutsidePublicScope({
        given: nameScope,
        scope: resolved.scope,
        unscoped: name,
      });
    }
  } else if (nameScope === undefined || nameScope === privateScope) {
    resolved = resolvePrivateScope(repo);
  } else {
    // A private package may be named anywhere; nothing records the private scope it left.
    resolved = { scope: nameScope };
  }
  const packageName = `${resolved.scope}/${name}`;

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

  if (visibility === "public") {
    const manifestFile = path.join(packagePath, "package.json");
    const decoded = yield* Manifest.decodeText(
      copied.get("package.json") ?? templateManifest,
      manifestFile,
    );
    yield* ensurePublishable(repo, {
      dir: packagePath,
      kind: "package",
      ...decoded,
      buildConfig: copied.get(BuildConfig.BUILD_CONFIG),
    });
  }

  const members = yield* Members.Members;
  yield* draft.copy(template.dir, packagePath);
  yield* members.add(packagePath);
  for (const pruned of template.pruned) {
    yield* draft.remove(path.join(packagePath, pruned));
  }
  if (resolved.toRecord !== undefined) {
    yield* recordSettings(resolved.toRecord);
  }
  for (const [file, contents] of copied) {
    if (contents !== template.files.get(file)) {
      yield* draft.writeFileString(path.join(packagePath, file), contents);
    }
  }
  if (visibility === "public") {
    yield* publish(packagePath);
  }
  return { packageName, packagePath } satisfies CreatePlan;
});

/**
 * The input to `remove`.
 *
 * @category models
 * @since 1.0.0
 */
export interface RemoveInput {
  /** The package's `package.json` name. */
  readonly name: Model.PackageRef;
}

/**
 * Plans deleting `packages/<name>`, then syncing.
 *
 * **Details**
 *
 * It refuses a name no package in `packages/` has, and a package any member
 * still depends on.
 *
 * @category constructors
 * @since 1.0.0
 */
export const remove = Effect.fn("Plan.remove")(function* (input: RemoveInput) {
  const draft = yield* Draft.Draft;
  const repo = yield* Packages.current;
  const { member: target } = yield* findInPackages(repo, input.name);
  const packagePath = target.dir;
  const packageName: string = input.name;
  const dependents = dependentsOf(repo, packageName);
  if (dependents.length > 0) {
    return yield* new RepoError.HasDependents({ packageName, dependents });
  }

  yield* draft.remove(packagePath);
  yield* sync();
  return {
    packageName,
    packagePath,
    wasPublic: !Packages.isPrivate(target),
  } satisfies RemovePlan;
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
 * What `addDependency` decided.
 *
 * @category models
 * @since 1.0.0
 */
export interface AddDependencyPlan extends DependencyParties {
  /** Whether the dependency is published to npm. */
  readonly dependencyVisibility: Model.Visibility;
  /** What changes in the target's manifest. */
  readonly change: AddChange;
}

/**
 * What `removeDependency` decided.
 *
 * @category models
 * @since 1.0.0
 */
export interface RemoveDependencyPlan extends DependencyParties {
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
  /** The package in `apps/` or `packages/` that gains the dependency. */
  readonly target: Model.PackageRef;
  /** The package in `packages/` it depends on. */
  readonly dependency: Model.PackageRef;
  /** The field to list it in. */
  readonly field: AddableField;
}

const visibilityOf = (member: Members.Member): Model.Visibility =>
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

/**
 * Plans listing `dependency` as a Repo dependency of `target`, in `field`
 * alone, then syncing so build references follow.
 *
 * **Details**
 *
 * The entry is written with `workspace:*`, or `workspace:^` in
 * `peerDependencies`, where an exact version would make the consumer match it
 * exactly. One the target lists in another
 * field moves to `field`. One already in `field`, and only there, holds
 * nothing. It refuses:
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
  const { field } = input;
  const repo = yield* Packages.current;
  const target = yield* RepoDependencies.find({
    ...repo,
    side: "target",
    name: input.target,
  });
  // Before the lookup, so an app named as its own dependency is told so, not that apps can't be one.
  if (input.dependency === target.name) {
    return yield* new RepoError.SelfDependency({ packageName: target.name });
  }
  const dependency = yield* RepoDependencies.find({
    ...repo,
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
    return { ...parties, change: AddChange.cases.Unchanged.make({}) } satisfies AddDependencyPlan;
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
    ? RepoDependencies.cycleThrough({
        members: repo.members,
        target: target.name,
        dependency: dependency.name,
      })
    : undefined;
  if (cycle !== undefined) {
    return yield* new RepoError.DependencyCycle({ cycle });
  }

  yield* writeManifest(
    target.member,
    RepoDependencies.withEntry({
      json: target.member.json,
      name: dependency.name,
      field,
      specifier: RepoDependencies.specifierFor(field),
    }),
  );
  yield* sync();
  const [first, ...rest] = entries.map((entry) => entry.field).filter((other) => other !== field);
  return {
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
 * has is removed like any other, which is how to act on the `check` finding
 * for one. One the target doesn't list holds nothing. It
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
  const repo = yield* Packages.current;
  const target = yield* RepoDependencies.find({
    ...repo,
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
      ...parties,
      change: RemoveChange.cases.Unchanged.make({}),
    } satisfies RemoveDependencyPlan;
  }
  yield* writeManifest(
    target.member,
    RepoDependencies.withoutEntry({ json: target.member.json, name: dependencyName }),
  );
  yield* sync();
  return {
    ...parties,
    change: RemoveChange.cases.Removed.make({ fields: [first, ...rest] }),
  } satisfies RemoveDependencyPlan;
});
