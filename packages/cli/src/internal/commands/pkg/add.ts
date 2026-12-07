import { Effect, Option, Schema } from "effect";
import { CliError, Command, Flag } from "effect/cli";
import * as Plan from "../../../Plan.ts";
import * as Workspace from "../../../Workspace.ts";
import * as Message from "../../../Message.ts";
import * as Output from "../../../Output.ts";
import * as Prompt from "../../prompt.ts";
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
    ),
    public: Flag.Boolean("public").pipe(
      Flag.withDescription("Publishable to npm, in the repo's npm scope"),
      Flag.withDefault(false),
    ),
    private: Flag.Boolean("private").pipe(
      Flag.withDescription("Workspace-only (the type prompts when neither flag is given)"),
      Flag.withDefault(false),
    ),
    dryRun: Options.dryRunFlag,
    npmScope: Options.npmScopeFlag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const workspace = yield* Workspace.Workspace;
      /** Everything given, with placeholders for what is missing; `private` when neither type was. */
      const usage = ({ needsScope }: { readonly needsScope: boolean }) =>
        Options.usage({
          command: "add",
          name: options.name,
          parts: [
            `--template ${Option.getOrElse(options.template, () => "<template>")}`,
            options.public ? "--public" : "--private",
            Options.scopeFlag({ provided: options.npmScope, needsScope }),
          ],
          apply: options,
        });
      const templateName = yield* Prompt.resolveChoice({
        provided: options.template,
        flag: "--template",
        message: "Which template?",
        choices: workspace.templates,
        what: "templates",
        usage: usage({ needsScope: false }),
      });
      // Load it now, so an unknown template is refused before the other prompts.
      const template = yield* workspace.template(templateName);
      const name = yield* Prompt.resolveName({
        provided: options.name,
        usage: usage({ needsScope: false }),
      });
      const visibility = yield* Prompt.resolveVisibility({
        isPublic: options.public,
        isPrivate: options.private,
        usage: usage({ needsScope: false }),
      });
      const scope =
        visibility === "public"
          ? yield* Prompt.resolveScope({
              provided: options.npmScope,
              usage: usage({ needsScope: true }),
            })
          : undefined;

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
  Command.validate((options) =>
    options.public && options.private
      ? Effect.fail(
          new CliError.ValidationError({ message: "Pass --public or --private, not both" }),
        )
      : Effect.void,
  ),
  Command.withDescription("Stub a new package in packages/ from a template"),
  Options.examples([
    {
      args: "widget --template pkg-effect --private",
      description: "Add a workspace-only package",
    },
    {
      args: "widget --template pkg-effect --public --npm-scope @acme",
      description: "Add a package published to npm, setting the repo's scope if it has none",
    },
    {
      args: "widget --template pkg-effect --private --dry-run",
      description: "Show what would be written, and write nothing",
    },
  ]),
);
