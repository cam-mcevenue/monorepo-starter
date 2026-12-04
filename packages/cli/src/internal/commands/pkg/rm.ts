import { Effect, Option, Path, Schema } from "effect";
import { Command, Flag, Prompt as EffectPrompt } from "effect/cli";
import * as Model from "../../../Model.ts";
import * as Workspace from "../../../Workspace.ts";
import * as Message from "../../message.ts";
import * as Output from "../../output.ts";
import * as Prompt from "../../prompt.ts";
import * as Result from "../../result.ts";
import { applyPlan, listingAvailable } from "./apply.ts";
import * as Options from "./options.ts";

export const RmResult = Schema.Union([
  Schema.TaggedStruct("Removed", {
    ...Result.PlanOutcome.fields,
    packageName: Schema.String,
    packagePath: Schema.String,
    /** A public package may also be on npm, which removing it here leaves untouched. */
    wasPublic: Schema.Boolean,
  }),
  /** Declined at the confirmation prompt: nothing was deleted. */
  Schema.TaggedStruct("Aborted", { packageName: Schema.String, packagePath: Schema.String }),
]).pipe(Schema.toTaggedUnion("_tag"));
export type RmResult = typeof RmResult.Type;

const text: Output.Text<RmResult> = RmResult.match({
  Aborted: () => ({
    stdout: [Message.msg`${Message.tag("Aborted", "caution")} nothing deleted`],
    stderr: [],
  }),
  Removed: (result) =>
    result.dryRun
      ? { stdout: Output.dryRunLines(result.changes), stderr: [] }
      : {
          stdout: [
            Message.msg`${Message.tag("Removed", "success")} ${Message.code(result.packageName)} at ${Message.path(result.packagePath)}`,
          ],
          stderr: [
            ...(result.wasPublic
              ? [
                  Message.msg`${Message.tag("Note", "caution")} any release already on npm is untouched; deprecate it there if needed`,
                ]
              : []),
            ...Output.installHint(result),
          ],
        },
});

export const rm = Command.make(
  "rm",
  {
    name: Options.nameArgument,
    yes: Flag.Boolean("yes").pipe(
      Flag.withDescription("Skip the confirmation prompt"),
      Flag.withAlias("y"),
      Flag.withDefault(false),
    ),
    dryRun: Options.dryRunFlag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const workspace = yield* Workspace.Workspace;
      const path = yield* Path.Path;
      const usage = Options.invocation("rm", [
        Option.getOrElse(options.name, () => "<name>"),
        "--yes",
        ...Options.applyFlags(options),
      ]);
      const name = yield* Model.decodePackageName(
        yield* Prompt.resolveChoice({
          provided: options.name,
          flag: "<name>",
          message: "Which package?",
          choices: workspace.removablePackages,
          what: "removable packages in packages/",
          usage,
        }),
      );

      // Planned before asking, so a "yes" is never followed by a refusal.
      const plan = yield* workspace
        .planRemove(name)
        .pipe(listingAvailable(workspace.removablePackages));
      const target = { packageName: plan.packageName, packagePath: plan.packagePath };
      if (!options.yes && !options.dryRun) {
        const confirmed = yield* Prompt.ask(
          { flags: ["--yes"], usage },
          EffectPrompt.run(
            EffectPrompt.Confirm({
              message: `Delete ${plan.packageName} (${path.relative(workspace.root, plan.packagePath)})?`,
              initial: false,
            }),
          ),
        );
        if (!confirmed) {
          return RmResult.cases.Aborted.make(target);
        }
      }
      const outcome = yield* applyPlan(plan, options);
      return RmResult.cases.Removed.make({ ...outcome, ...target, wasPublic: plan.wasPublic });
    }).pipe(Output.command({ name: "pkg rm", result: RmResult, text })),
).pipe(
  Command.withDescription("Delete a package in packages/ that nothing depends on"),
  Options.examples([
    { args: "widget --yes", description: "Delete without the confirmation prompt" },
    { args: "widget --dry-run", description: "Show what would be removed, and remove nothing" },
  ]),
);
