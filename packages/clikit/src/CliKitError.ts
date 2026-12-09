import { Effect, Predicate, Runtime, Schema, type PlatformError } from "effect";
import { CliError } from "effect/cli";
import { messageOf } from "./internal/unknown-error.ts";
import * as Message from "./Message.ts";

/**
 * Exit kinds, one wrapper per kind over Effect's own error class, and
 * CliKit's own errors.
 *
 * An error's exit code is Effect's own `Runtime.errorExitCode`; a plain
 * `Schema.TaggedError` exits 1 with its own `message`. A wrapper is shorthand
 * for a CLI-owned error that wants a styled sentence or another kind: it sets
 * the code and `kind`, makes `message` the plain sentence, and requires
 * `text`: compiled from source, an error without a sentence fails to compile.
 * `text` takes `override`: a mixin's declaration can't keep it abstract, so
 * from the published package it's a concrete member, which
 * `noImplicitOverride` guards, and leaving it out compiles there.
 *
 * ```ts
 * class AlreadyExists extends CliKitError.refused(
 *   Schema.TaggedError<AlreadyExists, { readonly brand: unique symbol }>()("AlreadyExists", {
 *     dir: Schema.String,
 *   }),
 * ) {
 *   override get text() {
 *     return Message.msg`${Message.path(this.dir)} already exists`;
 *   }
 * }
 * ```
 */

/**
 * Why a run failed: `usage`, the command line alone is wrong; `refused`, a
 * complete command the tool declined; `failed`, something underneath failed;
 * `cancelled`, the person stopped it.
 */
export type ExitKind = "usage" | "refused" | "failed" | "cancelled";

/** Each kind's exit code. */
export const exitCodes = {
  usage: 2,
  refused: 1,
  failed: 3,
  cancelled: 130,
} as const satisfies Record<ExitKind, number>;

const TypeId = "~@camocado/clikit/CliKitError";

/** What every wrapped error has, whatever its own fields. */
export interface Wrapped extends Error {
  readonly [TypeId]: typeof TypeId;
  readonly kind: ExitKind;
  /** The sentence, styled; `message` is the same sentence plain. */
  readonly text: Message.Message;
}

/** An error made with one of the wrappers below, which alone set `TypeId`. */
export const isWrapped = (u: unknown): u is Wrapped =>
  Predicate.isError(u) && Predicate.hasProperty(u, TypeId);

/**
 * The key an error sets to carry lines for stdout, for a failure that still
 * has a partial result, such as what a command wrote before it found
 * problems. Text mode prints them on stdout before the error; under `--json`
 * the error's own fields carry them.
 */
export const partialResult = "~@camocado/clikit/CliKitError/partialResult";

/** An error with lines for stdout. */
export interface HasPartialResult {
  readonly [partialResult]: ReadonlyArray<Message.Message>;
}

export const hasPartialResult = (u: unknown): u is HasPartialResult =>
  Predicate.hasProperty(u, partialResult) &&
  Array.isArray(u[partialResult]) &&
  u[partialResult].every(Message.is);

/**
 * The constructor a wrapper extends: any error class, such as
 * `Schema.TaggedError`'s. `any[]`, not `unknown[]`: TypeScript accepts a
 * mixin's base only with a single rest parameter of type `any[]`.
 */
type ErrorClass = abstract new (...args: any[]) => Error;

const wrap =
  <K extends ExitKind>(kind: K) =>
  <Base extends ErrorClass>(base: Base) => {
    abstract class Wrapped extends base implements Wrapped {
      get [TypeId](): typeof TypeId {
        return TypeId;
      }
      get kind(): K {
        return kind;
      }
      override get [Runtime.errorExitCode]() {
        return exitCodes[kind];
      }
      abstract get text(): Message.Message;
      override get message() {
        return Message.plain(this.text);
      }
    }
    return Wrapped;
  };

/** The command line alone is wrong: exit 2. */
export const usage = wrap("usage");
/** A complete command the tool declined: exit 1. */
export const refused = wrap("refused");
/** Something underneath failed: exit 3. */
export const failed = wrap("failed");
/** The person stopped it: exit 130. */
export const cancelled = wrap("cancelled");

const OwnTypeId = "~@camocado/clikit/CliKitError/Own";

/**
 * One of CliKit's own errors, below. Their kinds are CliKit's contract, so
 * `CliKit.run`'s `exitKinds` can't name them.
 */
export interface CliKitError extends Wrapped {
  readonly [OwnTypeId]: typeof OwnTypeId;
}

/** A wrapper that also marks the error as CliKit's own. */
const own =
  <K extends ExitKind>(kind: K) =>
  <Base extends ErrorClass>(base: Base) => {
    abstract class Own extends wrap(kind)(base) implements CliKitError {
      get [OwnTypeId](): typeof OwnTypeId {
        return OwnTypeId;
      }
    }
    return Own;
  };

