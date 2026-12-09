import { Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Plan from "../../../Plan.ts";
import * as Repo from "../../../Repo.ts";
import * as RepoError from "../../../RepoError.ts";
import * as Output from "@camocado/clikit/Output";
import * as PlanOutput from "./plan-output.ts";
import { changesOf } from "./apply.ts";
import * as Options from "./options.ts";

/**
 * `dryRun` is `--check`, which runs no tools. Sync never relinks, so it leaves
 * nothing to the operator.
 *
 * @internal
 */
export const SyncResult = PlanOutput.PlanOutcome;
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
      // Under --check nothing is written, so nothing is reported as changed.
      const applied = check ? [] : plan.steps;
      const changes = changesOf(applied);
      // A sync plan never relinks, so this formats and never installs.
      const { runs, userRuns } = check
        ? { runs: [], userRuns: [] }
        : yield* repo.commit(plan, { install: false });
      if (findings.length > 0) {
        return yield* new RepoError.OutOfSync({
          findings,
          written: Plan.written(applied),
          repairCommand: `${yield* CliKit.Invocation} pkg sync`,
        });
      }
      return { dryRun: check, changes, runs, userRuns } satisfies SyncResult;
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
