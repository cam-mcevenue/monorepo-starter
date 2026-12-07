import { Schema } from "effect";
import * as Message from "../../../../clikit/Message.ts";
import * as Change from "../../../../repo/internal/change.ts";
import type * as Output from "../../../../clikit/Output.ts";

/** How the `pkg` commands that apply a plan report it: the result's shape, and its text. */

/** What every command that applies a plan reports. */
export const PlanOutcome = Schema.Struct({
  dryRun: Schema.Boolean,
  changes: Schema.Array(Change.Change),
  /** Whether `vp install` ran afterwards. */
  installed: Schema.Boolean,
});
export interface PlanOutcome extends Schema.Schema.Type<typeof PlanOutcome> {}

/** The text for a plan's dry run: what would change, one line per change. */
export const dryRunLines = (changes: ReadonlyArray<Change.Change>) => [
  Message.msg`${Message.tag("Dry run", "caution")} nothing written. Would:`,
  ...changes.map(
    Change.Change.match({
      Copy: ({ from, to }) => Message.msg`  copy   ${Message.path(from)} -> ${Message.path(to)}`,
      Remove: ({ path }) =>
        Message.msg`  ${Message.styled("remove", "danger")} ${Message.path(path)}`,
      Write: ({ path }) => Message.msg`  write  ${Message.path(path)}`,
    }),
  ),
];

/** One `[Wrote]` line per file a plan wrote. */
export const wroteLines = (changes: ReadonlyArray<Change.Change>) =>
  changes.flatMap((change) =>
    change._tag === "Write"
      ? [Message.msg`${Message.tag("Wrote", "success")} ${Message.path(change.path)}`]
      : [],
  );

/** A result that applied a plan: its dry run, or under a real run what `done` says. */
export const planText = (
  result: { readonly dryRun: boolean; readonly changes: ReadonlyArray<Change.Change> },
  done: () => Output.Lines,
): Output.Lines => (result.dryRun ? { stdout: dryRunLines(result.changes), stderr: [] } : done());

/** Commands that relink after applying: what is left to do when `--no-install` skipped it. */
export const installHint = (outcome: PlanOutcome): ReadonlyArray<Message.Message> =>
  outcome.installed
    ? []
    : [
        Message.msg`${Message.tag("Next", "info")} run ${Message.code("vp install")} to relink the repo's packages`,
      ];
