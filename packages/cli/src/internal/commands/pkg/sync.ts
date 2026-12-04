import { Effect } from "effect";
import { Command, Flag } from "effect/cli";
import * as RepoCliError from "../../../RepoCliError.ts";
import * as Workspace from "../../../Workspace.ts";
import * as Message from "../../message.ts";
import * as Output from "../../output.ts";
import * as Result from "../../result.ts";
import { changesOf } from "./apply.ts";
import * as Options from "./options.ts";

/** `dryRun` is `--check`; sync never relinks, so `installed` is always false. */
export const SyncResult = Result.PlanOutcome;
export type SyncResult = Result.PlanOutcome;

const text: Output.Text<SyncResult> = (result) => ({
  stdout: result.changes.flatMap((change) =>
    change._tag === "Write"
      ? [Message.msg`${Message.tag("Wrote", "success")} ${Message.path(change.path)}`]
      : [],
  ),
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
      return { dryRun: check, changes, installed: false } satisfies SyncResult;
    }).pipe(Output.command({ name: "pkg sync", result: SyncResult, text })),
).pipe(
  Command.withDescription(
    "Derive build configs, references and publish fields for every public package",
  ),
  Options.examples([
    { args: "", description: "Repair what is out of sync, and report what needs a decision" },
    { args: "--check", description: "Write nothing; exit 1 if anything is out of sync (CI)" },
  ]),
);
