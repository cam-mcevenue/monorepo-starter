/**
 * How the `pkg` commands show what they did: the Result's shape, its text,
 * and the advice they print on stderr.
 */
import { Console, Effect, Function, Path, Schema } from "effect";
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
  /** `runs` is what ran after the changes, or under `dryRun` what would run. */
  ...Plan.ToolRuns.fields,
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
  /**
   * A status tag that leads a line, such as `[Created]`, in the meaning of
   * what it reports. Only the word is styled.
   */
  readonly tag: (word: string, meaning: Exclude<Style.Meaning, "code" | "label">) => string;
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
      tag: (word, meaning) => `[${style.tag(style[meaning](word))}]`,
    };
  },
);

/** Steps in the order they run, as one phrase: `a, then b`. */
const inOrder = (steps: ReadonlyArray<string>) => steps.join(", then ");

/** Every label is padded to the longest, so the paths line up. */
const LABEL_WIDTH = "remove".length;

const label = (paint: (text: string) => string, word: string) =>
  `${paint(word)}${" ".repeat(LABEL_WIDTH - word.length)}`;

/**
 * The text for a plan's dry run: what would change, one line per change, then
 * one line per tool repokit would run. What would be the operator's to run is
 * an instruction on stderr, not part of the text.
 *
 * @internal
 */
export const dryRunLines = (show: Show, result: Pick<PlanOutcome, "changes" | "runs">) => [
  `${show.tag("Dry run", "caution")} nothing written. Would:`,
  ...result.changes.map(
    Change.Change.match({
      Copy: ({ from, to }) =>
        `  ${label(show.style.addition, "copy")} ${show.path(from)} -> ${show.path(to)}`,
      Create: ({ path }) => `  ${label(show.style.addition, "create")} ${show.path(path)}`,
      Update: ({ path }) => `  ${label(show.style.alteration, "update")} ${show.path(path)}`,
      Remove: ({ path }) => `  ${label(show.style.danger, "remove")} ${show.path(path)}`,
    }),
  ),
  ...result.runs.map((tool) => `  ${label(Function.identity, "run")} ${show.style.code(tool)}`),
];

/**
 * One line per file a plan wrote: `[Created]` or `[Updated]`.
 *
 * @internal
 */
export const wroteLines = (show: Show, changes: ReadonlyArray<Change.Change>) =>
  changes.flatMap(
    Change.Change.match({
      Copy: () => [],
      Create: ({ path }) => [`${show.tag("Created", "addition")} ${show.path(path)}`],
      Update: ({ path }) => [`${show.tag("Updated", "alteration")} ${show.path(path)}`],
      Remove: () => [],
    }),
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
const purpose: Record<Plan.Tool, string> = {
  "vp install": "to relink the repo's packages",
  "vp fmt": "to format what it wrote",
};

/**
 * The instruction to run what is the operator's to run, when `--no-install`
 * skipped the install: the `userRuns` of the Result, in order. A dry run gives
 * the same instruction the real run would.
 *
 * @internal
 */
export const adviseUserRuns = (userRuns: ReadonlyArray<Plan.Tool>) =>
  advise(
    (s) =>
      `${s.tag("Next", "info")} run ${inOrder(userRuns.map((tool) => `${s.style.code(tool)} ${purpose[tool]}`))}`,
  );
