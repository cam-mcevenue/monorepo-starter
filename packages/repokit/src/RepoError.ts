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
import { Predicate, Schema } from "effect";
import { CliError } from "effect/cli";
import * as Change from "./Change.ts";
import * as SettingsBlock from "./internal/settings-block.ts";

/**
 * How to write a valid package name, shown wherever a name is rejected:
 * at the prompt as well as after it.
 *
 * @category constants
 * @since 1.0.0
 */
export const nameHint = "use lowercase kebab-case, e.g. my-package or @repo/my-package";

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
    return `Set the public scope first: pass --public-scope @your-scope, or add ${SettingsBlock.asWrittenInRoot("publicScope", "@your-scope")}`;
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
    return `This repo's public scope is ${this.configured}, not ${this.given}: drop --public-scope, or change ${SettingsBlock.asWrittenInRoot("publicScope", this.configured)}`;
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
 * Its message names what was being done, and to which path.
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
 * A process repokit runs that couldn't run, or exited non-zero.
 *
 * @category errors
 * @since 1.0.0
 */
export type ProcessFailed = ProcessNotStarted | ProcessExited;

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

/**
 * An error the compiler found in an example in a doc comment, at the line and
 * column of the source it came from.
 *
 * @category schemas
 * @since 1.0.0
 */
export const ExampleFailure = Schema.Struct({
  /** Absolute path of the source file. */
  path: Schema.String,
  /** From 1. */
  line: Schema.Int,
  /** From 1. */
  column: Schema.Int,
  /** The compiler's code, such as `TS2322`. */
  code: Schema.String,
  /** The compiler's message, continuation lines included. */
  message: Schema.String,
});
/**
 * An error the compiler found in an example in a doc comment.
 *
 * @category models
 * @since 1.0.0
 */
export interface ExampleFailure extends Schema.Schema.Type<typeof ExampleFailure> {}

/**
 * `docs check` found examples in doc comments that don't typecheck. Its
 * message lists each as `[<file>:<line>:<column>]: <code> <message>`.
 *
 * @category errors
 * @since 1.0.0
 */
export class ExamplesDontTypecheck extends Schema.TaggedError<
  ExamplesDontTypecheck,
  { readonly brand: unique symbol }
