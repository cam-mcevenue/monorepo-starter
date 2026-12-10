import { Effect, Schema } from "effect";
import { Command } from "effect/cli";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../../../Repo.ts";
import * as RepoError from "../../../RepoError.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";

/** @internal */
export const DocsCheckResult = Schema.Struct({
  /** How many examples were checked, in every package. */
  checked: Schema.Finite,
  /** Each package whose `src/` has examples, with how many. */
  packages: Schema.Array(
    Schema.Struct({
      packageName: Schema.String,
      packagePath: Schema.String,
      examples: Schema.Finite,
    }),
  ),
});
/** @internal */
export interface DocsCheckResult extends Schema.Schema.Type<typeof DocsCheckResult> {}

const text = (result: DocsCheckResult) =>
  Effect.map(PlanOutput.show, (show) =>
    result.packages.map(
      ({ packageName, examples }) =>
        `${show.tag("Checked", "info")} ${examples} example${examples === 1 ? "" : "s"} in ${show.style.code(packageName)}`,
    ),
  );

/** @internal */
export const check = Command.make("check", {}, () =>
  Effect.gen(function* () {
    const repo = yield* Repo.Repo;
    const { packages, failures } = yield* repo.checkExamples;
    const checked = packages.reduce((sum, one) => sum + one.examples, 0);
    if (failures.length > 0) {
      return yield* new RepoError.ExamplesFail({ failures, checked });
    }
    return { checked, packages } satisfies DocsCheckResult;
  }).pipe(Output.command({ result: DocsCheckResult, text })),
).pipe(
  Command.withDescription(
    "Typecheck every ts example in a doc comment, each in its own package; writes nothing that stays",
  ),
  Options.examples([
    { args: "", description: "Exit 1 listing each example that doesn't typecheck (CI)" },
  ]),
);
