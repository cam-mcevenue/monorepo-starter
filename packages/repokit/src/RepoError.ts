import { Effect, Predicate, Schema, type PlatformError } from "effect";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Message from "@camocado/clikit/Message";
import * as Settings from "./Settings.ts";

/**
 * The errors the repo raises: reading it, naming its packages, planning
 * changes to it, and the filesystem and processes underneath. Each takes its
 * exit kind from a `CliKitError` wrapper: `usage` when the input alone is
 * malformed, `refused` when a complete command was refused by the repo,
 * `failed` when something underneath failed.
 */

/** The file that marks the repo root, named in `NoRepoRoot`'s sentence. */
export const ROOT_MARKER = "pnpm-workspace.yaml";

/** Shown wherever a name is rejected, at the prompt as well as after it. */
export const nameHint = Message.msg`use lowercase kebab-case, e.g. ${Message.code("my-package")}`;

const choices = (available: ReadonlyArray<string>) =>
  Message.join(available.map(Message.code), ", ");

// usage: the input alone is malformed.

export class InvalidName extends CliKitError.usage(
  Schema.TaggedError<InvalidName, { readonly brand: unique symbol }>()("InvalidName", {
    input: Schema.String,
  }),
) {
  override get text() {
    return Message.msg`${Message.code(this.input)} is not a valid package name — ${nameHint}`;
  }
}

export class InvalidScope extends CliKitError.usage(
  Schema.TaggedError<InvalidScope, { readonly brand: unique symbol }>()("InvalidScope", {
    input: Schema.String,
  }),
) {
  override get text() {
    return Message.msg`${Message.code(this.input)} is not a valid scope — use a lowercase name such as ${Message.code("@your-org")}`;
  }
}

// refused: a complete command, refused by the repo.

export class NoRepoRoot extends CliKitError.refused(
  Schema.TaggedError<NoRepoRoot, { readonly brand: unique symbol }>()("NoRepoRoot", {
    start: Schema.String,
  }),
) {
  override get text() {
    return Message.msg`Could not find ${Message.code(ROOT_MARKER)} in ${Message.path(this.start)} or any parent directory`;
  }
}

export class UnknownTemplate extends CliKitError.refused(
  Schema.TaggedError<UnknownTemplate, { readonly brand: unique symbol }>()("UnknownTemplate", {
    template: Schema.String,
    available: Schema.Array(Schema.String),
  }),
) {
  override get text() {
    return Message.msg`Unknown template ${Message.code(this.template)}. Available: ${choices(this.available)}`;
  }
}

export class PackageNotFound extends CliKitError.refused(
  Schema.TaggedError<PackageNotFound, { readonly brand: unique symbol }>()("PackageNotFound", {
    dir: Schema.String,
    /** The packages the command could have acted on, when it knows them. */
    available: Schema.optional(Schema.Array(Schema.String)),
  }),
) {
  override get text() {
    const missing = Message.msg`${Message.path(this.dir)} is not a package in the repo`;
    if (this.available === undefined) {
      return missing;
    }
    return this.available.length === 0
      ? Message.msg`${missing}, and there are none to choose from`
      : Message.msg`${missing}. Available: ${choices(this.available)}`;
  }
}

export class AlreadyExists extends CliKitError.refused(
  Schema.TaggedError<AlreadyExists, { readonly brand: unique symbol }>()("AlreadyExists", {
    dir: Schema.String,
  }),
) {
  override get text() {
    return Message.msg`${Message.path(this.dir)} already exists`;
  }
}

/** A package the Repo's settings protect: `pkg rm` refuses it whatever depends on it. */
export class ProtectedPackage extends CliKitError.refused(
  Schema.TaggedError<ProtectedPackage, { readonly brand: unique symbol }>()("ProtectedPackage", {
    dir: Schema.String,
  }),
) {
  override get text() {
    return Message.msg`${Message.path(this.dir)} is protected by ${Settings.asWrittenInRoot("protectedPackages")}: take it out of that list first, or delete it by hand`;
  }
}

export class HasDependents extends CliKitError.refused(
  Schema.TaggedError<HasDependents, { readonly brand: unique symbol }>()("HasDependents", {
    packageName: Schema.String,
    /** Each manifest that still lists it, and the dependency field it is in. */
    dependents: Schema.Array(Schema.Struct({ path: Schema.String, field: Schema.String })),
  }),
) {
  override get text() {
    const list = Message.join(
      this.dependents.map(({ path, field }) => Message.msg`  ${Message.path(path)} (${field})`),
      "\n",
    );
    return Message.msg`${Message.code(this.packageName)} is still a dependency. Remove it from these first:\n${list}`;
  }
}

