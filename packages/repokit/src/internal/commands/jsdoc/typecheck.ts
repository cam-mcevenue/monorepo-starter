import { Effect, Schema } from "effect";
import { Argument, Command } from "effect/cli";
import * as Check from "@camocado/clikit/Check";
import * as Findings from "@camocado/clikit/Findings";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../../../Repo.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";

/** @internal */
export const JsdocTypecheckResult = Schema.Struct({
  /** How many examples were checked, in every package. */
  checked: Schema.Int,
  /** Each package whose `src/` has examples, with how many. */
  packages: Schema.Array(Repo.PackageExamples),
});
/** @internal */
export interface JsdocTypecheckResult extends Schema.Schema.Type<typeof JsdocTypecheckResult> {}

const text = (result: JsdocTypecheckResult) =>
  Effect.map(PlanOutput.show, (show) =>
    result.packages.map(
      ({ packageName, examples }) =>
        `${show.tag("Checked", "info")} ${examples} example${examples === 1 ? "" : "s"} in ${show.style.code(packageName)}`,
    ),
  );

/** The compiler `jsdoc typecheck` runs when it is given none. */
const DEFAULT_COMPILER = "tsc";

/** @internal */
export const typecheck = Command.make(
  "typecheck",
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
      const findings = yield* Findings.Findings;
      const [first = DEFAULT_COMPILER, ...rest] = options.compiler;
      const { packages, failures } = yield* repo.checkExamples({ compiler: [first, ...rest] });
      yield* Effect.forEach(
        failures,
        ({ path, line, column, code, message }) =>
          findings.report({ location: `${path}:${line}:${column}`, problem: `${code} ${message}` }),
        { discard: true },
      );
      const checked = packages.reduce((sum, one) => sum + one.examples, 0);
      return { checked, packages } satisfies JsdocTypecheckResult;
    }).pipe(Check.failOnFindings, Output.command({ result: JsdocTypecheckResult, text })),
).pipe(
  Command.withDescription(
    "Typecheck the ts examples in JSDoc comments, each in its own package; writes nothing that stays",
  ),
  Options.examples([
    { args: "", description: "Typecheck the examples with tsc; exit 1 listing each error in them" },
    { args: "-- effect-tsgo tsrs", description: "With another tsc-compatible compiler" },
  ]),
);
