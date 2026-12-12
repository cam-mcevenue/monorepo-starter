/**
 * Printing a Draft's Result, `Draft.Committed`: the lines `Output.command`
 * prints for it, and the advice after it.
 *
 * @since 1.0.0
 */
import { Effect, Function, Path } from "effect";
import * as Change from "./Change.ts";
import * as CliKit from "./CliKit.ts";
import type * as Draft from "./Draft.ts";
import * as Style from "./Style.ts";

const LABEL_WIDTH = "remove".length;

const show = Effect.gen(function* () {
  const style = yield* Style.Style;
  const root = yield* CliKit.Root;
  const path = yield* Path.Path;
  return {
    style,
    path: (absolute: string) => style.code(path.relative(root, absolute)),
    tag: (word: string, paint: (text: string) => string) => `[${style.tag(paint(word))}]`,
    label: (word: string, paint: (text: string) => string) =>
      `${paint(word)}${" ".repeat(LABEL_WIDTH - word.length)}`,
  };
});

/**
 * A Draft's Result as text, paths relative to `CliKit.Root`. A dry run lists
 * what it would change and the actions it would run; a real run has a
 * `[Created]`, `[Updated]` or `[Removed]` line per change.
 *
 * **Example** (Printing a commit)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Draft, DraftOutput, Output } from "@camocado/clikit"
 *
 * const handler = Effect.flatMap(Draft.Draft, (draft) => draft.commit).pipe(
 *   Output.command({
 *     result: Draft.Committed,
 *     text: DraftOutput.text,
 *     advice: DraftOutput.advice
 *   })
 * )
 * ```
 *
 * @category formatting
 * @since 1.0.0
 */
export const text = (result: Draft.Committed) =>
  Effect.map(show, (s): ReadonlyArray<string> =>
    result.dryRun
      ? [
          `${s.tag("Dry run", s.style.caution)} nothing written. Would:`,
          ...result.changes.map(
            Change.Change.match({
              Copy: ({ from, to }) =>
                `  ${s.label("copy", s.style.addition)} ${s.path(from)} -> ${s.path(to)}`,
              Create: ({ path }) => `  ${s.label("create", s.style.addition)} ${s.path(path)}`,
              Update: ({ path }) => `  ${s.label("update", s.style.alteration)} ${s.path(path)}`,
              Remove: ({ path }) => `  ${s.label("remove", s.style.danger)} ${s.path(path)}`,
            }),
          ),
          ...result.runs.map(
            (label) => `  ${s.label("run", Function.identity)} ${s.style.code(label)}`,
          ),
        ]
      : result.changes.flatMap(
          Change.Change.match({
            Copy: () => [],
            Create: ({ path }) => [`${s.tag("Created", s.style.addition)} ${s.path(path)}`],
            Update: ({ path }) => [`${s.tag("Updated", s.style.alteration)} ${s.path(path)}`],
            Remove: ({ path }) => [`${s.tag("Removed", s.style.danger)} ${s.path(path)}`],
          }),
        ),
  );

/**
 * The advice after a Draft's Result: the after-commit actions left for the
 * user, in order, as one instruction, the same under a dry run.
 *
 * @category formatting
 * @since 1.0.0
 */
export const advice = (result: Pick<Draft.Committed, "userRuns">) =>
  Effect.map(show, (s): ReadonlyArray<string> =>
    result.userRuns.length === 0
      ? []
      : [
          `${s.tag("Next", s.style.info)} run ${result.userRuns
            .map((label) => s.style.code(label))
            .join(", then ")}`,
        ],
  );
