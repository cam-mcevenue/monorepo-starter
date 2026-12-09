/**
 * The errors repokit raises: reading the Repo, naming its packages, planning
 * changes to it, and the filesystem and processes underneath.
 *
 * Each is a plain `Schema.TaggedError` with a plain-text `message` built from
 * its fields, which it also gives as Effect's `userMessage`, so `Command.run`
 * prints it under its `ERROR` heading. All exit 1, Effect's default.
 *
 * @since 1.0.0
 */
import { Effect, Predicate, Schema, type PlatformError } from "effect";
import { CliError } from "effect/cli";
import * as Change from "./Change.ts";
import * as Settings from "./Settings.ts";

/**
 * How to write a valid package name, shown wherever a name is rejected:
 * at the prompt as well as after it.
 *
 * @category constants
 * @since 1.0.0
 */
export const nameHint = "use lowercase kebab-case, e.g. my-package";

/**
 * A package name that isn't lowercase kebab-case.
 *
 * **Details**
 *
 * `Model.decodePackageName` fails with it.
 *
 * **Example** (The printed message)
 *
 * ```ts
 * import * as RepoError from "@camocado/repokit/RepoError"
 *
 * new RepoError.InvalidName({ input: "My_Package" }).message
 * // => "My_Package is not a valid package name — use lowercase kebab-case, e.g. my-package"
 * ```
 *
 * @category errors
 * @since 1.0.0
 */
export class InvalidName extends Schema.TaggedError<
  InvalidName,
  { readonly brand: unique symbol }
