import { Effect } from "effect";
import { DryRun } from "@camocado/clikit/DryRun";
import * as Plan from "../../Plan.ts";
import * as Repo from "../../Repo.ts";
import type * as Change from "../../Change.ts";
import * as PlanOutput from "./plan-output.ts";

/**
 * A plan's steps as a result reports them: file contents left out.
 *
 * @internal
 */
export const changesOf = (steps: ReadonlyArray<Plan.Step>): ReadonlyArray<Change.Change> =>
  steps.map((step) =>
    Plan.Step.$match(step, {
      Copy: ({ from, to }): Change.Change => ({ _tag: "Copy", from, to }),
      Create: ({ path }): Change.Change => ({ _tag: "Create", path }),
      Update: ({ path }): Change.Change => ({ _tag: "Update", path }),
      Remove: ({ path }): Change.Change => ({ _tag: "Remove", path }),
    }),
  );

/**
 * Commit the plan, or under `--dry-run` only report it, with the tools it
 * would run. A plan that changes nothing is never committed. The Result's
 * `userRuns` is what `PlanOutput.advice` tells the operator to run.
 *
 * @internal
 */
export const applyPlan = Effect.fnUntraced(function* ({
  plan,
  install,
}: {
  readonly plan: Plan.Plan;
  readonly install: boolean;
}) {
  const dryRun = yield* DryRun;
  // Nothing to do commits nothing, so a retry never relinks or formats.
  if (plan.steps.length === 0 && !plan.relinks) {
    return {
      dryRun,
      changes: [],
      runs: [],
      userRuns: [],
    } satisfies PlanOutput.PlanOutcome;
  }
  const changes = changesOf(plan.steps);
  const { runs, userRuns } = dryRun
    ? Plan.toolRuns(plan, { install })
    : yield* (yield* Repo.Repo).commit(plan, { install });
  return { dryRun, changes, runs, userRuns } satisfies PlanOutput.PlanOutcome;
});
