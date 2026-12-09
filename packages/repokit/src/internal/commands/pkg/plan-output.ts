/**
 * How the `pkg` commands show what they did: the Result's shape, its text,
 * and the advice they print on stderr.
 */
import { Console, Effect, Path, Schema } from "effect";
import * as Style from "@camocado/clikit/Style";
import * as Change from "../../../Change.ts";
import * as Plan from "../../../Plan.ts";
import * as Repo from "../../../Repo.ts";

/**
 * What every command that applies a plan reports.
 *
 * @internal
 */
export const PlanOutcome = Schema.Struct({
  dryRun: Schema.Boolean,
  changes: Schema.Array(Change.Change),
  /** The tools run after the changes, in order; under `dryRun`, the ones that would run. */
  runs: Schema.Array(Plan.ToolRun),
  /** The tools left to the operator, in order, because `--no-install` skipped the install. */
  left: Schema.Array(Plan.ToolRun),
});
/** @internal */
export interface PlanOutcome extends Schema.Schema.Type<typeof PlanOutcome> {}

/**
 * How text shows a Result: styled by meaning, with paths relative to the Repo root.
 *
 * @internal
 */
export interface Show {
  /** The run's style. */
  readonly style: Style.Service;
  /** An absolute path, relative to the Repo root, styled as `code`. */
  readonly path: (absolute: string) => string;
  /** A status tag that leads a line, such as `[Created]`. Only the word is styled. */
  readonly tag: (word: string, meaning: "success" | "caution" | "info") => string;
}

/** @internal */
export const show: Effect.Effect<Show, never, Style.Style | Repo.Repo | Path.Path> = Effect.gen(
  function* () {
    const style = yield* Style.Style;
    const { root } = yield* Repo.Repo;
    const path = yield* Path.Path;
    return {
      style,
      path: (absolute) => style.code(path.relative(root, absolute)),
      tag: (word, meaning) => `[${style[meaning](word)}]`,
    };
  },
);

/** The tools in order, as one phrase: `vp install, then vp fmt`. */
const inOrder = (show: Show, tools: ReadonlyArray<Plan.ToolRun>) =>
  tools.map((tool) => show.style.code(tool)).join(", then ");

/**
 * The text for a plan's dry run: what would change, one line per change, then
 * one line per tool that would run, or one line naming the tools it would leave.
 *
 * @internal
 */
export const dryRunLines = (show: Show, result: Pick<PlanOutcome, "changes" | "runs" | "left">) => [
  `${show.tag("Dry run", "caution")} nothing written. Would:`,
  ...result.changes.map(
    Change.Change.match({
      Copy: ({ from, to }) => `  copy   ${show.path(from)} -> ${show.path(to)}`,
      Remove: ({ path }) => `  ${show.style.danger("remove")} ${show.path(path)}`,
      Write: ({ path }) => `  write  ${show.path(path)}`,
    }),
  ),
  ...result.runs.map((tool) => `  run    ${show.style.code(tool)}`),
  ...(result.left.length > 0 ? [`  leave  ${inOrder(show, result.left)}, for you to run`] : []),
];

/**
 * One `[Wrote]` line per file a plan wrote.
 *
 * @internal
 */
export const wroteLines = (show: Show, changes: ReadonlyArray<Change.Change>) =>
  changes.flatMap((change) =>
    change._tag === "Write" ? [`${show.tag("Wrote", "success")} ${show.path(change.path)}`] : [],
  );

/**
 * A Result that applied a plan: its dry run, or under a real run what `done` says.
 *
 * @internal
 */
export const planText = (result: PlanOutcome, done: (show: Show) => ReadonlyArray<string>) =>
  Effect.map(show, (s) => (result.dryRun ? dryRunLines(s, result) : done(s)));

/**
 * Advice on stderr, styled by meaning: never part of the Result, in either mode.
 *
 * @internal
 */
export const advise = Effect.fnUntraced(function* (line: (show: Show) => string) {
  yield* Console.error(line(yield* show));
});

/** Why the operator runs each tool. */
const purpose: Record<Plan.ToolRun, string> = {
  "vp install": "to relink the repo's packages",
  "vp fmt": "to format what it wrote",
};

/**
 * What is left to do when `--no-install` skipped the install, and the tools
 * that need it: the `left` of the Result, in order.
 *
 * @internal
 */
export const adviseLeft = (left: ReadonlyArray<Plan.ToolRun>) =>
  advise(
    (s) =>
      `${s.tag("Next", "info")} run ${left.map((tool) => `${s.style.code(tool)} ${purpose[tool]}`).join(", then ")}`,
  );
