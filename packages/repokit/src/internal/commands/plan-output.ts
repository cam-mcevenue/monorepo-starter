/**
 * How the commands that commit a plan show what they did: the Result's text,
 * and the advice `Output.command` prints after it.
 */
import { Effect, Path, Schema } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Style from "@camocado/clikit/Style";
import * as Plan from "../../Plan.ts";
import * as Repo from "../../Repo.ts";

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

/**
 * A Result that applied a plan: its dry run, or under a real run what `done` says.
 *
 * @internal
 */
export const planText = Effect.fnUntraced(function* (
  result: Draft.Committed,
  done: (show: Show) => ReadonlyArray<string>,
) {
  return result.dryRun ? yield* Draft.outputText(result) : done(yield* show);
});

/** Why the operator runs each tool. */
const purpose: Record<Plan.Tool, string> = {
  "vp install": "to relink the repo's packages",
  "vp fmt": "to format what it wrote",
};

const isTool = Schema.is(Plan.Tool);

/**
 * The advice after a plan's Result: the instruction to run what is the
 * operator's to run, when `--no-install` skipped the install. A dry run gives
 * the same instruction the real run would.
 *
 * @internal
 */
export const advice = (result: Pick<Draft.Committed, "userRuns">) =>
  Effect.map(show, (s): ReadonlyArray<string> =>
    result.userRuns.length === 0
      ? []
      : [
          `${s.tag("Next", "info")} run ${inOrder(result.userRuns.map((tool) => (isTool(tool) ? `${s.style.code(tool)} ${purpose[tool]}` : s.style.code(tool))))}`,
        ],
  );
