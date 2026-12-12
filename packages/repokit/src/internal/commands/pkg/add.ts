import { Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import * as Ask from "@camocado/clikit/Ask";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Model from "../../../Model.ts";
import * as Plan from "../../../Plan.ts";
import * as Repo from "../../../Repo.ts";
import * as Output from "@camocado/clikit/Output";
import * as Questions from "./questions.ts";
import * as PlanOutput from "../plan-output.ts";
import { draftFailed } from "../../file-system.ts";
import * as Options from "../options.ts";

/** @internal */
export const AddResult = Schema.Struct({
  ...Draft.Committed.fields,
  ...Plan.PackageTarget.fields,
  visibility: Model.Visibility,
  /** The template's directory. */
  template: Schema.String,
});
/** @internal */
export interface AddResult extends Schema.Schema.Type<typeof AddResult> {}

const text = (result: AddResult) =>
  PlanOutput.planText(result, (show) => [
    `${show.tag("Created", "addition")} ${result.visibility} package ${show.style.code(result.packageName)} at ${show.path(result.packagePath)} from the template -> ${show.path(result.template)}`,
  ]);

const templateFlag = Flag.String("template").pipe(
  Flag.withDescription("Template name (prompts when omitted)"),
  Flag.optional,
  Ask.ifMissing,
);

/** @internal */
export const add = Command.make(
  "add",
  {
    name: Options.nameArgument,
    template: templateFlag,
    visibility: Flag.Literals("visibility", ["public", "private"]).pipe(
      Flag.withDescription(
        "public: published to npm, in the repo's public scope; private: used only inside the repo (the default)",
      ),
      Flag.withDefault("private"),
    ),
    dryRun: DryRun.flag,
    publicScope: Options.publicScopeFlag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const templateName = yield* Ask.Select({
        provided: options.template,
        param: templateFlag,
        message: "Which template?",
        choices: repo.templates,
        what: "templates",
      });
      // Load it now, so an unknown template is refused before the other prompts.
      const template = yield* repo.template(templateName);
      const name = yield* Model.decodeNewPackageName(
        yield* Ask.String({ ...Questions.packageName, provided: options.name }),
      );
      const { visibility } = options;
      // A public name's scope sets the Repo's public scope when it has none, as --public-scope would.
      const scope =
        visibility === "public"
          ? yield* Questions.resolvePublicScope({
              provided: options.publicScope,
              fromName: name.scope,
            })
          : undefined;

      const plan = yield* repo.planCreate({
        template,
        name,
        visibility,
        scope,
        install: options.install,
      });
      const outcome = yield* (yield* Draft.Draft).commit;
      return {
        ...outcome,
        packageName: plan.packageName,
        packagePath: plan.packagePath,
        visibility,
        template: template.dir,
      } satisfies AddResult;
    }).pipe(draftFailed, Output.command({ result: AddResult, text, advice: PlanOutput.advice })),
).pipe(
  DryRun.provide,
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
