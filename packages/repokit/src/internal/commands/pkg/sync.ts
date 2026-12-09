import { Effect, Path, Schema } from "effect";
import { CliError, Command, Flag } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Change from "../../../Change.ts";
import * as Repo from "../../../Repo.ts";
import * as Output from "@camocado/clikit/Output";
import * as PlanOutput from "./plan-output.ts";
import { changesOf } from "./apply.ts";
import * as Options from "./options.ts";

/**
 * `pkg sync` found problems it can't repair, or under `--check` any problem.
 * Its message is enough to fix the Repo: what sync wrote, then every problem
 * left with what to do about it. Paths are relative to the Repo root.
 */
export class OutOfSync extends Schema.TaggedError<OutOfSync, { readonly brand: unique symbol }>()(
  "OutOfSync",
  {
    findings: Schema.Array(Change.Finding),
    /** The files sync wrote before finding problems; empty under `--check`, which writes nothing. */
    written: Schema.Array(Schema.String),
    /** The command that repairs the fixable findings, starting with the invocation. */
    repairCommand: Schema.String,
  },
) {
  /** `Wrote <file>`, then `[file]: problem`, the ones sync can repair first, each pointing at the command that does. */
  override get message() {
    const line = (finding: Change.Finding) => `[${finding.path}]: ${finding.problem}`;
    const fixable = this.findings
      .filter((finding) => finding.fixable)
      .map((finding) => `${line(finding)} (run ${this.repairCommand})`);
    const byHand = this.findings.filter((finding) => !finding.fixable).map(line);
    const count = this.findings.length;
    return [
      ...this.written.map((path) => `Wrote ${path}`),
      ...fixable,
      ...byHand,
      `pkg sync: ${count} problem${count === 1 ? "" : "s"} found`,
    ].join("\n  ");
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** `dryRun` is `--check`. Sync never relinks, so it carries no `installed`. */
export const SyncResult = Schema.Struct({
  dryRun: PlanOutput.PlanOutcome.fields.dryRun,
  changes: PlanOutput.PlanOutcome.fields.changes,
});
export interface SyncResult extends Schema.Schema.Type<typeof SyncResult> {}

const text = (result: SyncResult) =>
  Effect.map(PlanOutput.show, (show) => PlanOutput.wroteLines(show, result.changes));

export const sync = Command.make(
  "sync",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDescription("Write nothing; exit non-zero if anything is out of sync"),
      Flag.withDefault(false),
    ),
  },
  ({ check }) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const plan = yield* repo.planSync;
      // Applied, what sync repaired is no longer a finding; what needs a decision still is.
      const findings = check ? plan.findings : plan.findings.filter((f) => !f.fixable);
      const changes = check ? [] : changesOf(plan.steps);
      if (!check) {
        yield* repo.apply(plan);
      }
      if (findings.length > 0) {
        const path = yield* Path.Path;
        const relative = (absolute: string) => path.relative(repo.root, absolute);
        return yield* new OutOfSync({
          findings: findings.map((finding) => ({ ...finding, path: relative(finding.path) })),
          written: changes.flatMap((change) =>
            change._tag === "Write" ? [relative(change.path)] : [],
          ),
          repairCommand: `${yield* CliKit.Invocation} pkg sync`,
        });
      }
      return { dryRun: check, changes } satisfies SyncResult;
    }).pipe(Output.command({ result: SyncResult, text })),
).pipe(
  Command.withDescription(
    "Derive build configs, references and publish fields for every public package",
  ),
  Options.examples([
    { args: "", description: "Repair what is out of sync, and report what needs a decision" },
    { args: "--check", description: "Write nothing; exit 1 if anything is out of sync (CI)" },
  ]),
);
