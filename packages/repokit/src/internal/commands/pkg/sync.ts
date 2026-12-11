import { Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Plan from "../../../Plan.ts";
import * as Repo from "../../../Repo.ts";
import * as RepoError from "../../../RepoError.ts";
import * as Output from "@camocado/clikit/Output";
import * as PlanOutput from "../plan-output.ts";
import { changesOf } from "../apply.ts";
import * as Options from "../options.ts";

/**
 * `dryRun` is `--dry-run` or `--check`; `--check` reports no changes and runs
 * no tools. Sync never relinks, so it leaves nothing to the operator.
 *
 * @internal
 */
export const SyncResult = PlanOutput.PlanOutcome;
/** @internal */
export interface SyncResult extends Schema.Schema.Type<typeof SyncResult> {}

// Nothing to change prints nothing, dry run or not, as a Repo in sync always has.
const text = (result: SyncResult) =>
  result.changes.length === 0
    ? Effect.succeed([])
    : PlanOutput.planText(result, (show) => PlanOutput.wroteLines(show, result.changes));

/** @internal */
export const sync = Command.make(
  "sync",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDescription(
        "Write nothing; exit non-zero if anything is out of sync (wins over --dry-run)",
      ),
      Flag.withDefault(false),
    ),
    dryRun: DryRun.flag,
  },
  ({ check }) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const plan = yield* repo.planSync;
      const repairCommand = `${yield* CliKit.Invocation} pkg sync`;
      if (check) {
        if (plan.findings.length > 0) {
          return yield* new RepoError.OutOfSync({
            findings: plan.findings,
            written: [],
            repairCommand,
          });
        }
        return { dryRun: true, changes: [], runs: [], userRuns: [] } satisfies SyncResult;
      }
      const dryRun = yield* DryRun.DryRun;
      // A sync plan never relinks, so it formats and never installs.
      const { runs, userRuns } = dryRun
        ? Plan.toolRuns(plan, { install: false })
        : yield* repo.commit(plan, { install: false });
      // Once applied, what sync repaired is no longer a finding; what needs a decision still is.
      const findings = plan.findings.filter((f) => !f.fixable);
      if (findings.length > 0) {
        return yield* new RepoError.OutOfSync({
          findings,
          written: dryRun ? [] : Plan.written(plan.steps),
          repairCommand,
        });
      }
      return { dryRun, changes: changesOf(plan.steps), runs, userRuns } satisfies SyncResult;
    }).pipe(Output.command({ result: SyncResult, text })),
).pipe(
  DryRun.provide,
  Command.withDescription(
    "Derive build configs, references and publish fields for every public package",
  ),
  Options.examples([
    { args: "", description: "Repair what is out of sync, and report what needs a decision" },
    { args: "--dry-run", description: "Show what would change, and change nothing" },
    { args: "--check", description: "Write nothing; exit 1 if anything is out of sync (CI)" },
  ]),
);
