import { Predicate, Runtime, Schema } from "effect";
import * as Message from "./Message.ts";

/**
 * Exit kinds, and one wrapper per kind over Effect's own error class.
 *
 * An error's exit code is Effect's own `Runtime.errorExitCode`; a plain
 * `Schema.TaggedError` exits 1 with its own `message`. A wrapper is shorthand
 * for a CLI-owned error that wants a styled sentence or another kind: it sets
 * the code and `kind`, makes `message` the plain sentence, and requires
 * `text`, so an error without a sentence fails to compile.
 *
 * ```ts
 * class AlreadyExists extends CliKitError.refused(
 *   Schema.TaggedError<AlreadyExists, { readonly brand: unique symbol }>()("AlreadyExists", {
 *     dir: Schema.String,
 *   }),
 * ) {
 *   get text() {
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

const TypeId = "~@repo/cli/CliKitError";

/** What every wrapped error has, whatever its own fields. */
export interface CliKitError extends Error {
  readonly [TypeId]: typeof TypeId;
  readonly kind: ExitKind;
  /** The sentence, styled; `message` is the same sentence plain. */
  readonly text: Message.Message;
}

/** An error made with one of the wrappers below, which alone set `TypeId`. */
export const isCliKitError = (u: unknown): u is CliKitError =>
  Predicate.isError(u) && Predicate.hasProperty(u, TypeId);

/**
 * The key an error sets to carry lines for stdout, for a failure that still
 * has a partial result, such as what a command wrote before it found
 * problems. Text mode prints them on stdout before the error; under `--json`
 * the error's own fields carry them.
 */
export const partialResult = "~@repo/cli/CliKitError/partialResult";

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
    abstract class Wrapped extends base implements CliKitError {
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

/**
 * A defect: a failure that isn't a typed error, or a thrown exception. A bug
 * in the CLI or what it runs, so `failed`, with the stack on stderr.
 */
export class Unexpected extends failed(
  Schema.TaggedError<Unexpected, { readonly brand: unique symbol }>()("Unexpected", {
    cause: Schema.Defect(),
  }),
) {
  get text() {
    const cause = this.cause instanceof Error ? this.cause.message : String(this.cause);
    return Message.msg`Unexpected failure: ${cause}`;
  }
}
