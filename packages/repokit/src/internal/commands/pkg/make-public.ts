import { Effect, Option, Schema } from "effect";
import { Command } from "effect/cli";
import * as Model from "../../../Model.ts";
import * as Repo from "../../../Repo.ts";
import * as Output from "@camocado/clikit/Output";
import * as Interaction from "@camocado/clikit/Interaction";
import * as Prompt from "./prompt.ts";
import * as PlanOutput from "../plan-output.ts";
import * as Apply from "../apply.ts";
import * as Choices from "../choices.ts";
import * as Options from "../options.ts";

/** @internal */
export const MakePublicResult = Schema.Union([
  Schema.TaggedStruct("MadePublic", {
    ...PlanOutput.PlanOutcome.fields,
    from: Schema.String,
    to: Schema.String,
  }),
  /** Where a retry lands after a success: the planner refused, but nothing is left to do. */
  Schema.TaggedStruct("AlreadyPublic", { path: Schema.String }),
]).pipe(Schema.toTaggedUnion("_tag"));
/** @internal */
export type MakePublicResult = typeof MakePublicResult.Type;

const text = MakePublicResult.match({
  AlreadyPublic: ({ path }) =>
    Effect.map(PlanOutput.show, (show) => [
      `${show.tag("Already public", "caution")} ${show.path(path)}; nothing to change`,
    ]),
  MadePublic: (result) =>
    PlanOutput.planText(result, (show) => [
      `${show.tag("Made public", "alteration")} ${show.style.code(result.from)} is now ${show.style.code(result.to)}`,
    ]),
});

const advice = MakePublicResult.match({
  AlreadyPublic: () => Effect.succeed([]),
  MadePublic: PlanOutput.advice,
});

/** @internal */
export const makePublic = Command.make(
  "make-public",
  {
    name: Options.nameArgument,
    publicScope: Options.publicScopeFlag,
    dryRun: Options.dryRunFlag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const name = (yield* Interaction.orChoose({
        provided: options.name,
        flag: "<name>",
        message: "Which package?",
        choices: Choices.asChoices(repo.privatePackages),
        what: "private packages in packages/",
      })).trim();
      // Plan before asking for a scope, so an unknown or already public package
      // is reported first; ask only when the planner says the repo needs one.
      const given = Option.isSome(options.publicScope)
        ? yield* Model.decodeScope(options.publicScope.value)
        : undefined;
      return yield* repo.planMakePublic({ name, scope: given }).pipe(
        Effect.catchTag("ScopeUnset", () =>
          Prompt.resolvePublicScope(options.publicScope).pipe(
            Effect.flatMap((scope) => repo.planMakePublic({ name, scope })),
          ),
        ),
        Choices.listingAvailable(repo.privatePackages),
        Effect.flatMap((plan) =>
          Apply.applyPlan(plan, options).pipe(
            Effect.map((outcome): MakePublicResult =>
              MakePublicResult.cases.MadePublic.make({ ...outcome, from: plan.from, to: plan.to }),
            ),
          ),
        ),
        Effect.catchTag("RefusedAlreadyPublic", ({ dir }) =>
          Effect.succeed<MakePublicResult>(
            MakePublicResult.cases.AlreadyPublic.make({ path: dir }),
          ),
        ),
      );
    }).pipe(Output.command({ result: MakePublicResult, text, advice })),
).pipe(
  Command.withDescription("Make a private package in packages/ publishable to npm"),
  Options.examples([
    { args: "widget", description: "Publish under the repo's public scope" },
    {
      args: "widget --public-scope @acme",
      description: "Publish, setting the repo's scope if it has none",
    },
    { args: "widget --dry-run", description: "Show what would change, and change nothing" },
  ]),
);
