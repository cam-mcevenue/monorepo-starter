import { Effect, Predicate, Schema, type PlatformError } from "effect";
import { CliError } from "effect/cli";
import * as Settings from "./Settings.ts";

/**
 * The errors the repo raises: reading it, naming its packages, planning
 * changes to it, and the filesystem and processes underneath. Each is a plain
 * `Schema.TaggedError` with a plain-text `message` built from its fields,
 * which it also gives as Effect's `userMessage`, so `Command.run` prints it
 * under its `ERROR` heading. All exit 1, Effect's default.
 */

/** The file that marks the repo root: CliKit's `Root` is found from it, and `NoRepoRoot` names it. */
export const ROOT_MARKER = "pnpm-workspace.yaml";

/** Shown wherever a name is rejected, at the prompt as well as after it. */
export const nameHint = "use lowercase kebab-case, e.g. my-package";

export class InvalidName extends Schema.TaggedError<
  InvalidName,
  { readonly brand: unique symbol }
>()("InvalidName", {
  input: Schema.String,
}) {
  override get message() {
    return `${this.input} is not a valid package name — ${nameHint}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

export class InvalidScope extends Schema.TaggedError<
  InvalidScope,
  { readonly brand: unique symbol }
>()("InvalidScope", {
  input: Schema.String,
}) {
  override get message() {
    return `${this.input} is not a valid scope — use a lowercase name such as @your-org`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

export class NoRepoRoot extends Schema.TaggedError<NoRepoRoot, { readonly brand: unique symbol }>()(
  "NoRepoRoot",
  {
    start: Schema.String,
  },
) {
  override get message() {
    return `Could not find ${ROOT_MARKER} in ${this.start} or any parent directory`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

export class UnknownTemplate extends Schema.TaggedError<
  UnknownTemplate,
  { readonly brand: unique symbol }
>()("UnknownTemplate", {
  template: Schema.String,
  available: Schema.Array(Schema.String),
}) {
  override get message() {
    return `Unknown template ${this.template}. Available: ${this.available.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

export class PackageNotFound extends Schema.TaggedError<
  PackageNotFound,
  { readonly brand: unique symbol }
>()("PackageNotFound", {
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

export class AlreadyExists extends Schema.TaggedError<
  AlreadyExists,
  { readonly brand: unique symbol }
>()("AlreadyExists", {
  dir: Schema.String,
}) {
  override get message() {
    return `${this.dir} already exists`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** A package the Repo's settings protect: `pkg rm` refuses it whatever depends on it. */
export class ProtectedPackage extends Schema.TaggedError<
  ProtectedPackage,
  { readonly brand: unique symbol }
>()("ProtectedPackage", {
  dir: Schema.String,
}) {
  override get message() {
    return `${this.dir} is protected by ${Settings.asWrittenInRoot("protectedPackages")}: take it out of that list first, or delete it by hand`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

export class HasDependents extends Schema.TaggedError<
  HasDependents,
  { readonly brand: unique symbol }
>()("HasDependents", {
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

/** `--public-scope` names a different scope from the one the repo already has. */
export class ScopeMismatch extends Schema.TaggedError<
  ScopeMismatch,
  { readonly brand: unique symbol }
>()("ScopeMismatch", {
  configured: Schema.String,
  given: Schema.String,
}) {
  override get message() {
    return `This repo's public scope is ${this.configured}, not ${this.given}: drop --public-scope, or change ${Settings.asWrittenInRoot("publicScope", this.configured)}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** Raised by the planner; `make-public` reports it as a success that changes nothing. */
export class RefusedAlreadyPublic extends Schema.TaggedError<
  RefusedAlreadyPublic,
  { readonly brand: unique symbol }
>()("RefusedAlreadyPublic", { dir: Schema.String }) {
  override get message() {
    return `${this.dir} is already public`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

export class DependsOnPrivate extends Schema.TaggedError<
  DependsOnPrivate,
  { readonly brand: unique symbol }
>()("DependsOnPrivate", {
  dir: Schema.String,
  dependencies: Schema.Array(Schema.String),
}) {
  override get message() {
    return `${this.dir} depends on private packages, make them public first: ${this.dependencies.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

export class MissingName extends Schema.TaggedError<
  MissingName,
  { readonly brand: unique symbol }
>()("MissingName", {
  path: Schema.String,
}) {
  override get message() {
    return `${this.path} has no "name" field`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** A manifest that is not JSON, or whose known fields have the wrong shape. */
export class InvalidManifest extends Schema.TaggedError<
  InvalidManifest,
  { readonly brand: unique symbol }
>()("InvalidManifest", {
  path: Schema.String,
  issue: Schema.String,
}) {
  override get message() {
    return `${this.path} is not a valid manifest: ${this.issue}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** An unknown cause's message: an `Error`'s own, anything else as a string. */
const messageOf = (cause: unknown): string =>
  Predicate.isError(cause) ? cause.message : String(cause);

export class FileSystemFailed extends Schema.TaggedError<
  FileSystemFailed,
  { readonly brand: unique symbol }
>()("FileSystemFailed", {
  operation: Schema.String,
  path: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Failed to ${this.operation} ${this.path}: ${messageOf(this.cause)}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** Name a filesystem failure by what was being done, and to which path. */
export const fileSystemFailed =
  (operation: string, path: string) =>
  <A, R>(
    effect: Effect.Effect<A, PlatformError.PlatformError, R>,
  ): Effect.Effect<A, FileSystemFailed, R> =>
    Effect.mapError(effect, (cause) => new FileSystemFailed({ operation, path, cause }));

/** A process repokit runs could not be started, or its output could not be read. */
export class ProcessNotStarted extends Schema.TaggedError<
  ProcessNotStarted,
  { readonly brand: unique symbol }
>()("ProcessNotStarted", {
  command: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Failed to run ${this.command}: ${messageOf(this.cause)}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** A process repokit runs exited with a non-zero code. */
export class ProcessExited extends Schema.TaggedError<
  ProcessExited,
  { readonly brand: unique symbol }
>()("ProcessExited", {
  command: Schema.String,
  exitCode: Schema.Int,
}) {
  override get message() {
    return `${this.command} exited with ${this.exitCode}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** A process repokit runs printed what it can't read. */
export class UnexpectedOutput extends Schema.TaggedError<
  UnexpectedOutput,
  { readonly brand: unique symbol }
>()("UnexpectedOutput", {
  command: Schema.String,
  output: Schema.String,
}) {
  override get message() {
    return `${this.command} printed unexpected output: ${this.output}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}