export class ScopeUnset extends CliKitError.refused(
  Schema.TaggedError<ScopeUnset, { readonly brand: unique symbol }>()("ScopeUnset", {}),
) {
  override get text() {
    return Message.msg`Set the public scope first: pass ${Message.code("--public-scope @your-scope")}, or add ${Settings.asWrittenInRoot("publicScope", "@your-scope")}`;
  }
}

/** `--public-scope` names a different scope from the one the repo already has. */
export class ScopeMismatch extends CliKitError.refused(
  Schema.TaggedError<ScopeMismatch, { readonly brand: unique symbol }>()("ScopeMismatch", {
    configured: Schema.String,
    given: Schema.String,
  }),
) {
  override get text() {
    return Message.msg`This repo's public scope is ${Message.code(this.configured)}, not ${Message.code(this.given)}: drop ${Message.code("--public-scope")}, or change ${Settings.asWrittenInRoot("publicScope", this.configured)}`;
  }
}

/** Raised by the planner; `make-public` reports it as a success that changes nothing. */
export class RefusedAlreadyPublic extends CliKitError.refused(
  Schema.TaggedError<RefusedAlreadyPublic, { readonly brand: unique symbol }>()(
    "RefusedAlreadyPublic",
    { dir: Schema.String },
  ),
) {
  override get text() {
    return Message.msg`${Message.path(this.dir)} is already public`;
  }
}

export class DependsOnPrivate extends CliKitError.refused(
  Schema.TaggedError<DependsOnPrivate, { readonly brand: unique symbol }>()("DependsOnPrivate", {
    dir: Schema.String,
    dependencies: Schema.Array(Schema.String),
  }),
) {
  override get text() {
    return Message.msg`${Message.path(this.dir)} depends on private packages, make them public first: ${choices(this.dependencies)}`;
  }
}

export class MissingName extends CliKitError.refused(
  Schema.TaggedError<MissingName, { readonly brand: unique symbol }>()("MissingName", {
    path: Schema.String,
  }),
) {
  override get text() {
    return Message.msg`${Message.path(this.path)} has no ${Message.code('"name"')} field`;
  }
}

/** A manifest that is not JSON, or whose known fields have the wrong shape. */
export class InvalidManifest extends CliKitError.refused(
  Schema.TaggedError<InvalidManifest, { readonly brand: unique symbol }>()("InvalidManifest", {
    path: Schema.String,
    issue: Schema.String,
  }),
) {
  override get text() {
    return Message.msg`${Message.path(this.path)} is not a valid manifest: ${this.issue}`;
  }
}

// failed: something underneath failed.

/** An unknown cause's message: an `Error`'s own, anything else as a string. */
const messageOf = (cause: unknown): string =>
  Predicate.isError(cause) ? cause.message : String(cause);

export class FileSystemFailed extends CliKitError.failed(
  Schema.TaggedError<FileSystemFailed, { readonly brand: unique symbol }>()("FileSystemFailed", {
    operation: Schema.String,
    path: Schema.String,
    cause: Schema.Defect(),
  }),
) {
  override get text() {
    return Message.msg`Failed to ${this.operation} ${Message.path(this.path)}: ${messageOf(this.cause)}`;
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
export class ProcessNotStarted extends CliKitError.failed(
  Schema.TaggedError<ProcessNotStarted, { readonly brand: unique symbol }>()("ProcessNotStarted", {
    command: Schema.String,
    cause: Schema.Defect(),
  }),
) {
  override get text() {
    return Message.msg`Failed to run ${Message.code(this.command)}: ${messageOf(this.cause)}`;
  }
}

/** A process repokit runs exited with a non-zero code. */
export class ProcessExited extends CliKitError.failed(
  Schema.TaggedError<ProcessExited, { readonly brand: unique symbol }>()("ProcessExited", {
    command: Schema.String,
    exitCode: Schema.Int,
  }),
) {
  override get text() {
    return Message.msg`${Message.code(this.command)} exited with ${this.exitCode}`;
  }
}

/** A process repokit runs printed what it can't read. */
export class UnexpectedOutput extends CliKitError.failed(
  Schema.TaggedError<UnexpectedOutput, { readonly brand: unique symbol }>()("UnexpectedOutput", {
    command: Schema.String,
    output: Schema.String,
  }),
) {
  override get text() {
    return Message.msg`${Message.code(this.command)} printed unexpected output: ${this.output}`;
  }
}
