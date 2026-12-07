import { Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import * as CliKit from "../../../clikit/CliKit.ts";
import * as Interaction from "../../../clikit/Interaction.ts";
import * as Model from "../../../Model.ts";
import * as Plan from "../../../Plan.ts";
import * as Workspace from "../../../Workspace.ts";
import * as Message from "../../../clikit/Message.ts";
import * as Output from "../../../clikit/Output.ts";
import * as Prompt from "./prompt.ts";
import * as PlanOutput from "./plan-output.ts";
import { applyPlan } from "./apply.ts";
import * as Options from "./options.ts";

export const AddResult = Schema.Struct({
  ...PlanOutput.PlanOutcome.fields,
  ...Plan.PackageTarget.fields,
  visibility: Schema.Literals(["public", "private"]),
  /** The template's directory. */
  template: Schema.String,
});
export interface AddResult extends Schema.Schema.Type<typeof AddResult> {}

const text: Output.Text<AddResult> = (result) =>
  PlanOutput.planText(result, () => ({
    stdout: [
      Message.msg`${Message.tag("Created", "success")} ${result.visibility} package ${Message.code(result.packageName)} at ${Message.path(result.packagePath)} from the template -> ${Message.path(result.template)}`,
    ],
    stderr: PlanOutput.installHint(result),
  }));

export const add = Command.make(
  "add",
  {
    name: Options.nameArgument,
    template: Flag.String("template").pipe(
      Flag.withDescription("Template name (prompts when omitted)"),
      Flag.optional,
      CliKit.prompted,
    ),
    visibility: Flag.Literals("visibility", ["public", "private"]).pipe(
      Flag.withDescription(
        "public: published to npm, in the repo's npm scope; private: workspace-only (the default)",
      ),
      Flag.withDefault("private"),
    ),
    dryRun: Options.dryRunFlag,
    npmScope: Options.npmScopeFlag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const workspace = yield* Workspace.Workspace;
      const interaction = yield* Interaction.Interaction;
      const templateName = yield* Interaction.resolveChoice({
        provided: options.template,
        flag: "--template",
        message: "Which template?",
        choices: workspace.templates,
        what: "templates",
      });
      // Load it now, so an unknown template is refused before the other prompts.
      const template = yield* workspace.template(templateName);
      const name = yield* Model.decodePackageName(
        yield* interaction.orAsk(options.name, Prompt.packageName),
      );
      const { visibility } = options;
      const scope =
        visibility === "public" ? yield* Prompt.resolveScope(options.npmScope) : undefined;

      const plan = yield* workspace.planCreate({ template, name, visibility, scope });
      const outcome = yield* applyPlan(plan, options);
      return {
        ...outcome,
        packageName: plan.packageName,
        packagePath: plan.packagePath,
        visibility,
        template: template.dir,
      } satisfies AddResult;
    }).pipe(Output.command({ result: AddResult, text })),
).pipe(
  Command.withDescription("Stub a new package in packages/ from a template"),
  Options.examples([
    {
      args: "widget --template pkg-effect",
      description: "Add a workspace-only package",
    },
    {
      args: "widget --template pkg-effect --visibility public --npm-scope @acme",
      description: "Add a package published to npm, setting the repo's scope if it has none",
    },
    {
      args: "widget --template pkg-effect --dry-run",
      description: "Show what would be written, and write nothing",
    },
  ]),
);
