import { Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Repo from "../../../Repo.ts";
import * as RepoError from "../../../RepoError.ts";
import * as Output from "@camocado/clikit/Output";
import * as PlanOutput from "./plan-output.ts";
import { changesOf } from "./apply.ts";
import * as Options from "./options.ts";

/**
 * `dryRun` is `--check`. Sync never relinks, so it carries no `installed`.
 *
 * @internal
 */
export const SyncResult = Schema.Struct({
  dryRun: PlanOutput.PlanOutcome.fields.dryRun,
  changes: PlanOutput.PlanOutcome.fields.changes,
});
/** @internal */
export interface SyncResult extends Schema.Schema.Type<typeof SyncResult> {}

const text = (result: SyncResult) =>
  Effect.map(PlanOutput.show, (show) => PlanOutput.wroteLines(show, result.changes));

/** @internal */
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
        // Sync renames nothing, so the Repo's config loads without an install first.
        yield* repo.format(yield* repo.apply(plan));
      }
      if (findings.length > 0) {
        return yield* new RepoError.OutOfSync({
          findings,
          written: changes.flatMap((change) => (change._tag === "Write" ? [change.path] : [])),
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
