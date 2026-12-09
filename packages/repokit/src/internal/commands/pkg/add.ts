import { Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Interaction from "@camocado/clikit/Interaction";
import * as Model from "../../../Model.ts";
import * as Plan from "../../../Plan.ts";
import * as Repo from "../../../Repo.ts";
import * as Output from "@camocado/clikit/Output";
import * as Prompt from "./prompt.ts";
import * as PlanOutput from "../plan-output.ts";
import { applyPlan } from "../apply.ts";
import * as Options from "../options.ts";

/** @internal */
export const AddResult = Schema.Struct({
  ...PlanOutput.PlanOutcome.fields,
  ...Plan.PackageTarget.fields,
  visibility: Model.Visibility,
  /** The template's directory. */
  template: Schema.String,
  /** The Repo's private scope, when the package was named outside it. */
  outsidePrivateScope: Schema.optionalKey(Schema.String),
});
/** @internal */
export interface AddResult extends Schema.Schema.Type<typeof AddResult> {}

const text = (result: AddResult) =>
  PlanOutput.planText(result, (show) => [
    `${show.tag("Created", "addition")} ${result.visibility} package ${show.style.code(result.packageName)} at ${show.path(result.packagePath)} from the template -> ${show.path(result.template)}`,
  ]);

/** What is left to run, then, for a package outside the private scope, what the lint rule won't cover. */
const advice = Effect.fnUntraced(function* (result: AddResult) {
  const show = yield* PlanOutput.show;
  const note =
    result.outsidePrivateScope === undefined
      ? []
      : [
          `${show.tag("Note", "caution")} ${show.style.code(result.packageName)} is outside the private scope ${show.style.code(result.outsidePrivateScope)}: the lint rule that checks imports of the Repo's packages won't cover it`,
        ];
  return [...(yield* PlanOutput.advice(result)), ...note];
});

/** @internal */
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
      const templateName = yield* Interaction.orChoose({
        provided: options.template,
        flag: "--template",
        message: "Which template?",
        choices: repo.templates,
        what: "templates",
      });
      // Load it now, so an unknown template is refused before the other prompts.
      const template = yield* repo.template(templateName);
      const name = yield* Model.decodeNewPackageName(
        yield* Interaction.orAsk(options.name, Prompt.packageName),
      );
      const { visibility } = options;
      // A public name's scope sets the Repo's public scope when it has none, as --public-scope would.
      const scope =
        visibility === "public"
          ? yield* Prompt.resolvePublicScope({
              provided: options.publicScope,
              fromName: name.scope,
            })
          : undefined;

      const plan = yield* repo.planCreate({ template, name, visibility, scope });
      const outcome = yield* applyPlan(plan, options);
      return {
        ...outcome,
        packageName: plan.packageName,
        packagePath: plan.packagePath,
        visibility,
        template: template.dir,
        ...(plan.outsidePrivateScope === undefined
          ? {}
          : { outsidePrivateScope: plan.outsidePrivateScope }),
      } satisfies AddResult;
    }).pipe(Output.command({ result: AddResult, text, advice })),
).pipe(
  Command.withDescription("Stub a new package in packages/ from a template"),
  Options.examples([
    {
      args: "@repo/widget --template pkg-effect",
      description: "Add a private package",
    },
    {
      args: "@acme/widget --template pkg-effect --visibility public",
      description: "Add a package published to npm, setting the repo's scope if it has none",
    },
    {
      args: "@repo/widget --template pkg-effect --dry-run",
      description: "Show what would be written, and write nothing",
    },
  ]),
);
