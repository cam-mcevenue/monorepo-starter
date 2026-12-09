import { Effect, Schema } from "effect";
import { Command } from "effect/cli";
import * as Interaction from "@camocado/clikit/Interaction";
import * as Output from "@camocado/clikit/Output";
import * as Plan from "../../../Plan.ts";
import * as Repo from "../../../Repo.ts";
import * as RepoError from "../../../RepoError.ts";
import { applyPlan } from "../apply.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";
import * as Arguments from "./arguments.ts";

const Visibility = Schema.Literals(["public", "private"]);

/** @internal */
export const DepAddResult = Schema.Struct({
  ...PlanOutput.PlanOutcome.fields,
  /** The package whose manifest changes. */
  target: Plan.PackageTarget,
  targetVisibility: Visibility,
  /** The dependency's name. */
  dependency: Schema.String,
  dependencyVisibility: Visibility,
  /** The field asked for. */
  field: Plan.DependencyField,
  /** What changed in the target's manifest. */
  change: Plan.DependencyChange,
});
/** @internal */
export interface DepAddResult extends Schema.Schema.Type<typeof DepAddResult> {}

const text = (result: DepAddResult) =>
  Effect.flatMap(PlanOutput.show, (show) => {
    const { target, dependency, field } = result;
    const dep = show.style.code(dependency);
    const of = `of ${show.style.code(target.packageName)}`;
    return Plan.DependencyChange.match(result.change, {
      Unchanged: () =>
        Effect.succeed([
          `${show.tag("Unchanged", "info")} ${show.style.code(target.packageName)} already has ${dep} in ${field}`,
        ]),
      Added: () =>
        PlanOutput.planText(result, () => [
          `${show.tag("Added", "addition")} ${dep} to ${field} ${of}`,
        ]),
      Moved: ({ from }) =>
        PlanOutput.planText(result, () => [
          `${show.tag("Moved", "alteration")} ${dep} to ${field} ${of}, from ${from.join(" and ")}`,
        ]),
      Removed: () => PlanOutput.planText(result, () => []),
    });
  });

/** What is left to run, then, for a private package a public one now lists, where it may be imported. */
const advice = Effect.fnUntraced(function* (result: DepAddResult) {
  const show = yield* PlanOutput.show;
  const privateInPublic =
    !result.dryRun &&
    result.change._tag !== "Unchanged" &&
    result.targetVisibility === "public" &&
    result.dependencyVisibility === "private";
  const note = privateInPublic
    ? [
        `${show.tag("Note", "caution")} ${show.style.code(result.dependency)} is private: import it only from tests; public code that imports it fails once installed from npm`,
      ]
    : [];
  return [...(yield* PlanOutput.advice(result)), ...note];
});

/** The field `--dev` and `--peer` choose, refusing both. */
const fieldOf = (options: { readonly dev: boolean; readonly peer: boolean }) => {
  if (options.dev && options.peer) {
    return Effect.fail(new RepoError.ConflictingFlags({ flags: ["--dev", "--peer"] }));
  }
  const field: Plan.AddableField = options.dev
    ? "devDependencies"
    : options.peer
      ? "peerDependencies"
      : "dependencies";
  return Effect.succeed(field);
};

/** @internal */
export const add = Command.make(
  "add",
  {
    target: Arguments.targetArgument,
    dependency: Arguments.dependencyArgument,
    dev: Arguments.devFlag,
    peer: Arguments.peerFlag,
    dryRun: Options.dryRunFlag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const field = yield* fieldOf(options);
      const repo = yield* Repo.Repo;
      const target = yield* Interaction.orChoose({
        provided: options.target,
        flag: "<target>",
        message: "Which package gains the dependency?",
        choices: repo.dependencyTargets,
        what: "packages in apps/ or packages/",
      });
      const dependency = yield* Interaction.orChoose({
        provided: options.dependency,
        flag: "<dependency>",
        message: `Which package does ${target} depend on?`,
        choices: repo.addableDependencies({ target, field }),
        what: `packages in packages/ that ${target} doesn't list in ${field}`,
      });
      const plan = yield* repo.planAddDependency({ target, dependency, field });
      // Nothing to do is no commit, so a retry never relinks or formats.
      const outcome =
        plan.change._tag === "Unchanged"
          ? { dryRun: options.dryRun, changes: [], runs: [], userRuns: [] }
          : yield* applyPlan(plan, options);
      return {
        ...outcome,
        target: plan.target,
        targetVisibility: plan.targetVisibility,
        dependency: plan.dependency,
        dependencyVisibility: plan.dependencyVisibility,
        field,
        change: plan.change,
      } satisfies DepAddResult;
    }).pipe(Output.command({ result: DepAddResult, text, advice })),
).pipe(
  Command.withDescription(
    "List a package in packages/ as a Repo dependency of a package in apps/ or packages/",
  ),
  Options.examples([
    { args: "@repo/app @repo/core", description: "Depend on it at run time, and build against it" },
    { args: "@acme/widget @repo/fixtures --dev", description: "Depend on it in tests only" },
    { args: "@acme/widget @acme/core --dry-run", description: "Show what would change" },
  ]),
);
