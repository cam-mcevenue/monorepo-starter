import { Effect, Schema, type PlatformError } from "effect";
import { CliError } from "effect/cli";
import * as CliKitError from "./CliKitError.ts";
import * as Change from "./internal/change.ts";
import * as Message from "./Message.ts";

/**
 * Every way the CLI can fail, and the union `Failure.error` is decoded with.
 *
 * Each error takes its exit kind from a `CliKitError` wrapper: `usage` when
 * the command line alone is malformed or incomplete, `refused` when a
 * complete command was refused by the repo, `failed` when something
 * underneath failed, and `cancelled` when the person stopped a prompt.
 *
 * Each error writes its sentence once, as `text`, which the CLI renders on a
 * terminal, plain in JSON, and relative to the repo root where it names a path.
 * `message` is that text plain, with paths absolute, for logs and defects.
 */

/** The file that marks the workspace root, named in `NoWorkspaceRoot`'s sentence. */
export const WORKSPACE_MARKER = "pnpm-workspace.yaml";

/** Shown wherever a name is rejected, at the prompt as well as after it. */
export const nameHint = Message.msg`use lowercase kebab-case, e.g. ${Message.code("my-package")}`;

const scopeSetting = (scope: string) =>
  Message.msg`${Message.code(`"monorepoSettings": { "npmScope": "${scope}" }`)} in the root ${Message.code("package.json")}`;

const choices = (available: ReadonlyArray<string>) =>
  Message.join(available.map(Message.code), ", ");

// usage: the command line alone is malformed or incomplete.

/** Effect's own parse and validation errors, for a command line that doesn't parse. */
export class InvalidUsage extends CliKitError.usage(
  Schema.TaggedError<InvalidUsage, { readonly brand: unique symbol }>()("InvalidUsage", {
    errors: Schema.Array(CliError.NonShowHelpErrors),
  }),
) {
  get text() {
    return Message.join(
      this.errors.map((error) => error.message),
      "\n  ",
    );
  }
}

export class InvalidName extends CliKitError.usage(
  Schema.TaggedError<InvalidName, { readonly brand: unique symbol }>()("InvalidName", {
    input: Schema.String,
  }),
) {
  get text() {
    return Message.msg`${Message.code(this.input)} is not a valid package name — ${nameHint}`;
  }
}

export class InvalidScope extends CliKitError.usage(
  Schema.TaggedError<InvalidScope, { readonly brand: unique symbol }>()("InvalidScope", {
    input: Schema.String,
  }),
) {
  get text() {
    return Message.msg`${Message.code(this.input)} is not a valid npm scope — use a lowercase name such as ${Message.code("@your-org")}`;
  }
}

/** A prompt was needed but nobody can answer it, so the input must come as an argument. */
export class MissingInput extends CliKitError.usage(
  Schema.TaggedError<MissingInput, { readonly brand: unique symbol }>()("MissingInput", {
    /** Any one of these answers the prompt. */
    flags: Schema.Array(Schema.String),
    /** The whole command to run instead: what was given, with `<placeholders>` for what is missing. */
    usage: Schema.String,
    /** The values the prompt would have offered, when it was a choice. */
    available: Schema.optional(Schema.Array(Schema.String)),
  }),
) {
  get text() {
    const given = Message.msg`no prompt can be answered here, so pass ${Message.join(this.flags.map(Message.code), " or ")}`;
    const offered =
      this.available === undefined
        ? Message.msg``
        : Message.msg`. Available: ${choices(this.available)}`;
    return Message.msg`${given}${offered}\n  ${Message.code(this.usage)}`;
  }
}

/** A command group run on its own, such as `pkg` with no `add`, `rm`, …. */
export class MissingSubcommand extends CliKitError.usage(
  Schema.TaggedError<MissingSubcommand, { readonly brand: unique symbol }>()("MissingSubcommand", {
    /** The group's command with a `<command>` placeholder. */
    usage: Schema.String,
    /** The commands the group offers. */
    available: Schema.Array(Schema.String),
  }),
) {
  get text() {
    return Message.msg`no command given. Available: ${choices(this.available)}\n  ${Message.code(this.usage)}`;
  }
}

// refused: a complete command, refused by the repo.

