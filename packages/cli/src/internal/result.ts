import { Schema } from "effect";
import * as RepoCliError from "../RepoCliError.ts";
import * as Change from "./change.ts";

/**
 * The output contract: what `--json` prints. One envelope per run, success or
 * failure, generic over the command's result. Paths are absolute; `message`
 * is the sentence text mode prints, plain.
 */

/** What every command that applies a plan reports. */
export const PlanOutcome = Schema.Struct({
  dryRun: Schema.Boolean,
  changes: Schema.Array(Change.Change),
  /** Whether `vp install` ran afterwards. */
  installed: Schema.Boolean,
});
export interface PlanOutcome extends Schema.Schema.Type<typeof PlanOutcome> {}

export const Success = <Result extends Schema.Top>(result: Result) =>
  Schema.TaggedStruct("Success", { command: Schema.String, root: Schema.String, result });

/**
 * An error from outside the CLI's own union, such as a plain
 * `Schema.TaggedError` from a library: reported by its tag and its sentence.
 */
export const OtherError = Schema.Struct({
  _tag: Schema.optionalKey(Schema.String),
  message: Schema.String,
});
export interface OtherError extends Schema.Schema.Type<typeof OtherError> {}

export const Failure = Schema.TaggedStruct("Failure", {
  /** Absent when the run failed before a command was chosen. */
  command: Schema.optionalKey(Schema.String),
  /** Absent when the run failed before the repo root was found. */
  root: Schema.optionalKey(Schema.String),
  message: Schema.String,
  error: Schema.Union([RepoCliError.RepoCliError, OtherError]),
});
export interface Failure extends Schema.Schema.Type<typeof Failure> {}

export const Envelope = <Result extends Schema.Top>(result: Result) =>
  Schema.Union([Success(result), Failure]);
