import { Predicate, Schema } from "effect";
import { CliError } from "effect/cli";

/**
 * CliKit's own errors, shaped like Effect's `CliError`s: each carries a
 * type-id field that `isCliKitError` checks, a plain `message` built from its
 * fields, and that message as Effect's `userMessage`, so `Command.run` prints
 * it under its `ERROR` heading. Both exit 1, Effect's default.
 *
 * An application's own errors are plain `Schema.TaggedError`s that set
 * `userMessage` the same way, with no CliKit base.
 */

const TypeId = "~@camocado/clikit/CliKitError";

/** One of CliKit's own errors. */
export type CliKitError = MissingInput | EmptyChoices;

/** Whether `u` is one of CliKit's own errors. */
export const isCliKitError = (u: unknown): u is CliKitError => Predicate.hasProperty(u, TypeId);

/** A prompt was needed but nobody can answer it, so the input must come as an argument. */
export class MissingInput extends Schema.TaggedError<
  MissingInput,
  { readonly brand: unique symbol }
>()("MissingInput", {
  /** Any one of these answers the prompt. */
  flags: Schema.Array(Schema.String),
  /** The whole command to run instead: what was given, with `<placeholders>` for what is missing. */
  usage: Schema.String,
  /** The values the prompt would have offered, when it was a choice. */
  available: Schema.optional(Schema.Array(Schema.String)),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    const offered = this.available === undefined ? "" : `. Available: ${this.available.join(", ")}`;
    return `no prompt can be answered here, so pass ${this.flags.join(" or ")}${offered}\n  ${this.usage}`;
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** A choice built when the command runs came up empty, such as `pkg rm` in a repo with no packages. */
export class EmptyChoices extends Schema.TaggedError<
  EmptyChoices,
  { readonly brand: unique symbol }
>()("EmptyChoices", {
  /** What was looked for, such as `packages`. */
  what: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `No ${this.what} found`;
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}
