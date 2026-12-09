import { Effect, Schema } from "effect";
import { Command, Prompt } from "effect/cli";
import * as Interaction from "@camocado/clikit/Interaction";
import * as Output from "@camocado/clikit/Output";
import * as Plan from "../../../Plan.ts";
import * as Repo from "../../../Repo.ts";
import * as RepoDependencies from "../../repo-dependencies.ts";
import { applyPlan } from "../apply.ts";
import * as Choices from "../choices.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";
import * as Arguments from "./arguments.ts";

/** @internal */
export const DepRmResult = Schema.Union([
  Schema.TaggedStruct("Removed", {
    ...PlanOutput.PlanOutcome.fields,
    /** The package whose manifest changed. */
    target: Plan.PackageTarget,
    /** The dependency's name. */
    dependency: Schema.String,
    /** Every field it was removed from. */
    fields: Schema.NonEmptyArray(Plan.DependencyField),
  }),
  /** The target doesn't list it: nothing to remove, so nothing was asked. */
  Schema.TaggedStruct("Unchanged", { target: Plan.PackageTarget, dependency: Schema.String }),
  /** Declined at the confirmation prompt: nothing was removed. */
  Schema.TaggedStruct("Aborted", { target: Plan.PackageTarget, dependency: Schema.String }),
]).pipe(Schema.toTaggedUnion("_tag"));
/** @internal */
export type DepRmResult = typeof DepRmResult.Type;

const text = (result: DepRmResult) =>
  Effect.flatMap(PlanOutput.show, (show) => {
    const target = show.style.code(result.target.packageName);
    const dep = show.style.code(result.dependency);
    return DepRmResult.match(result, {
      Removed: (removed) =>
        PlanOutput.planText(removed, () => [
          `${show.tag("Removed", "danger")} ${dep} from ${removed.fields.join(" and ")} of ${target}`,
        ]),
      Unchanged: () =>
        Effect.succeed([`${show.tag("Unchanged", "info")} ${target} doesn't list ${dep}`]),
      Aborted: () => Effect.succeed([`${show.tag("Aborted", "caution")} nothing removed`]),
    });
  });

/** What is left to run, then the check that finds imports of what was removed. */
const advice = DepRmResult.match({
  Removed: Effect.fnUntraced(function* (result) {
    const show = yield* PlanOutput.show;
    const check = result.dryRun
      ? []
      : [
          `${show.tag("Next", "info")} run ${show.style.code("vpr check")}: ${show.style.code(result.target.packageName)} may still import ${show.style.code(result.dependency)}`,
        ];
    return [...(yield* PlanOutput.advice(result)), ...check];
  }),
  Unchanged: () => Effect.succeed([]),
  Aborted: () => Effect.succeed([]),
});

/** @internal */
export const rm = Command.make(
  "rm",
  {
    target: Arguments.targetArgument,
    dependency: Arguments.dependencyArgument,
    yes: Options.yesFlag,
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
        choices: Choices.asChoices(repo.dependencyTargets),
        what: `packages in ${RepoDependencies.SIDES.target.where}`,
      });
      const dependency = yield* Interaction.orChoose({
        provided: options.dependency,
        flag: "<dependency>",
        message: `Which Repo dependency of ${target}?`,
        choices: Choices.asChoices(repo.removableDependencies({ target })),
        what: `Repo dependencies of ${target}`,
      });
      // Planned before asking, so a "yes" is never followed by a refusal.
      const plan = yield* repo.planRemoveDependency({ target, dependency });
      const named = { target: plan.target, dependency: plan.dependency };
      if (plan.change._tag === "Unchanged") {
        return DepRmResult.cases.Unchanged.make(named);
      }
      const { fields } = plan.change;
      if (!options.yes && !options.dryRun) {
        const interaction = yield* Interaction.Interaction;
        const confirmed = yield* interaction.ask(
          Prompt.Confirm({
            message: `Remove ${plan.dependency} from ${fields.join(" and ")} of ${plan.target.packageName}?`,
            initial: false,
          }),
          { flag: "--yes" },
        );
        if (!confirmed) {
          return DepRmResult.cases.Aborted.make(named);
        }
      }
      const outcome = yield* applyPlan(plan, options);
      return DepRmResult.cases.Removed.make({ ...outcome, ...named, fields });
    }).pipe(Output.command({ result: DepRmResult, text, advice })),
).pipe(
  Command.withDescription(
    "Remove a Repo dependency from a package in apps/ or packages/, even one on a name no package has",
  ),
  Options.examples([
    { args: "@repo/app @repo/core", description: "Stop depending on it, after confirming" },
    { args: "@repo/app @repo/core --yes", description: "Without the confirmation prompt" },
    {
      args: "@repo/app @repo/gone",
      description: "Remove one no package is named, as sync reports",
    },
    { args: "@repo/app @repo/core --dry-run", description: "Show what would change" },
  ]),
);