const choices = (available: ReadonlyArray<string>) =>
  Message.join(available.map(Message.code), ", ");

// usage: the command line alone is malformed or incomplete.

/** Effect's own parse and validation errors, for a command line that doesn't parse. */
export class InvalidUsage extends own("usage")(
  Schema.TaggedError<InvalidUsage, { readonly brand: unique symbol }>()("InvalidUsage", {
    errors: Schema.Array(CliError.NonShowHelpErrors),
  }),
) {
  override get text() {
    return Message.join(
      this.errors.map((error) => error.message),
      "\n  ",
    );
  }
}

/** A prompt was needed but nobody can answer it, so the input must come as an argument. */
export class MissingInput extends own("usage")(
  Schema.TaggedError<MissingInput, { readonly brand: unique symbol }>()("MissingInput", {
    /** Any one of these answers the prompt. */
    flags: Schema.Array(Schema.String),
    /** The whole command to run instead: what was given, with `<placeholders>` for what is missing. */
    usage: Schema.String,
    /** The values the prompt would have offered, when it was a choice. */
    available: Schema.optional(Schema.Array(Schema.String)),
  }),
) {
  override get text() {
    const given = Message.msg`no prompt can be answered here, so pass ${Message.join(this.flags.map(Message.code), " or ")}`;
    const offered =
      this.available === undefined
        ? Message.msg``
        : Message.msg`. Available: ${choices(this.available)}`;
    return Message.msg`${given}${offered}\n  ${Message.code(this.usage)}`;
  }
}

/** A command group run on its own, such as `pkg` with no `add`, `rm`, …. */
export class MissingSubcommand extends own("usage")(
  Schema.TaggedError<MissingSubcommand, { readonly brand: unique symbol }>()("MissingSubcommand", {
    /** The group's command with a `<command>` placeholder. */
    usage: Schema.String,
    /** The commands the group offers. */
    available: Schema.Array(Schema.String),
  }),
) {
  override get text() {
    return Message.msg`no command given. Available: ${choices(this.available)}\n  ${Message.code(this.usage)}`;
  }
}

// refused: a complete command the tool declined.

/** A prompt had nothing to offer, such as `pkg rm` in a repo with no packages. */
export class NothingToChoose extends own("refused")(
  Schema.TaggedError<NothingToChoose, { readonly brand: unique symbol }>()("NothingToChoose", {
    what: Schema.String,
  }),
) {
  override get text() {
    return Message.msg`No ${this.what} found`;
  }
}

// cancelled: the person stopped it.

/** Ctrl-C, or the end of input, at a prompt: nothing was done. */
export class Cancelled extends own("cancelled")(
  Schema.TaggedError<Cancelled, { readonly brand: unique symbol }>()("Cancelled", {}),
) {
  override get text() {
    return Message.msg`Cancelled.`;
  }
}

// failed: something underneath failed.

export class FileSystemFailed extends own("failed")(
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

/** A process the CLI runs could not be started, or its output could not be read. */
export class ProcessNotStarted extends own("failed")(
  Schema.TaggedError<ProcessNotStarted, { readonly brand: unique symbol }>()("ProcessNotStarted", {
    command: Schema.String,
    cause: Schema.Defect(),
  }),
) {
  override get text() {
    return Message.msg`Failed to run ${Message.code(this.command)}: ${messageOf(this.cause)}`;
  }
}

/** A process the CLI runs exited with a non-zero code. */
export class ProcessExited extends own("failed")(
  Schema.TaggedError<ProcessExited, { readonly brand: unique symbol }>()("ProcessExited", {
    command: Schema.String,
    exitCode: Schema.Int,
  }),
) {
  override get text() {
    return Message.msg`${Message.code(this.command)} exited with ${this.exitCode}`;
  }
}

/** A process the CLI runs printed what it can't read. */
export class UnexpectedOutput extends own("failed")(
  Schema.TaggedError<UnexpectedOutput, { readonly brand: unique symbol }>()("UnexpectedOutput", {
    command: Schema.String,
    output: Schema.String,
  }),
) {
  override get text() {
    return Message.msg`${Message.code(this.command)} printed unexpected output: ${this.output}`;
  }
}

/**
 * A defect: a failure that isn't a typed error, or a thrown exception. A bug
 * in the CLI or what it runs, so `failed`, with the stack on stderr.
 */
export class Unexpected extends own("failed")(
  Schema.TaggedError<Unexpected, { readonly brand: unique symbol }>()("Unexpected", {
    cause: Schema.Defect(),
  }),
) {
  override get text() {
    return Message.msg`Unexpected failure: ${messageOf(this.cause)}`;
  }
}
