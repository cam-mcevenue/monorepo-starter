import { Effect, Path, Schema } from "effect";
import { Command } from "effect/cli";
import * as Ask from "@camocado/clikit/Ask";
import * as Confirmation from "@camocado/clikit/Confirmation";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Plan from "../../../Plan.ts";
import * as Repo from "../../../Repo.ts";
import * as Output from "@camocado/clikit/Output";
import * as PlanOutput from "../plan-output.ts";
import * as Choices from "../choices.ts";
import { draftFailed } from "../../file-system.ts";
import * as Options from "../options.ts";

/** @internal */
export const RmResult = Schema.Union([
  Schema.TaggedStruct("Removed", {
    ...Draft.Committed.fields,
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
    autoConfirm: Confirmation.flag,
    dryRun: DryRun.flag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const draft = yield* Draft.Draft;
      const path = yield* Path.Path;
      const name = yield* Choices.choosePackage({
        provided: options.name,
        param: Options.nameArgument,
        message: "Which package?",
        choices: repo.removablePackages,
        what: "removable packages in packages/",
      });

      // Planned before asking, so a "yes" is never followed by a refusal.
      const plan = yield* repo
        .planRemove({ name, install: options.install })
        .pipe(Choices.listingAvailable(repo.removablePackages));
      const target = { packageName: plan.packageName, packagePath: plan.packagePath };
      const message = `Delete ${plan.packageName} (${path.relative(repo.root, plan.packagePath)})?`;
      const confirmed = yield* Confirmation.confirm({
        question: Ask.Confirm,
        provided: options.autoConfirm,
        message,
      });
      if (!confirmed) {
        return RmResult.cases.Aborted.make(target);
      }
      const outcome = yield* draft.commit;
      return RmResult.cases.Removed.make({ ...outcome, ...target, wasPublic: plan.wasPublic });
    }).pipe(draftFailed, Output.command({ result: RmResult, text, advice })),
).pipe(
  DryRun.provide,
  Command.withDescription("Delete a package in packages/ that nothing depends on"),
  Options.examples([
    { args: "@repo/widget --auto-confirm", description: "Delete without the confirmation prompt" },
    {
      args: "@repo/widget --dry-run",
      description: "Show what would be removed, and remove nothing",
    },
  ]),
);
