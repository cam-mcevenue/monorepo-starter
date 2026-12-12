/**
 * CliKit's own errors, shaped like Effect's `CliError`s.
 *
 * Each carries a type-id field that `isCliKitError` checks, a plain `message`
 * built from its fields, and that message as Effect's `userMessage`, so
 * `Command.run` prints it under its `ERROR` heading. They exit with Effect's
 * default code of 1.
 *
 * An application's own errors are plain `Schema.TaggedError`s that set
 * `userMessage` the same way, with no CliKit base.
 *
 * @since 1.0.0
 */
import { Predicate, Schema } from "effect";
import { CliError, Param } from "effect/cli";
import * as Change from "./Change.ts";
import * as Findings from "./Findings.ts";
import { spell } from "./internal/command-to-run.ts";

const TypeId = "~@camocado/clikit/CliKitError";

/**
 * One of CliKit's own errors.
 *
 * @category models
 * @since 1.0.0
 */
export type CliKitError = MissingInput | EmptyChoices | ProcessFailed | CheckFailed;

/**
 * The failures of running a tool that must exit successfully.
 *
 * @category errors
 * @since 1.0.0
 */
export type ProcessFailed = ProcessNotStarted | ProcessExited;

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
 * `Ask` fails with it when stdin or stdout isn't a terminal, or
 * `--no-input` was given. Its message names the flag or argument that answers
 * the prompt, the choices when there were any, and the whole command to run
 * instead. Like Effect's own `CliError`s, it holds the parameter by its name
 * and kind.
 *
 * **Example** (The printed message)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * const error = new CliKitError.MissingInput({
 *   param: "template",
 *   kind: "flag",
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
  /** The name of the flag or argument that answers the prompt. */
  param: Schema.String,
  /** Whether `param` is a flag or an argument. */
  kind: Schema.Literals([Param.flagKind, Param.argumentKind]),
  /** The whole command to run instead: what was given, with `<placeholders>` for what is missing. */
  usage: Schema.String,
  /** The values the prompt would have offered, when it was a choice. */
  available: Schema.optional(Schema.Array(Schema.String)),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    const offered = this.available === undefined ? "" : `. Available: ${this.available.join(", ")}`;
    return `no prompt can be answered here, so pass ${spell({ name: this.param, kind: this.kind })}${offered}\n  ${this.usage}`;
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

/**
 * The tool could not be started, such as one that isn't installed.
 *
 * @category errors
 * @since 1.0.0
 */
export class ProcessNotStarted extends Schema.TaggedError<
  ProcessNotStarted,
  { readonly brand: unique symbol }
>()("ProcessNotStarted", {
  /** How the tool is named in the message, such as `vp install`. */
  command: Schema.String,
  /** The platform error. */
  cause: Schema.Defect(),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    const reason = Predicate.isError(this.cause) ? this.cause.message : String(this.cause);
    return `Failed to run ${this.command}: ${reason}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * The tool exited with a non-zero code.
 *
 * @category errors
 * @since 1.0.0
 */
export class ProcessExited extends Schema.TaggedError<
  ProcessExited,
  { readonly brand: unique symbol }
>()("ProcessExited", {
  /** How the tool is named in the message, such as `vp install`. */
  command: Schema.String,
  /** The tool's exit code. */
  exitCode: Schema.Int,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.command} exited with ${this.exitCode}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

const changed = Change.Change.match({
  Copy: ({ to }) => `Copied ${to}`,
  Create: ({ path }) => `Created ${path}`,
  Update: ({ path }) => `Updated ${path}`,
  Remove: ({ path }) => `Removed ${path}`,
});

/**
 * A check found something out of place.
 *
 * **Details**
 *
 * `Check.failOnFindings` fails with it. Its message is enough to act on: what
 * `--fix` changed before failing, every Finding left as `[location]: problem`
 * with a problem's later lines indented under it, then how many there are and
 * the command that fixes those it can.
 *
 * **Example** (The printed message)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * const error = new CliKitError.CheckFailed({
 *   findings: [{ location: "a.txt", problem: "out of date", fixable: true }],
 *   changes: [],
 *   command: "rk pkg check",
 *   fixCommand: "vpr rk pkg check --fix"
 * })
 * error.message
 * // => "[a.txt]: out of date\n  rk pkg check: 1 problem found, 1 fixable with vpr rk pkg check --fix"
 * ```
 *
 * @category errors
 * @since 1.0.0
 */
export class CheckFailed extends Schema.TaggedError<
  CheckFailed,
  { readonly brand: unique symbol }
>()("CheckFailed", {
  /** Every Finding left, the fixable ones first. */
  findings: Schema.Array(Findings.Finding),
  /** What `--fix` changed before it failed; empty without it. */
  changes: Schema.Array(Change.Change),
  /** The command that checked, by its path, such as `rk pkg check`. */
  command: Schema.String,
  /** The whole command that fixes the fixable Findings, when there are any. */
  fixCommand: Schema.optional(Schema.String),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    const count = this.findings.length;
    const fixable = this.findings.filter((finding) => finding.fixable).length;
    const fix = this.fixCommand === undefined ? "" : `, ${fixable} fixable with ${this.fixCommand}`;
    return [
      ...this.changes.map((change) => changed(change)),
      ...this.findings.map(
        ({ location, problem }) =>
          // Continuation lines sit deeper than the next Finding, so each reads as one.
          `[${location}]: ${problem.replaceAll("\n", "\n    ")}`,
      ),
      `${this.command}: ${count} problem${count === 1 ? "" : "s"} found${fix}`,
    ].join("\n  ");
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}
