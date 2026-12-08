import { Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Interaction from "@camocado/clikit/Interaction";
import * as Model from "../../../Model.ts";
import * as Plan from "../../../Plan.ts";
import * as Repo from "../../../Repo.ts";
import * as Message from "@camocado/clikit/Message";
import * as Output from "@camocado/clikit/Output";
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
        "public: published to npm, in the repo's public scope; private: used only inside the repo (the default)",
      ),
      Flag.withDefault("private"),
    ),
    dryRun: Options.dryRunFlag,
    publicScope: Options.publicScopeFlag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const interaction = yield* Interaction.Interaction;
      const templateName = yield* Interaction.resolveChoice({
        provided: options.template,
        flag: "--template",
        message: "Which template?",
        choices: repo.templates,
        what: "templates",
      });
      // Load it now, so an unknown template is refused before the other prompts.
      const template = yield* repo.template(templateName);
      const name = yield* Model.decodePackageName(
        yield* interaction.orAsk(options.name, Prompt.packageName),
      );
      const { visibility } = options;
      const scope =
        visibility === "public" ? yield* Prompt.resolvePublicScope(options.publicScope) : undefined;

      const plan = yield* repo.planCreate({ template, name, visibility, scope });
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
      description: "Add a private package",
    },
    {
      args: "widget --template pkg-effect --visibility public --public-scope @acme",
      description: "Add a package published to npm, setting the repo's scope if it has none",
    },
    {
      args: "widget --template pkg-effect --dry-run",
      description: "Show what would be written, and write nothing",
    },
  ]),
);
