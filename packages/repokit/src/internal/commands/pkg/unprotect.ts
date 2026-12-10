import { Effect, Schema } from "effect";
import { Command } from "effect/cli";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../../../Repo.ts";
import * as Apply from "../apply.ts";
import * as Choices from "../choices.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";
import { ProtectionOutcome, protectionText } from "./protect.ts";

/** @internal */
export const UnprotectResult = Schema.Union([
  Schema.TaggedStruct("Unprotected", ProtectionOutcome.fields),
  /** Declined at the confirmation prompt: nothing was unprotected. */
  Schema.TaggedStruct("Aborted", { names: Schema.Array(Schema.String) }),
]).pipe(Schema.toTaggedUnion("_tag"));
/** @internal */
export type UnprotectResult = typeof UnprotectResult.Type;

const text = UnprotectResult.match({
  Unprotected: (result) =>
    protectionText(result, {
      verb: "unprotect",
      done: "Unprotected",
      unchanged: "isn't protected",
    }),
  Aborted: () =>
    Effect.map(PlanOutput.show, (show) => [
      `${show.tag("Aborted", "caution")} nothing unprotected`,
    ]),
});

const advice = UnprotectResult.match({
  Unprotected: PlanOutput.advice,
  Aborted: () => Effect.succeed([]),
});

/** `a`, `a and b`, `a, b and c`. */
const listed = (names: ReadonlyArray<string>) =>
  names.length <= 1
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1] ?? ""}`;

/** @internal */
export const unprotect = Command.make(
  "unprotect",
  { names: Options.namesArgument, yes: Options.yesFlag, dryRun: Options.dryRunFlag },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const names = yield* Choices.choosePackages({
        provided: options.names,
        flag: "<name>",
        message: "Which packages should pkg rm no longer refuse?",
        choices: repo.protectedPackages,
        what: "protected packages",
      });
      // Planned before asking, so nothing to change never asks.
      const plan = yield* repo.planUnprotect(names);
      if (plan.changed.length > 0) {
        const message = `Unprotect ${listed(plan.changed)}?`;
        if (!(yield* Options.confirmed({ ...options, message }))) {
          return UnprotectResult.cases.Aborted.make({ names: plan.changed });
        }
      }
      const outcome = yield* Apply.applyPlan(plan, { dryRun: options.dryRun, install: false });
      return UnprotectResult.cases.Unprotected.make({
        ...outcome,
        changed: plan.changed,
        unchanged: plan.unchanged,
      });
    }).pipe(Output.command({ result: UnprotectResult, text, advice })),
).pipe(
  Command.withDescription(
    "Let pkg rm delete protected packages again, even an entry no package has",
  ),
  Options.examples([
    { args: "@repo/kit", description: "Unprotect it, after confirming" },
    { args: "@repo/kit --yes", description: "Without the confirmation prompt" },
    { args: "@repo/gone", description: "Remove an entry no package is named, as sync reports" },
    { args: "@repo/kit --dry-run", description: "Show what would change" },
  ]),
);
