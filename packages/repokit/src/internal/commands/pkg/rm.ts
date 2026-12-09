import { Effect, Path, Schema } from "effect";
import { Command, Flag, Prompt } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Interaction from "@camocado/clikit/Interaction";
import * as Model from "../../../Model.ts";
import * as Plan from "../../../Plan.ts";
import * as Repo from "../../../Repo.ts";
import * as Output from "@camocado/clikit/Output";
import * as PlanOutput from "../plan-output.ts";
import * as Apply from "../apply.ts";
import * as Options from "../options.ts";

/** @internal */
export const RmResult = Schema.Union([
  Schema.TaggedStruct("Removed", {
    ...PlanOutput.PlanOutcome.fields,
    ...Plan.PackageTarget.fields,
    /** A public package may also be on npm, which removing it here leaves untouched. */
    wasPublic: Schema.Boolean,
  }),
  /** Declined at the confirmation prompt: nothing was deleted. */
  Schema.TaggedStruct("Aborted", Plan.PackageTarget.fields),
]).pipe(Schema.toTaggedUnion("_tag"));
/** @internal */
export type RmResult = typeof RmResult.Type;

const text = RmResult.match({
  Aborted: () =>
    Effect.map(PlanOutput.show, (show) => [`${show.tag("Aborted", "caution")} nothing deleted`]),
  Removed: (result) =>
    PlanOutput.planText(result, (show) => [
      `${show.tag("Removed", "danger")} ${show.style.code(result.packageName)} at ${show.path(result.packagePath)}`,
    ]),
});

/** What is left to run, then, for a removed public package, that npm is untouched. */
const advice = RmResult.match({
  Aborted: () => Effect.succeed([]),
  Removed: Effect.fnUntraced(function* (result) {
    const show = yield* PlanOutput.show;
    const npm =
      result.wasPublic && !result.dryRun
        ? [
            `${show.tag("Note", "caution")} any release already on npm is untouched; deprecate it there if needed`,
          ]
        : [];
    return [...(yield* PlanOutput.advice(result)), ...npm];
  }),
});

/** @internal */
export const rm = Command.make(
  "rm",
  {
    name: Options.nameArgument,
    yes: Flag.Boolean("yes").pipe(
      Flag.withDescription("Skip the confirmation prompt"),
      Flag.withAlias("y"),
      Flag.withDefault(false),
      CliKit.prompted,
    ),
    dryRun: Options.dryRunFlag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const path = yield* Path.Path;
      const name = yield* Model.decodePackageName(
        yield* Interaction.orChoose({
          provided: options.name,
          flag: "<name>",
          message: "Which package?",
          choices: repo.removablePackages,
          what: "removable packages in packages/",
        }),
      );

      // Planned before asking, so a "yes" is never followed by a refusal.
      const plan = yield* repo
        .planRemove(name)
        .pipe(Apply.listingAvailable(repo.removablePackages));
      const target = { packageName: plan.packageName, packagePath: plan.packagePath };
      if (!options.yes && !options.dryRun) {
        const interaction = yield* Interaction.Interaction;
        const confirmed = yield* interaction.ask(
          Prompt.Confirm({
            message: `Delete ${plan.packageName} (${path.relative(repo.root, plan.packagePath)})?`,
            initial: false,
          }),
          { flag: "--yes" },
        );
        if (!confirmed) {
          return RmResult.cases.Aborted.make(target);
        }
      }
      const outcome = yield* Apply.applyPlan(plan, options);
      return RmResult.cases.Removed.make({ ...outcome, ...target, wasPublic: plan.wasPublic });
    }).pipe(Output.command({ result: RmResult, text, advice })),
).pipe(
  Command.withDescription("Delete a package in packages/ that nothing depends on"),
  Options.examples([
    { args: "widget --yes", description: "Delete without the confirmation prompt" },
    { args: "widget --dry-run", description: "Show what would be removed, and remove nothing" },
  ]),
);
