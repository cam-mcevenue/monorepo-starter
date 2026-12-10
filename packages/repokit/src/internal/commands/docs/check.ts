import { Effect, Schema } from "effect";
import { Argument, Command } from "effect/cli";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../../../Repo.ts";
import * as RepoError from "../../../RepoError.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";

/** @internal */
export const DocsCheckResult = Schema.Struct({
  /** How many examples were checked, in every package. */
  checked: Schema.Int,
  /** Each package whose `src/` has examples, with how many. */
  packages: Schema.Array(Repo.PackageExamples),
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

/** The compiler `docs check` runs when it is given none. */
const DEFAULT_COMPILER = "tsc";

/** @internal */
export const check = Command.make(
  "check",
  {
    compiler: Argument.String("compiler").pipe(
      Argument.withDescription(
        `The Repo's tsc-compatible compiler and its arguments, after --, such as -- effect-tsgo tsrs (default: ${DEFAULT_COMPILER})`,
      ),
      Argument.variadic(),
    ),
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const [first = DEFAULT_COMPILER, ...rest] = options.compiler;
      const { packages, failures } = yield* repo.checkExamples({ compiler: [first, ...rest] });
      const checked = packages.reduce((sum, one) => sum + one.examples, 0);
      if (failures.length > 0) {
        return yield* new RepoError.ExamplesDontTypecheck({ failures, checked });
      }
      return { checked, packages } satisfies DocsCheckResult;
    }).pipe(Output.command({ result: DocsCheckResult, text })),
).pipe(
  Command.withDescription(
    "Typecheck every ts example in a doc comment, each in its own package; writes nothing that stays",
  ),
  Options.examples([
    { args: "", description: "Typecheck with tsc; exit 1 listing each example that doesn't" },
    { args: "-- effect-tsgo tsrs", description: "With another tsc-compatible compiler" },
  ]),
);
