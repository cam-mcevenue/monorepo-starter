/**
 * CliKit's own errors, shaped like Effect's `CliError`s.
 *
 * Each carries a type-id field that `isCliKitError` checks, a plain `message`
 * built from its fields, and that message as Effect's `userMessage`, so
 * `Command.run` prints it under its `ERROR` heading. Both exit 1, Effect's
 * default.
 *
 * An application's own errors are plain `Schema.TaggedError`s that set
 * `userMessage` the same way, with no CliKit base.
 *
 * @since 1.0.0
 */
import { Predicate, Schema } from "effect";
import { CliError } from "effect/cli";

const TypeId = "~@camocado/clikit/CliKitError";

/**
 * One of CliKit's own errors.
 *
 * @category models
 * @since 1.0.0
 */
export type CliKitError = MissingInput | EmptyChoices;

/**
 * Checks whether a value is one of CliKit's own errors.
 *
 * **When to use**
 *
 * Use to tell CliKit's errors apart from an application's own, such as in a
 * formatter that treats them differently.
 *
 * **Example** (Recognising a CliKit error)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * CliKitError.isCliKitError(new CliKitError.EmptyChoices({ what: "packages" })) // => true
 * CliKitError.isCliKitError(new Error("no")) // => false
 * ```
 *
 * @category guards
 * @since 1.0.0
 */
export const isCliKitError = (u: unknown): u is CliKitError => Predicate.hasProperty(u, TypeId);

/**
 * A prompt was needed but nobody can answer it, so the input must come as an
 * argument.
 *
 * **Details**
 *
 * The `Asker` fails with it when stdin or stdout isn't a terminal, or
 * `--no-input` was given. Its message names the flags that answer the prompt,
 * the choices when there were any, and the whole command to run instead.
 *
 * **Example** (The printed message)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * const error = new CliKitError.MissingInput({
 *   flags: ["--template"],
 *   usage: "vpr rk pkg add widget --template <template>",
 *   available: ["pkg-effect"]
 * })
 * error.message
 * // => "no prompt can be answered here, so pass --template. Available: pkg-effect\n  vpr rk pkg add widget --template <template>"
 * ```
 *
 * @category errors
 * @since 1.0.0
 */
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

/**
 * A choice built when the command runs came up empty, such as `pkg rm` in a
 * repo with no packages.
 *
 * **Details**
 *
 * `Ask.Select` and `Ask.MultiSelect` fail with it whether or not anyone could pick,
 * since there is nothing to pick from.
 *
 * **Example** (The printed message)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * new CliKitError.EmptyChoices({ what: "packages" }).message // => "No packages found"
 * ```
 *
 * @category errors
 * @since 1.0.0
 */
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
