import { Effect, Option, Schema } from "effect";
import { Command } from "effect/cli";
import * as Model from "../../../Model.ts";
import * as Workspace from "../../../Workspace.ts";
import * as Message from "../../message.ts";
import * as Output from "../../output.ts";
import * as Prompt from "../../prompt.ts";
import * as Result from "../../result.ts";
import { applyPlan, listingAvailable } from "./apply.ts";
import * as Options from "./options.ts";

export const MakePublicResult = Schema.Union([
  Schema.TaggedStruct("MadePublic", {
    ...Result.PlanOutcome.fields,
    from: Schema.String,
    to: Schema.String,
  }),
  /** Where a retry lands after a success: done, not a failure. */
  Schema.TaggedStruct("AlreadyPublic", { path: Schema.String }),
]).pipe(Schema.toTaggedUnion("_tag"));
export type MakePublicResult = typeof MakePublicResult.Type;

const text: Output.Text<MakePublicResult> = MakePublicResult.match({
  AlreadyPublic: ({ path }) => ({
    stdout: [
      Message.msg`${Message.tag("Already public", "info")} ${Message.path(path)}; nothing to change`,
    ],
    stderr: [],
  }),
  MadePublic: (result) =>
    result.dryRun
      ? { stdout: Output.dryRunLines(result.changes), stderr: [] }
      : {
          stdout: [
            Message.msg`${Message.tag("Made public", "success")} ${Message.code(result.from)} is now ${Message.code(result.to)}`,
          ],
          stderr: Output.installHint(result),
        },
});

export const makePublic = Command.make(
  "make-public",
  {
    name: Options.nameArgument,
    npmScope: Options.npmScopeFlag,
    dryRun: Options.dryRunFlag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const workspace = yield* Workspace.Workspace;
      const usage = ({ needsScope }: { readonly needsScope: boolean }) =>
        Options.invocation("make-public", [
          Option.getOrElse(options.name, () => "<name>"),
          Options.scopeFlag({ provided: options.npmScope, needsScope }),
          ...Options.applyFlags(options),
        ]);
      const name = yield* Model.decodePackageName(
        yield* Prompt.resolveChoice({
          provided: options.name,
          flag: "<name>",
          message: "Which package?",
          choices: workspace.privatePackages,
          what: "private packages in packages/",
          usage: usage({ needsScope: false }),
        }),
      );
      // Plan before asking for a scope, so an unknown or already public package
      // is reported first; ask only when the planner says the repo needs one.
      const given = Option.isSome(options.npmScope)
        ? yield* Model.decodeNpmScope(options.npmScope.value)
        : undefined;
      return yield* workspace.planMakePublic(name, given).pipe(
        Effect.catchTag("ScopeUnset", () =>
          Prompt.resolveScope({
            provided: options.npmScope,
            usage: usage({ needsScope: true }),
          }).pipe(Effect.flatMap((scope) => workspace.planMakePublic(name, scope))),
        ),
        listingAvailable(workspace.privatePackages),
        Effect.flatMap((plan) =>
          applyPlan(plan, options).pipe(
            Effect.map((outcome): MakePublicResult =>
              MakePublicResult.cases.MadePublic.make({ ...outcome, from: plan.from, to: plan.to }),
            ),
          ),
        ),
        Effect.catchTag("AlreadyPublic", ({ dir }) =>
          Effect.succeed<MakePublicResult>(
            MakePublicResult.cases.AlreadyPublic.make({ path: dir }),
          ),
        ),
      );
    }).pipe(Output.command({ name: "pkg make-public", result: MakePublicResult, text })),
).pipe(
  Command.withDescription("Make a private package in packages/ publishable to npm"),
  Options.examples([
    { args: "widget", description: "Publish under the repo's npm scope" },
    {
      args: "widget --npm-scope @acme",
      description: "Publish, setting the repo's scope if it has none",
    },
    { args: "widget --dry-run", description: "Show what would change, and change nothing" },
  ]),
);
