import { Console, Effect, Path, Predicate, Schema } from "effect";
import { CliError } from "effect/cli";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Style from "@camocado/clikit/Style";
import * as Change from "../../../Change.ts";
import * as Repo from "../../../Repo.ts";

/**
 * How the `pkg` commands show what they did: the Result's shape, its text,
 * the advice they print on stderr, and the paths in their errors.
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
  /** An absolute path, relative to the Repo root, styled as `code`. */
  readonly path: (absolute: string) => string;
  /** A status tag that leads a line, such as `[Created]`. Only the word is styled. */
  readonly tag: (word: string, meaning: "success" | "caution" | "info") => string;
}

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
export const advise = Effect.fnUntraced(function* (line: (show: Show) => string) {
  yield* Console.error(line(yield* show));
});

/** What is left to do when `--no-install` skipped relinking. */
export const adviseInstall = advise(
  (s) => `${s.tag("Next", "info")} run ${s.style.code("vp install")} to relink the repo's packages`,
);

/**
 * `error` itself, with its tag, fields and exit code, and another
 * `userMessage`: an object whose prototype is the error, so only the text
 * Effect prints changes.
 */
const withUserMessage = <E extends object>(error: E, userMessage: string): E =>
  Object.create(error, { [CliError.userMessage]: { value: userMessage } });

/**
 * A command's failures with the paths in their message relative to the Repo
 * root, as its Result text shows them. Errors keep absolute paths in their
 * fields, and the root is stripped once here, from the text Effect prints,
 * so a path outside the Repo stays absolute. CliKit's own errors are left as
 * they are: their message is a command to run, with the arguments as given.
 */
export const errorPathsFromRoot = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.catch(
    self,
    Effect.fnUntraced(function* (error: E) {
      const userMessage =
        Predicate.isObject(error) && !CliKitError.isCliKitError(error)
          ? CliError.getUserMessage(error)
          : undefined;
      if (!Predicate.isObject(error) || userMessage === undefined) {
        return yield* Effect.fail(error);
      }
      const { root } = yield* Repo.Repo;
      const path = yield* Path.Path;
      return yield* Effect.fail(
        withUserMessage(error, userMessage.replaceAll(`${root}${path.sep}`, "")),
      );
    }),
  );
