import { Effect, Schema } from "effect";
import { Command } from "effect/cli";
import * as Output from "@camocado/clikit/Output";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Model from "../../../Model.ts";
import * as Manifest from "../../../Manifest.ts";
import * as Plan from "../../../Plan.ts";
import * as Repo from "../../../Repo.ts";
import * as RepoError from "../../../RepoError.ts";
import * as RepoDependencies from "../../repo-dependencies.ts";
import { draftFailed } from "../../file-system.ts";
import * as Choices from "../choices.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";
import * as Arguments from "./arguments.ts";

/** @internal */
export const DepAddResult = Schema.Struct({
  ...Draft.Committed.fields,
  /** The package whose manifest changes. */
  target: Plan.PackageTarget,
  /** Whether the target is published to npm. */
  targetVisibility: Model.Visibility,
  /** The dependency's name. */
  dependency: Schema.String,
  /** Whether the dependency is published to npm. */
  dependencyVisibility: Model.Visibility,
  /** The field asked for. */
  field: Manifest.DependencyField,
  /** What changed in the target's manifest. */
  change: Plan.AddChange,
});
/** @internal */
export interface DepAddResult extends Schema.Schema.Type<typeof DepAddResult> {}

const text = (result: DepAddResult) =>
  Effect.flatMap(PlanOutput.show, (show) => {
    const { target, dependency, field } = result;
    const dep = show.style.code(dependency);
    const of = `of ${show.style.code(target.packageName)}`;
    return Plan.AddChange.match(result.change, {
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
    });
  });

/** What is left to run, then, for a private package a public one lists, where it may be imported. */
const advice = Effect.fnUntraced(function* (result: DepAddResult) {
  const show = yield* PlanOutput.show;
  // A dry run warns as the real run would, so the warning comes before the choice is made.
  const privateInPublic =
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
    dryRun: DryRun.flag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const field = yield* fieldOf(options);
      const repo = yield* Repo.Repo;
      const target = yield* Arguments.chooseTarget({
        provided: options.target,
        message: "Which package gains the dependency?",
      });
      const dependency = yield* Choices.choosePackage({
        provided: options.dependency,
        param: Arguments.dependencyArgument,
        message: `Which package does ${target} depend on?`,
        choices: repo.addableDependencies({ target, field }),
        what: `packages in ${RepoDependencies.SIDES.dependency.where} that ${target} doesn't list in ${field}`,
      });
      const plan = yield* repo.planAddDependency({
        target,
        dependency,
        field,
        install: options.install,
      });
      const outcome = yield* (yield* Draft.Draft).commit;
      return {
        ...outcome,
        target: plan.target,
        targetVisibility: plan.targetVisibility,
        dependency: plan.dependency,
        dependencyVisibility: plan.dependencyVisibility,
        field,
        change: plan.change,
      } satisfies DepAddResult;
    }).pipe(draftFailed, Output.command({ result: DepAddResult, text, advice })),
).pipe(
  DryRun.provide,
  Command.withDescription(
    "List a package in packages/ as a Repo dependency of a package in apps/ or packages/",
  ),
  Options.examples([
    { args: "@repo/app @repo/core", description: "Depend on it at run time, and build against it" },
    { args: "@acme/widget @repo/fixtures --dev", description: "Depend on it in tests only" },
    { args: "@acme/widget @acme/core --dry-run", description: "Show what would change" },
  ]),
);
