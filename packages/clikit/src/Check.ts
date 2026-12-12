/**
 * A command that checks: it changes nothing and fails listing what it found,
 * unless `--fix` has it fix what it can.
 *
 * The command holds its fixes in the Draft, reports what needs a decision to
 * `Findings`, and commits. `provide` makes that a dry run without `--fix`, and
 * `failOnFindings` turns what was found into the failure, so the handler is
 * the same for both and never reads the flag.
 *
 * @since 1.0.0
 */
import { Effect, Option, Stdio } from "effect";
import { Command, Flag, Param } from "effect/cli";
import * as Ask from "./Ask.ts";
import * as Change from "./Change.ts";
import * as CliKit from "./CliKit.ts";
import * as CliKitError from "./CliKitError.ts";
import type * as Draft from "./Draft.ts";
import { DryRun } from "./DryRun.ts";
import * as Findings from "./Findings.ts";
import * as Arguments from "./internal/arguments.ts";
import * as BuiltIns from "./internal/built-ins.ts";
import * as CommandToRun from "./internal/command-to-run.ts";

const FIX = "fix";

/**
 * What a check's Result may be: one that reports file changes as the Draft's
 * does, or one with neither field, from a command that changes no files.
 * `object &` is there because TypeScript refuses a Result that shares no field
 * with a type whose fields are all optional.
 */
type Checked =
  | Pick<Draft.Committed, "dryRun" | "changes">
  | (object & { readonly dryRun?: never; readonly changes?: never });

/**
 * The `--fix` flag to declare as `fix` in a checking command's config.
 *
 * @category constants
 * @since 1.0.0
 */
export const flag = Flag.Boolean(FIX).pipe(
  Flag.withDescription("Fix what can be fixed, then fail only on what needs a decision"),
  Flag.withDefault(false),
  Param.annotate(CommandToRun.ReplaceWhenAsked, true),
);

/**
 * Provides `DryRun` to the command handler from its parsed `fix` flag: a
 * check is a dry run unless it was given `--fix`.
 *
 * @category combinators
 * @since 1.0.0
 */
export const provide = <
  Name extends string,
  Input extends { readonly fix: boolean },
  ContextInput,
  E,
  R,
>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
) => Command.provideSync(command, DryRun, (input) => !input.fix);

/** A change a dry run held, as the Finding `--fix` fixes. */
const fixable = Change.Change.match({
  Copy: ({ to }): Findings.Finding => ({ location: to, problem: "missing", fixable: true }),
  Create: ({ path }): Findings.Finding => ({ location: path, problem: "missing", fixable: true }),
  Update: ({ path }): Findings.Finding => ({
    location: path,
    problem: "out of date",
    fixable: true,
  }),
  Remove: ({ path }): Findings.Finding => ({
    location: path,
    problem: "shouldn't be there",
    fixable: true,
  }),
});

/** The command being run, by its path, and the one to run to fix what it found. */
const commands = Effect.gen(function* () {
  const run = {
    invocation: yield* CliKit.Invocation,
    root: yield* Ask.CommandTree,
    builtIns: BuiltIns.flags,
    args: yield* (yield* Stdio.Stdio).args,
  };
  const reading = yield* Arguments.read(run);
  const toFix = yield* CommandToRun.toRun({ ...run, asked: { name: FIX, kind: Param.flagKind } });
  return {
    command: Option.match(reading, {
      onNone: () => run.root.name,
      onSome: ({ commandPath }) => commandPath.join(" "),
    }),
    toFix,
  };
});

/**
 * Fails a checking command's handler when it found anything, and otherwise
 * passes its Result on.
 *
 * **Details**
 *
 * Without `--fix`, each change the handler's Result reports is a fixable
 * Finding, listed ahead of those reported to `Findings`. With it, those changes
 * are made, and only what was reported is left. It fails with
 * `CliKitError.CheckFailed`.
 *
 * A command that changes no files returns a Result without `dryRun` and
 * `changes`, and needs neither `flag` nor `provide`: only what it reported to
 * `Findings` fails it.
 *
 * It provides `Findings`, so it goes on the handler ahead of `Output.command`.
 * A command that finds something fixable and doesn't declare `flag` is a
 * defect: nothing could fix it.
 *
 * **Example** (A check that can fix what it finds)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Command } from "effect/cli"
 * import { Check, Draft, Findings, Output } from "@camocado/clikit"
 *
 * const check = Command.make("check", { fix: Check.flag }, () =>
 *   Effect.gen(function* () {
 *     const draft = yield* Draft.Draft
 *     const findings = yield* Findings.Findings
 *     yield* draft.writeFileString("/repo/generated.txt", "derived")
 *     yield* findings.report({ location: "/repo/owners.txt", problem: "has no owner; name one" })
 *     return yield* draft.commit
 *   }).pipe(
 *     Check.failOnFindings,
 *     Output.command({ result: Draft.Committed, text: Draft.outputText })
 *   )
 * ).pipe(Check.provide)
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const failOnFindings = Effect.fn("Check.failOnFindings")(function* <A extends Checked, E, R>(
  handler: Effect.Effect<A, E, R>,
) {
  const collected = yield* Findings.make;
  const result = yield* Effect.provideService(handler, Findings.Findings, collected);
  const { dryRun = false, changes = [] } = result;
  const toFix = dryRun ? changes.map(fixable) : [];
  const findings = [...toFix, ...(yield* collected.reported)];
  if (findings.length === 0) {
    return result;
  }
  const { command, toFix: fixCommand } = yield* commands;
  if (toFix.length === 0) {
    return yield* new CliKitError.CheckFailed({ findings, changes, command });
  }
  if (fixCommand === undefined) {
    return yield* Effect.die(
      new Error(`${command} found something fixable, but doesn't declare --${FIX}`),
    );
  }
  return yield* new CliKitError.CheckFailed({ findings, changes: [], command, fixCommand });
});
