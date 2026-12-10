import { Effect, Schema } from "effect";
import { Command } from "effect/cli";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../../../Repo.ts";
import * as Apply from "../apply.ts";
import * as Choices from "../choices.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";

/**
 * What a `pkg protect` or `pkg unprotect` that went ahead reports: the names
 * it changed, and those already as asked.
 *
 * @internal
 */
export const ProtectionOutcome = Schema.Struct({
  ...PlanOutput.PlanOutcome.fields,
  /** The names added to, or removed from, `protectedPackages`, sorted. */
  changed: Schema.Array(Schema.String),
  /** The names that were already protected, or already not, sorted. */
  unchanged: Schema.Array(Schema.String),
});
/** @internal */
export interface ProtectionOutcome extends Schema.Schema.Type<typeof ProtectionOutcome> {}

/**
 * A protection Result as text: the dry run or a line per name changed, then a
 * line per name already as asked.
 *
 * @internal
 */
export const protectionText = (
  result: ProtectionOutcome,
  words: { readonly changed: string; readonly unchanged: string },
) =>
  Effect.map(PlanOutput.show, (show) => [
    ...(result.dryRun
      ? result.changes.length === 0
        ? []
        : PlanOutput.dryRunLines(show, result)
      : result.changed.map(
          (name) => `${show.tag(words.changed, "alteration")} ${show.style.code(name)}`,
        )),
    ...result.unchanged.map(
      (name) => `${show.tag("Unchanged", "info")} ${show.style.code(name)} ${words.unchanged}`,
    ),
  ]);

/** @internal */
export const protect = Command.make(
  "protect",
  { names: Options.namesArgument, dryRun: Options.dryRunFlag },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const names = yield* Choices.choosePackages({
        provided: options.names,
        flag: "<name>",
        message: "Which packages should pkg rm refuse?",
        choices: repo.protectablePackages,
        what: "unprotected packages in packages/",
      });
      const plan = yield* repo.planProtect(names);
      const outcome = yield* Apply.applyPlan(plan, { dryRun: options.dryRun, install: false });
      return { ...outcome, changed: plan.changed, unchanged: plan.unchanged };
    }).pipe(
      Output.command({
        result: ProtectionOutcome,
        text: (result) =>
          protectionText(result, { changed: "Protected", unchanged: "is already protected" }),
        advice: PlanOutput.advice,
      }),
    ),
).pipe(
  Command.withDescription("Protect packages in packages/ from pkg rm, by package.json name"),
  Options.examples([
    { args: "@repo/core @repo/kit", description: "Protect both" },
    { args: "", description: "Pick the packages to protect" },
    { args: "@repo/core --dry-run", description: "Show what would change, and change nothing" },
  ]),
);