>()("ExamplesDontTypecheck", {
  /** Each error, in file and line order. */
  failures: Schema.Array(ExampleFailure),
  /** How many examples were checked. */
  checked: Schema.Int,
}) {
  override get message() {
    const count = this.failures.length;
    return [
      ...this.failures.map(
        (failure) =>
          // Continuation lines sit deeper than the next error's, so each reads as one.
          `[${failure.path}:${failure.line}:${failure.column}]: ${failure.code} ${failure.message.replaceAll("\n", "\n    ")}`,
      ),
      `docs check: ${count} error${count === 1 ? "" : "s"} in ${this.checked} example${this.checked === 1 ? "" : "s"}`,
    ].join("\n  ");
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * The compiler `docs check` ran failed without reporting an error it found,
 * such as one the Repo doesn't have installed.
 *
 * @category errors
 * @since 1.0.0
 */
export class CompilerFailed extends Schema.TaggedError<
  CompilerFailed,
  { readonly brand: unique symbol }
>()("CompilerFailed", {
  /** The compiler as it was given, such as `effect-tsgo tsrs`. */
  compiler: Schema.String,
  /** Its exit code. */
  exitCode: Schema.Int,
}) {
  override get message() {
    return `${this.compiler} exited ${this.exitCode} without reporting an error it found: is it installed? Pass the Repo's tsc-compatible compiler after --, such as -- effect-tsgo tsrs`;
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A name that no package in the places a command looks has as its
 * `package.json` name.
 *
 * @category errors
 * @since 1.0.0
 */
export class UnknownPackage extends Schema.TaggedError<
  UnknownPackage,
  { readonly brand: unique symbol }
>()("UnknownPackage", {
  /** The name given. */
  packageName: Schema.String,
  /** Where the command looked, such as `packages/`. */
  where: Schema.String,
  /** The packages it could have been, each as `<name> (<path from the root>)`. */
  available: Schema.Array(Schema.String),
}) {
  override get message() {
    const missing = `no package in ${this.where} is named ${this.packageName}`;
    return this.available.length === 0
      ? `${missing}, and there are none to choose from`
      : `${missing}. Available: ${this.available.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * An app named as a dependency: only a package in `packages/` can be one.
 *
 * @category errors
 * @since 1.0.0
 */
export class AppAsDependency extends Schema.TaggedError<
  AppAsDependency,
  { readonly brand: unique symbol }
>()("AppAsDependency", {
  /** The app's name. */
  packageName: Schema.String,
}) {
  override get message() {
    return `${this.packageName} is in apps/, and only a package in packages/ can be a dependency; move what it shares into a package there`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package named as its own dependency.
 *
 * @category errors
 * @since 1.0.0
 */
export class SelfDependency extends Schema.TaggedError<
  SelfDependency,
  { readonly brand: unique symbol }
>()("SelfDependency", {
  /** The package's name. */
  packageName: Schema.String,
}) {
  override get message() {
    return `${this.packageName} can't depend on itself; name another package as the dependency`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A public package would depend on a private one in a field its consumers
 * install, which they can't, since a private package is never on npm.
 *
 * @category errors
 * @since 1.0.0
 */
export class PrivateDependency extends Schema.TaggedError<
  PrivateDependency,
  { readonly brand: unique symbol }
>()("PrivateDependency", {
  /** The public package's name. */
  target: Schema.String,
  /** The private package's name. */
  dependency: Schema.String,
}) {
  override get message() {
    return `${this.target} is public and ${this.dependency} is private; make ${this.dependency} public, or add it with --dev if only tests use it`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A dependency that would close a cycle through the fields builds follow,
 * which build references can't form.
 *
 * @category errors
 * @since 1.0.0
 */
export class DependencyCycle extends Schema.TaggedError<
  DependencyCycle,
  { readonly brand: unique symbol }
>()("DependencyCycle", {
  /** The package names around the cycle, the first repeated last. */
  cycle: Schema.Array(Schema.String),
}) {
  override get message() {
    return `${this.cycle.join(" -> ")} would be a cycle through dependencies and peerDependencies, which builds can't follow; move what they share into a package both depend on, or add it with --dev if only tests use it`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A dependency a package installs from npm rather than from the Repo, which
 * `dep add` and `dep rm` leave to the package manager.
 *
 * @category errors
 * @since 1.0.0
 */
export class InstalledFromNpm extends Schema.TaggedError<
  InstalledFromNpm,
  { readonly brand: unique symbol }
>()("InstalledFromNpm", {
  /** The package that lists it. */
  target: Schema.String,
  /** The dependency's name. */
  dependency: Schema.String,
  /** Its specifier, such as `^1.0.0`. */
  specifier: Schema.String,
  /** What was asked: adding it as a Repo dependency, or removing one. */
  operation: Schema.Literals(["add", "rm"]),
}) {
  override get message() {
    const installs = `${this.target} installs ${this.dependency} from npm (${this.specifier})`;
    return this.operation === "add"
      ? `${installs}; remove it with your package manager first`
      : `${installs}, not as a Repo dependency; remove it with your package manager`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * Two flags given together that each choose the same thing.
 *
 * @category errors
 * @since 1.0.0
 */
export class ConflictingFlags extends Schema.TaggedError<
  ConflictingFlags,
  { readonly brand: unique symbol }
>()("ConflictingFlags", {
  /** The flags given together, as typed, such as `--dev`. */
  flags: Schema.Array(Schema.String),
}) {
  override get message() {
    return `${this.flags.join(" and ")} can't be given together; pass only one: --dev for a package only tests and tools use, --peer for one the consumer provides`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A new public package named in a scope other than the Repo's public scope,
 * which every public package is named in: `pkg sync` reports any other.
 *
 * @category errors
 * @since 1.0.0
 */
export class OutsidePublicScope extends Schema.TaggedError<
  OutsidePublicScope,
  { readonly brand: unique symbol }
>()("OutsidePublicScope", {
  /** The scope the name was given in. */
  given: Schema.String,
  /** The Repo's public scope. */
  scope: Schema.String,
  /** The package's name without a scope, which is its folder. */
  unscoped: Schema.String,
}) {
  override get message() {
    return `${this.given}/${this.unscoped} is outside the public scope ${this.scope}, which every public package is named in, as pkg sync checks; name it ${this.scope}/${this.unscoped}, or change ${SettingsBlock.asWrittenInRoot("publicScope")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}
