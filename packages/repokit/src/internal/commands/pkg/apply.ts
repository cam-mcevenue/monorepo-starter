import { Effect, Path, Schema } from "effect";
import * as Plan from "../../../Plan.ts";
import * as RepoError from "../../../RepoError.ts";
import * as Snapshot from "../../../Snapshot.ts";
import * as Repo from "../../../Repo.ts";
import type * as Change from "../../../Change.ts";
import * as PlanOutput from "./plan-output.ts";
import type * as Options from "./options.ts";

/** Carrying out a plan, and reporting it as a result does. */

/** A plan's steps as a result reports them: file contents left out. */
export const changesOf = (steps: ReadonlyArray<Plan.Step>): ReadonlyArray<Change.Change> =>
  steps.map((step) =>
    Plan.Step.$match(step, {
      Copy: ({ from, to }): Change.Change => ({ _tag: "Copy", from, to }),
      Remove: ({ path }): Change.Change => ({ _tag: "Remove", path }),
      Write: ({ path }): Change.Change => ({ _tag: "Write", path }),
    }),
  );

/**
 * Apply the plan and relink, or under `--dry-run` only report it. Under
 * `--no-install`, says on stderr what is left to do.
 */
export const applyPlan = Effect.fnUntraced(function* (
  plan: Plan.Plan,
  options: Options.ApplyOptions,
) {
  const changes = changesOf(plan.steps);
  if (options.dryRun) {
    return { dryRun: true, changes, installed: false } satisfies PlanOutput.PlanOutcome;
  }
  const repo = yield* Repo.Repo;
  yield* repo.apply(plan);
  if (options.install) {
    yield* repo.install;
  } else {
    yield* PlanOutput.adviseInstall;
  }
  return { dryRun: false, changes, installed: options.install } satisfies PlanOutput.PlanOutcome;
});

/**
 * On a `PackageNotFound` for a directory in `packages/`, fail again listing
 * the packages the command could act on. Matched with `catchIf`: `catchTag`
 * can't narrow the caller's error type, which this leaves open.
 */
export const listingAvailable =
  (choices: Effect.Effect<ReadonlyArray<string>, Repo.LoadError>) =>
  <A, E, R>(effect: Effect.Effect<A, E | RepoError.PackageNotFound, R>) =>
    effect.pipe(
      Effect.catchIf(Schema.is(RepoError.PackageNotFound), (error) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const repo = yield* Repo.Repo;
          if (path.dirname(error.dir) !== path.join(repo.root, Snapshot.PACKAGES_DIR)) {
            return yield* error;
          }
          const available = yield* choices;
          return yield* new RepoError.PackageNotFound({ dir: error.dir, available });
        }),
      ),
    );