>()("InvalidName", {
  /** The name as it was given. */
  input: Schema.String,
}) {
  override get message() {
    return `${this.input} is not a valid package name — ${nameHint}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * An npm scope that isn't a lowercase name such as `@your-org`.
 *
 * **Details**
 *
 * `Model.decodeScope` fails with it.
 *
 * @category errors
 * @since 1.0.0
 */
export class InvalidScope extends Schema.TaggedError<
  InvalidScope,
  { readonly brand: unique symbol }
>()("InvalidScope", {
  /** The scope as it was given. */
  input: Schema.String,
}) {
  override get message() {
    return `${this.input} is not a valid scope — use a lowercase name such as @your-org`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * No directory at or above the start holds the file that marks a Repo root.
 *
 * @category errors
 * @since 1.0.0
 */
export class NoRepoRoot extends Schema.TaggedError<NoRepoRoot, { readonly brand: unique symbol }>()(
  "NoRepoRoot",
  {
    /** The file that marks a repo root. */
    marker: Schema.String,
    /** The directory the search started in. */
    start: Schema.String,
  },
) {
  override get message() {
    return `Could not find ${this.marker} in ${this.start} or any parent directory`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A template name that isn't one of the Repo's templates.
 *
 * **Details**
 *
 * Its message lists the templates there are.
 *
 * @category errors
 * @since 1.0.0
 */
export class UnknownTemplate extends Schema.TaggedError<
  UnknownTemplate,
  { readonly brand: unique symbol }
>()("UnknownTemplate", {
  /** The template name given. */
  template: Schema.String,
  /** The Repo's templates. */
  available: Schema.Array(Schema.String),
}) {
  override get message() {
    return `Unknown template ${this.template}. Available: ${this.available.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A directory that isn't a package in the Repo.
 *
 * @category errors
 * @since 1.0.0
 */
export class PackageNotFound extends Schema.TaggedError<
  PackageNotFound,
  { readonly brand: unique symbol }
>()("PackageNotFound", {
  /** The directory given. */
  dir: Schema.String,
  /** The packages the command could have acted on, when it knows them. */
  available: Schema.optional(Schema.Array(Schema.String)),
}) {
  override get message() {
    const missing = `${this.dir} is not a package in the repo`;
    if (this.available === undefined) {
      return missing;
    }
    return this.available.length === 0
      ? `${missing}, and there are none to choose from`
      : `${missing}. Available: ${this.available.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package directory that is already there, so `pkg add` won't overwrite it.
 *
 * @category errors
 * @since 1.0.0
 */
export class AlreadyExists extends Schema.TaggedError<
  AlreadyExists,
  { readonly brand: unique symbol }
>()("AlreadyExists", {
  /** The directory that is already there. */
  dir: Schema.String,
}) {
  override get message() {
    return `${this.dir} already exists`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package the Repo's settings protect.
 *
 * **Details**
 *
 * `pkg rm` refuses it whatever depends on it, until it is taken out of
 * `protectedPackages`.
 *
 * @category errors
 * @since 1.0.0
 */
export class ProtectedPackage extends Schema.TaggedError<
  ProtectedPackage,
  { readonly brand: unique symbol }
>()("ProtectedPackage", {
  /** The protected package's directory. */
  dir: Schema.String,
}) {
  override get message() {
    return `${this.dir} is protected by ${Settings.asWrittenInRoot("protectedPackages")}: take it out of that list first, or delete it by hand`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package that other manifests still list as a dependency, so `pkg rm`
 * refuses it.
 *
 * @category errors
 * @since 1.0.0
 */
export class HasDependents extends Schema.TaggedError<
  HasDependents,
  { readonly brand: unique symbol }
>()("HasDependents", {
  /** The name of the package still depended on. */
  packageName: Schema.String,
  /** Each manifest that still lists it, and the dependency field it is in. */
  dependents: Schema.Array(Schema.Struct({ path: Schema.String, field: Schema.String })),
}) {
  override get message() {
    const list = this.dependents.map(({ path, field }) => `  ${path} (${field})`).join("\n");
    return `${this.packageName} is still a dependency. Remove it from these first:\n${list}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A public package needs the public scope, and neither the settings nor
 * `--public-scope` gives one.
 *
 * @category errors
 * @since 1.0.0
 */
export class ScopeUnset extends Schema.TaggedError<ScopeUnset, { readonly brand: unique symbol }>()(
  "ScopeUnset",
  {},
) {
  override get message() {
    return `Set the public scope first: pass --public-scope @your-scope, or add ${Settings.asWrittenInRoot("publicScope", "@your-scope")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * `--public-scope` names a different scope from the one the Repo already
 * has.
 *
 * @category errors
 * @since 1.0.0
 */
export class ScopeMismatch extends Schema.TaggedError<
  ScopeMismatch,
  { readonly brand: unique symbol }
>()("ScopeMismatch", {
  /** The public scope in the Repo's settings. */
  configured: Schema.String,
  /** The scope `--public-scope` named. */
  given: Schema.String,
}) {
  override get message() {
    return `This repo's public scope is ${this.configured}, not ${this.given}: drop --public-scope, or change ${Settings.asWrittenInRoot("publicScope", this.configured)}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package `pkg make-public` was asked to convert is already public.
 *
 * **Details**
 *
 * The planner raises it, and `pkg make-public` reports it as a success that
 * changes nothing.
 *
 * @category errors
 * @since 1.0.0
 */
export class RefusedAlreadyPublic extends Schema.TaggedError<
  RefusedAlreadyPublic,
  { readonly brand: unique symbol }
>()("RefusedAlreadyPublic", {
  /** The package's directory. */
  dir: Schema.String,
}) {
  override get message() {
    return `${this.dir} is already public`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package can't be made public while it depends on private packages.
 *
 * @category errors
 * @since 1.0.0
 */
export class DependsOnPrivate extends Schema.TaggedError<
  DependsOnPrivate,
  { readonly brand: unique symbol }
>()("DependsOnPrivate", {
  /** The package's directory. */
  dir: Schema.String,
  /** The names of the private packages it depends on. */
  dependencies: Schema.Array(Schema.String),
}) {
  override get message() {
    return `${this.dir} depends on private packages, make them public first: ${this.dependencies.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A manifest with no `name` field, where the plan needs one.
 *
 * @category errors
 * @since 1.0.0
 */
export class MissingName extends Schema.TaggedError<
  MissingName,
  { readonly brand: unique symbol }
>()("MissingName", {
  /** The manifest's path. */
  path: Schema.String,
}) {
  override get message() {
    return `${this.path} has no "name" field`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A manifest that isn't JSON, or whose known fields have the wrong shape.
 *
 * @category errors
 * @since 1.0.0
 */
export class InvalidManifest extends Schema.TaggedError<
  InvalidManifest,
  { readonly brand: unique symbol }
>()("InvalidManifest", {
  /** The manifest's path. */
  path: Schema.String,
  /** What is wrong with it, as the decoder reported it. */
  issue: Schema.String,
}) {
  override get message() {
    return `${this.path} is not a valid manifest: ${this.issue}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

const messageOf = (cause: unknown): string =>
  Predicate.isError(cause) ? cause.message : String(cause);

/**
 * A filesystem operation failed.
 *
 * **Details**
 *
 * Raise it with `fileSystemFailed`, which names the operation and the path.
 *
 * @category errors
 * @since 1.0.0
 */
export class FileSystemFailed extends Schema.TaggedError<
  FileSystemFailed,
  { readonly brand: unique symbol }
>()("FileSystemFailed", {
  /** What was being done, such as `read` or `write`. */
  operation: Schema.String,
  /** The path it was being done to. */
  path: Schema.String,
  /** The platform's error. */
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Failed to ${this.operation} ${this.path}: ${messageOf(this.cause)}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * Names a filesystem failure by what was being done, and to which path.
 *
 * **When to use**
 *
 * Pipe every `FileSystem` call through it, so a failure says what repokit was
 * doing rather than only what the platform reported.
 *
 * **Example** (Naming a failed read)
 *
 * ```ts
 * import { Effect, FileSystem } from "effect"
 * import * as RepoError from "@camocado/repokit/RepoError"
 *
 * const read = Effect.fn("read")(function* (path: string) {
 *   const fs = yield* FileSystem.FileSystem
 *   return yield* fs.readFileString(path).pipe(RepoError.fileSystemFailed("read", path))
 * })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const fileSystemFailed =
  (operation: string, path: string) =>
  <A, R>(
    effect: Effect.Effect<A, PlatformError.PlatformError, R>,
  ): Effect.Effect<A, FileSystemFailed, R> =>
    Effect.mapError(effect, (cause) => new FileSystemFailed({ operation, path, cause }));

/**
 * A process repokit runs could not be started, or its output could not be
 * read.
 *
 * @category errors
 * @since 1.0.0
 */
export class ProcessNotStarted extends Schema.TaggedError<
  ProcessNotStarted,
  { readonly brand: unique symbol }
>()("ProcessNotStarted", {
  /** The command as its label names it, such as `vp fmt`. */
  command: Schema.String,
  /** The platform's error. */
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Failed to run ${this.command}: ${messageOf(this.cause)}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A process repokit runs exited with a non-zero code.
 *
 * @category errors
 * @since 1.0.0
 */
export class ProcessExited extends Schema.TaggedError<
  ProcessExited,
  { readonly brand: unique symbol }
>()("ProcessExited", {
  /** The command as its label names it, such as `vp fmt`. */
  command: Schema.String,
  /** The code it exited with. */
  exitCode: Schema.Int,
}) {
  override get message() {
    return `${this.command} exited with ${this.exitCode}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A process repokit runs printed output it can't read, such as `pnpm ls`
 * printing something other than its JSON.
 *
 * @category errors
 * @since 1.0.0
 */
export class UnexpectedOutput extends Schema.TaggedError<
  UnexpectedOutput,
  { readonly brand: unique symbol }
>()("UnexpectedOutput", {
  /** The command as its label names it, such as `pnpm ls`. */
  command: Schema.String,
  /** What it printed. */
  output: Schema.String,
}) {
  override get message() {
    return `${this.command} printed unexpected output: ${this.output}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * `pkg sync` found problems it can't repair, or under `--check` any problem.
 * Its message is enough to fix the Repo: what sync wrote, then every problem
 * left with what to do about it.
 *
 * **Details**
 *
 * `pkg sync` fails with it, and `--check` fails with it on any problem, so CI
 * can run the check.
 *
 * @category errors
 * @since 1.0.0
 */
export class OutOfSync extends Schema.TaggedError<OutOfSync, { readonly brand: unique symbol }>()(
  "OutOfSync",
  {
    /** Every problem left, the ones sync can repair first. */
    findings: Schema.Array(Change.Finding),
    /** The files sync wrote before finding problems; empty under `--check`, which writes nothing. */
    written: Schema.Array(Schema.String),
    /** The command that repairs the fixable findings, starting with the invocation. */
    repairCommand: Schema.String,
  },
) {
  /** `Wrote <file>`, then `[file]: problem`, the ones sync can repair first, each pointing at the command that does. */
  override get message() {
    const line = (finding: Change.Finding) => `[${finding.path}]: ${finding.problem}`;
    const fixable = this.findings
      .filter((finding) => finding.fixable)
      .map((finding) => `${line(finding)} (run ${this.repairCommand})`);
    const byHand = this.findings.filter((finding) => !finding.fixable).map(line);
    const count = this.findings.length;
    return [
      ...this.written.map((path) => `Wrote ${path}`),
      ...fixable,
      ...byHand,
      `pkg sync: ${count} problem${count === 1 ? "" : "s"} found`,
    ].join("\n  ");
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}
