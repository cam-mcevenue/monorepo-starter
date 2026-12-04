import { Schema } from "effect";
import * as RepoCliError from "../RepoCliError.ts";
import * as Change from "./change.ts";

/**
 * The output contract: what `--json` prints. One envelope per run, success or
 * failure, generic over the command's result. Paths are absolute; `message`
 * is the sentence text mode prints, plain.
 */

/** The package a command created or removed. */
export const PackageTarget = Schema.Struct({
  packageName: Schema.String,
  packagePath: Schema.String,
});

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

export const Failure = Schema.TaggedStruct("Failure", {
  /** Absent when the run failed before a command was chosen. */
  command: Schema.optionalKey(Schema.String),
  /** Absent when the run failed before the repo root was found. */
  root: Schema.optionalKey(Schema.String),
  message: Schema.String,
  error: RepoCliError.RepoCliError,
});
export interface Failure extends Schema.Schema.Type<typeof Failure> {}

export const Envelope = <Result extends Schema.Top>(result: Result) =>
  Schema.Union([Success(result), Failure]);
