import { Effect, Schema } from "effect";
import { Command } from "effect/cli";
import * as Interaction from "@camocado/clikit/Interaction";
import * as Output from "@camocado/clikit/Output";
import * as Plan from "../../../Plan.ts";
import * as Repo from "../../../Repo.ts";
import { applyPlan } from "../apply.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";
import * as Arguments from "./arguments.ts";

/** @internal */
export const DepRmResult = Schema.Struct({
  ...PlanOutput.PlanOutcome.fields,
  /** The package whose manifest changes. */
  target: Plan.PackageTarget,
  /** The dependency's name. */
  dependency: Schema.String,
  /** What changed in the target's manifest. */
  change: Plan.DependencyChange,
});
/** @internal */
export interface DepRmResult extends Schema.Schema.Type<typeof DepRmResult> {}

const text = (result: DepRmResult) =>
  Effect.flatMap(PlanOutput.show, (show) => {
    const target = show.style.code(result.target.packageName);
    const dep = show.style.code(result.dependency);
    const unchanged = Effect.succeed([
      `${show.tag("Unchanged", "info")} ${target} doesn't list ${dep}`,
    ]);
    return Plan.DependencyChange.match(result.change, {
      Removed: ({ fields }) =>
        PlanOutput.planText(result, () => [
          `${show.tag("Removed", "danger")} ${dep} from ${fields.join(" and ")} of ${target}`,
        ]),
      Unchanged: () => unchanged,
      Added: () => unchanged,
      Moved: () => unchanged,
    });
  });

/** What is left to run, then the check that finds imports of what was removed. */
const advice = Effect.fnUntraced(function* (result: DepRmResult) {
  const show = yield* PlanOutput.show;
  const check =
    !result.dryRun && result.change._tag === "Removed"
      ? [
          `${show.tag("Next", "info")} run ${show.style.code("vpr check")}: ${show.style.code(result.target.packageName)} may still import ${show.style.code(result.dependency)}`,
        ]
      : [];
  return [...(yield* PlanOutput.advice(result)), ...check];
});

/** @internal */
export const rm = Command.make(
  "rm",
  {
    target: Arguments.targetArgument,
    dependency: Arguments.dependencyArgument,
    dryRun: Options.dryRunFlag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const target = yield* Interaction.orChoose({
        provided: options.target,
        flag: "<target>",
        message: "Which package loses the dependency?",
        choices: repo.dependencyTargets,
        what: "packages in apps/ or packages/",
      });
      const dependency = yield* Interaction.orChoose({
        provided: options.dependency,
        flag: "<dependency>",
        message: `Which Repo dependency of ${target}?`,
        choices: repo.repoDependenciesOf(target),
        what: `Repo dependencies of ${target}`,
      });
      const plan = yield* repo.planRemoveDependency({ target, dependency });
      // Nothing to do is no commit, so a retry never relinks or formats.
      const outcome =
        plan.change._tag === "Unchanged"
          ? { dryRun: options.dryRun, changes: [], runs: [], userRuns: [] }
          : yield* applyPlan(plan, options);
      return {
        ...outcome,
        target: plan.target,
        dependency: plan.dependency,
        change: plan.change,
      } satisfies DepRmResult;
    }).pipe(Output.command({ result: DepRmResult, text, advice })),
).pipe(
  Command.withDescription(
    "Remove a Repo dependency from a package in apps/ or packages/, even one on a name no package has",
  ),
  Options.examples([
    { args: "@repo/app @repo/core", description: "Stop depending on it" },
    {
      args: "@repo/app @repo/gone",
      description: "Remove one no package is named, as sync reports",
    },
    { args: "@repo/app @repo/core --dry-run", description: "Show what would change" },
  ]),
);