export class NoWorkspaceRoot extends CliKitError.refused(
  Schema.TaggedError<NoWorkspaceRoot, { readonly brand: unique symbol }>()("NoWorkspaceRoot", {
    start: Schema.String,
  }),
) {
  get text() {
    return Message.msg`Could not find ${Message.code(WORKSPACE_MARKER)} in ${Message.path(this.start)} or any parent directory`;
  }
}

export class UnknownTemplate extends CliKitError.refused(
  Schema.TaggedError<UnknownTemplate, { readonly brand: unique symbol }>()("UnknownTemplate", {
    template: Schema.String,
    available: Schema.Array(Schema.String),
  }),
) {
  get text() {
    return Message.msg`Unknown template ${Message.code(this.template)}. Available: ${choices(this.available)}`;
  }
}

/** A prompt had nothing to offer, such as `pkg rm` in a repo with no packages. */
export class NothingToChoose extends CliKitError.refused(
  Schema.TaggedError<NothingToChoose, { readonly brand: unique symbol }>()("NothingToChoose", {
    what: Schema.String,
  }),
) {
  get text() {
    return Message.msg`No ${this.what} found`;
  }
}

export class PackageNotFound extends CliKitError.refused(
  Schema.TaggedError<PackageNotFound, { readonly brand: unique symbol }>()("PackageNotFound", {
    dir: Schema.String,
    /** The packages the command could have acted on, when it knows them. */
    available: Schema.optional(Schema.Array(Schema.String)),
  }),
) {
  get text() {
    const missing = Message.msg`${Message.path(this.dir)} is not a workspace package`;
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
  get text() {
    return Message.msg`${Message.path(this.dir)} already exists`;
  }
}

/** The dev CLI itself: removing it with itself is never what you meant. */
export class ProtectedPackage extends CliKitError.refused(
  Schema.TaggedError<ProtectedPackage, { readonly brand: unique symbol }>()("ProtectedPackage", {
    dir: Schema.String,
  }),
) {
  get text() {
    return Message.msg`${Message.path(this.dir)} is this CLI — delete it by hand if you really mean to`;
  }
}

export class HasDependents extends CliKitError.refused(
  Schema.TaggedError<HasDependents, { readonly brand: unique symbol }>()("HasDependents", {
    packageName: Schema.String,
    /** Each manifest that still lists it, and the dependency field it is in. */
    dependents: Schema.Array(Schema.Struct({ path: Schema.String, field: Schema.String })),
  }),
) {
  get text() {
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
  get text() {
    return Message.msg`Set the npm scope first: pass ${Message.code("--npm-scope @your-scope")}, or add ${scopeSetting("@your-scope")}`;
  }
}

/** `--npm-scope` names a different scope from the one the repo already has. */
export class ScopeMismatch extends CliKitError.refused(
  Schema.TaggedError<ScopeMismatch, { readonly brand: unique symbol }>()("ScopeMismatch", {
    configured: Schema.String,
    given: Schema.String,
  }),
) {
  get text() {
    return Message.msg`This repo's npm scope is ${Message.code(this.configured)}, not ${Message.code(this.given)}: drop ${Message.code("--npm-scope")}, or change ${scopeSetting(this.configured)}`;
  }
}

/** Raised by the planner; `make-public` reports it as a success that changes nothing. */
export class RefusedAlreadyPublic extends CliKitError.refused(
  Schema.TaggedError<RefusedAlreadyPublic, { readonly brand: unique symbol }>()(
    "RefusedAlreadyPublic",
    { dir: Schema.String },
  ),
) {
  get text() {
    return Message.msg`${Message.path(this.dir)} is already public`;
  }
}

export class DependsOnPrivate extends CliKitError.refused(
  Schema.TaggedError<DependsOnPrivate, { readonly brand: unique symbol }>()("DependsOnPrivate", {
    dir: Schema.String,
    dependencies: Schema.Array(Schema.String),
  }),
) {
  get text() {
    return Message.msg`${Message.path(this.dir)} depends on private workspace packages, make them public first: ${choices(this.dependencies)}`;
  }
}

export class MissingName extends CliKitError.refused(
  Schema.TaggedError<MissingName, { readonly brand: unique symbol }>()("MissingName", {
    path: Schema.String,
  }),
) {
  get text() {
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
  get text() {
    return Message.msg`${Message.path(this.path)} is not a valid manifest: ${this.issue}`;
  }
}

/** `pkg sync` found problems: each finding, and what it wrote before finding them. */
export class OutOfSync extends CliKitError.refused(
  Schema.TaggedError<OutOfSync, { readonly brand: unique symbol }>()("OutOfSync", {
    findings: Schema.Array(Change.Finding),
    /** Empty under `--check`, which writes nothing. */
    changes: Schema.Array(Change.Change),
  }),
) {
  /** `[file]: problem`, the ones sync can repair first, each pointing at the command that does. */
  get text() {
    const line = (finding: Change.Finding) =>
      Message.msg`[${Message.path(finding.path, "label")}]: ${finding.problem}`;
    const fixable = this.findings
      .filter((finding) => finding.fixable)
      .map((finding) => Message.msg`${line(finding)} (run ${Message.code("vpr cli pkg sync")})`);
    const byHand = this.findings.filter((finding) => !finding.fixable).map(line);
    const count = this.findings.length;
    return Message.join(
      [
        ...fixable,
        ...byHand,
        Message.msg`${Message.code("pkg sync")}: ${count} problem${count === 1 ? "" : "s"} found`,
      ],
      "\n  ",
    );
  }
}

// cancelled: the person stopped a prompt.

/** Ctrl-C, or the end of input, at a prompt: nothing was done. */
export class Cancelled extends CliKitError.cancelled(
  Schema.TaggedError<Cancelled, { readonly brand: unique symbol }>()("Cancelled", {}),
) {
  get text() {
    return Message.msg`Cancelled.`;
  }
}

// failed: something underneath failed.

const describe = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

export class FileSystemFailed extends CliKitError.failed(
  Schema.TaggedError<FileSystemFailed, { readonly brand: unique symbol }>()("FileSystemFailed", {
    operation: Schema.String,
    path: Schema.String,
    cause: Schema.Defect(),
  }),
) {
  get text() {
    return Message.msg`Failed to ${this.operation} ${Message.path(this.path)}: ${describe(this.cause)}`;
  }
}

/** A process the CLI runs could not be started, or its output could not be read. */
export class ProcessNotStarted extends CliKitError.failed(
  Schema.TaggedError<ProcessNotStarted, { readonly brand: unique symbol }>()("ProcessNotStarted", {
    command: Schema.String,
    cause: Schema.Defect(),
  }),
) {
  get text() {
    return Message.msg`Failed to run ${Message.code(this.command)}: ${describe(this.cause)}`;
  }
}

/** A process the CLI runs exited with a non-zero code. */
export class ProcessExited extends CliKitError.failed(
  Schema.TaggedError<ProcessExited, { readonly brand: unique symbol }>()("ProcessExited", {
    command: Schema.String,
    exitCode: Schema.Int,
  }),
) {
  get text() {
    return Message.msg`${Message.code(this.command)} exited with ${this.exitCode}`;
  }
}

export class UnexpectedOutput extends CliKitError.failed(
  Schema.TaggedError<UnexpectedOutput, { readonly brand: unique symbol }>()("UnexpectedOutput", {
    command: Schema.String,
    output: Schema.String,
  }),
) {
  get text() {
    return Message.msg`${Message.code(this.command)} printed unexpected output: ${this.output}`;
  }
}

/** Every error the CLI can report. */
export const RepoCliError = Schema.Union([
  InvalidUsage,
  InvalidName,
  InvalidScope,
  MissingInput,
  MissingSubcommand,
  NoWorkspaceRoot,
  UnknownTemplate,
  NothingToChoose,
  PackageNotFound,
  AlreadyExists,
  ProtectedPackage,
  HasDependents,
  ScopeUnset,
  ScopeMismatch,
  RefusedAlreadyPublic,
  DependsOnPrivate,
  MissingName,
  InvalidManifest,
  OutOfSync,
  Cancelled,
  FileSystemFailed,
  ProcessNotStarted,
  ProcessExited,
  UnexpectedOutput,
]).pipe(Schema.toTaggedUnion("_tag"));
export type RepoCliError = typeof RepoCliError.Type;

/** Name a filesystem failure by what was being done, and to which path. */
export const fileSystemFailed =
  (operation: string, path: string) =>
  <A, R>(
    effect: Effect.Effect<A, PlatformError.PlatformError, R>,
  ): Effect.Effect<A, FileSystemFailed, R> =>
    Effect.mapError(effect, (cause) => new FileSystemFailed({ operation, path, cause }));
