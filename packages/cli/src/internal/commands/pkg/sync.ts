import { Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import * as RepoCliError from "../../../RepoCliError.ts";
import * as Workspace from "../../../Workspace.ts";
import * as Message from "../../../Message.ts";
import * as Output from "../../../Output.ts";
import * as PlanOutput from "./plan-output.ts";
import { changesOf } from "./apply.ts";
import * as Options from "./options.ts";

/** `dryRun` is `--check`. Sync never relinks, so it carries no `installed`. */
export const SyncResult = Schema.Struct({
  dryRun: PlanOutput.PlanOutcome.fields.dryRun,
  changes: PlanOutput.PlanOutcome.fields.changes,
});
export interface SyncResult extends Schema.Schema.Type<typeof SyncResult> {}

const text: Output.Text<SyncResult> = (result) => ({
  stdout: PlanOutput.wroteLines(result.changes),
  stderr: [],
});

export const sync = Command.make(
  "sync",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDescription("Write nothing; exit non-zero if anything is out of sync"),
      Flag.withDefault(false),
    ),
  },
  ({ check }) =>
    Effect.gen(function* () {
      const workspace = yield* Workspace.Workspace;
      const plan = yield* workspace.planSync;
      // Applied, what sync repaired is no longer a finding; what needs a decision still is.
      const findings = check ? plan.findings : plan.findings.filter((f) => !f.fixable);
      const changes = check ? [] : changesOf(plan.steps);
      if (!check) {
        yield* workspace.apply(plan);
      }
      if (findings.length > 0) {
        return yield* new RepoCliError.OutOfSync({
          findings: findings.map(({ path, problem, fixable }) => ({
            path,
            problem: Message.plain(problem),
            fixable,
          })),
          changes,
        });
      }
      return { dryRun: check, changes } satisfies SyncResult;
    }).pipe(Output.command({ result: SyncResult, text })),
).pipe(
  Command.withDescription(
    "Derive build configs, references and publish fields for every public package",
  ),
  Options.examples([
    { args: "", description: "Repair what is out of sync, and report what needs a decision" },
    { args: "--check", description: "Write nothing; exit 1 if anything is out of sync (CI)" },
  ]),
);
