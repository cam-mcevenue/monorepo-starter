import { Effect, Path, Schema } from "effect";
import * as Plan from "../../../Plan.ts";
import * as RepoError from "../../../RepoError.ts";
import * as Repo from "../../../Repo.ts";
import type * as Change from "../../../Change.ts";
import * as PlanOutput from "./plan-output.ts";
import type * as Options from "./options.ts";
import * as Packages from "../../packages.ts";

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
 * would run. Either way, when the install isn't allowed, gives on stderr the
 * instruction to run what is the operator's to run.
 *
 * @internal
 */
export const applyPlan = Effect.fnUntraced(function* (
  plan: Plan.Plan,
  options: Options.ApplyOptions,
) {
  const changes = changesOf(plan.steps);
  const { runs, userRuns } = options.dryRun
    ? Plan.toolRuns(plan, { install: options.install })
    : yield* (yield* Repo.Repo).commit(plan, { install: options.install });
  if (userRuns.length > 0) {
    yield* PlanOutput.adviseUserRuns(userRuns);
  }
  return { dryRun: options.dryRun, changes, runs, userRuns } satisfies PlanOutput.PlanOutcome;
});

/**
 * On a `PackageNotFound` for a directory in `packages/`, fail again listing
 * the packages the command could act on. Matched with `catchIf`: `catchTag`
 * can't narrow the caller's error type, which this leaves open.
 *
 * @internal
 */
export const listingAvailable =
  (choices: Effect.Effect<ReadonlyArray<string>, Repo.LoadError>) =>
  <A, E, R>(effect: Effect.Effect<A, E | RepoError.PackageNotFound, R>) =>
    effect.pipe(
      Effect.catchIf(Schema.is(RepoError.PackageNotFound), (error) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const repo = yield* Repo.Repo;
          if (path.dirname(error.dir) !== path.join(repo.root, Packages.PACKAGES_DIR)) {
            return yield* error;
          }
          const available = yield* choices;
          return yield* new RepoError.PackageNotFound({ dir: error.dir, available });
        }),
      ),
    );
