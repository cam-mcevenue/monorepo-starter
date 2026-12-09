import { Console, Effect, Path, Schema } from "effect";
import * as Style from "@camocado/clikit/Style";
import * as Change from "../../../Change.ts";
import * as Repo from "../../../Repo.ts";

/**
 * How the `pkg` commands show what they did: the Result's shape, its text,
 * and the advice they print on stderr.
 */

/** What every command that applies a plan reports. */
export const PlanOutcome = Schema.Struct({
  dryRun: Schema.Boolean,
  changes: Schema.Array(Change.Change),
  /** Whether `vp install` ran afterwards. */
  installed: Schema.Boolean,
});
export interface PlanOutcome extends Schema.Schema.Type<typeof PlanOutcome> {}

/** How text shows a Result: styled by meaning, with paths relative to the Repo root. */
export interface Show {
  readonly style: Style.Service;
  /** An absolute path, relative to the Repo root, styled as `code` unless it says otherwise. */
  readonly path: (absolute: string, meaning?: Style.Meaning) => string;
  /** A status tag that leads a line, such as `[Created]`. Only the word is styled. */
  readonly tag: (word: string, meaning: "success" | "caution" | "info") => string;
}

/** A status tag that leads a line, such as `[Created]`. Only the word is styled. */
export const tag = (style: Style.Service, word: string, meaning: "success" | "caution" | "info") =>
  `[${style[meaning](word)}]`;

export const show: Effect.Effect<Show, never, Style.Style | Repo.Repo | Path.Path> = Effect.gen(
  function* () {
    const style = yield* Style.Style;
    const { root } = yield* Repo.Repo;
    const path = yield* Path.Path;
    return {
      style,
      path: (absolute, meaning = "code") => style[meaning](path.relative(root, absolute)),
      tag: (word, meaning) => tag(style, word, meaning),
    };
  },
);

/** The text for a plan's dry run: what would change, one line per change. */
export const dryRunLines = (show: Show, changes: ReadonlyArray<Change.Change>) => [
  `${show.tag("Dry run", "caution")} nothing written. Would:`,
  ...changes.map(
    Change.Change.match({
      Copy: ({ from, to }) => `  copy   ${show.path(from)} -> ${show.path(to)}`,
      Remove: ({ path }) => `  ${show.style.danger("remove")} ${show.path(path)}`,
      Write: ({ path }) => `  write  ${show.path(path)}`,
    }),
  ),
];

/** One `[Wrote]` line per file a plan wrote. */
export const wroteLines = (show: Show, changes: ReadonlyArray<Change.Change>) =>
  changes.flatMap((change) =>
    change._tag === "Write" ? [`${show.tag("Wrote", "success")} ${show.path(change.path)}`] : [],
  );

/** A Result that applied a plan: its dry run, or under a real run what `done` says. */
export const planText = (
  result: { readonly dryRun: boolean; readonly changes: ReadonlyArray<Change.Change> },
  done: (show: Show) => ReadonlyArray<string>,
) => Effect.map(show, (s) => (result.dryRun ? dryRunLines(s, result.changes) : done(s)));

/** Advice on stderr, styled by meaning: never part of the Result, in either mode. */
export const advise = Effect.fnUntraced(function* (line: (style: Style.Service) => string) {
  yield* Console.error(line(yield* Style.Style));
});

/** What is left to do when `--no-install` skipped relinking. */
export const adviseInstall = advise(
  (style) =>
    `${tag(style, "Next", "info")} run ${style.code("vp install")} to relink the repo's packages`,
);
