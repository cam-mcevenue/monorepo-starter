import { Effect, Option, Schema } from "effect";
import { Command } from "effect/cli";
import * as Model from "../../../Model.ts";
import * as Repo from "../../../Repo.ts";
import * as Output from "@camocado/clikit/Output";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Questions from "./questions.ts";
import * as PlanOutput from "../plan-output.ts";
import { draftFailed } from "../../file-system.ts";
import * as Choices from "../choices.ts";
import * as Options from "../options.ts";

/** @internal */
export const MakePublicResult = Schema.Union([
  Schema.TaggedStruct("MadePublic", {
    ...Draft.Committed.fields,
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
    dryRun: DryRun.flag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const draft = yield* Draft.Draft;
      const name = yield* Choices.choosePackage({
        provided: options.name,
        param: Options.nameArgument,
        message: "Which package?",
        choices: repo.privatePackages,
        what: "private packages in packages/",
      });
      // Plan before asking for a scope, so an unknown or already public package
      // is reported first; ask only when the planner says the repo needs one.
      const given = Option.isSome(options.publicScope)
        ? yield* Model.decodeScope(options.publicScope.value)
        : undefined;
      const { install } = options;
      return yield* repo.planMakePublic({ name, scope: given, install }).pipe(
        Effect.catchTag("ScopeUnset", () =>
          Questions.resolvePublicScope({ provided: options.publicScope }).pipe(
            Effect.flatMap((scope) => repo.planMakePublic({ name, scope, install })),
          ),
        ),
        Choices.listingAvailable(repo.privatePackages),
        Effect.matchEffect({
          onSuccess: (plan) =>
            Effect.map(draft.commit, (outcome): MakePublicResult =>
              MakePublicResult.cases.MadePublic.make({ ...outcome, ...plan }),
            ),
          onFailure: (error) =>
            error._tag === "RefusedAlreadyPublic"
              ? Effect.succeed<MakePublicResult>(
                  MakePublicResult.cases.AlreadyPublic.make({ path: error.dir }),
                )
              : Effect.fail(error),
        }),
      );
    }).pipe(draftFailed, Output.command({ result: MakePublicResult, text, advice })),
).pipe(
  DryRun.provide,
  Command.withDescription("Make a private package in packages/ publishable to npm"),
  Options.examples([
    { args: "@repo/widget", description: "Publish under the repo's public scope" },
    {
      args: "@repo/widget --public-scope @acme",
      description: "Publish, setting the repo's scope if it has none",
    },
    { args: "@repo/widget --dry-run", description: "Show what would change, and change nothing" },
  ]),
);
