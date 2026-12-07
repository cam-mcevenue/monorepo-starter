import { Schema } from "effect";
import * as CliKitError from "./clikit/CliKitError.ts";
import * as Message from "./clikit/Message.ts";

/**
 * The errors the workspace raises: reading it, naming its packages, and
 * planning changes to it. Each takes its exit kind from a `CliKitError`
 * wrapper: `usage` when the input alone is malformed, `refused` when a
 * complete command was refused by the repo.
 */

/** The file that marks the workspace root, named in `NoWorkspaceRoot`'s sentence. */
export const WORKSPACE_MARKER = "pnpm-workspace.yaml";

/** Shown wherever a name is rejected, at the prompt as well as after it. */
export const nameHint = Message.msg`use lowercase kebab-case, e.g. ${Message.code("my-package")}`;

const scopeSetting = (scope: string) =>
  Message.msg`${Message.code(`"monorepoSettings": { "npmScope": "${scope}" }`)} in the root ${Message.code("package.json")}`;

const choices = (available: ReadonlyArray<string>) =>
  Message.join(available.map(Message.code), ", ");

// usage: the input alone is malformed.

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
