import { Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Change from "../../../Change.ts";
import * as Repo from "../../../Repo.ts";
import * as Message from "@camocado/clikit/Message";
import * as Output from "@camocado/clikit/Output";
import * as PlanOutput from "./plan-output.ts";
import { changesOf } from "./apply.ts";
import * as Options from "./options.ts";

/** `pkg sync` found problems: each finding, and what it wrote before finding them. */
export class OutOfSync extends CliKitError.refused(
  Schema.TaggedError<OutOfSync, { readonly brand: unique symbol }>()("OutOfSync", {
    findings: Schema.Array(Change.Finding),
    /** Empty under `--check`, which writes nothing. */
    changes: Schema.Array(Change.Change),
    /** The command that repairs the fixable findings, starting with the invocation. */
    repairCommand: Schema.String,
  }),
) {
  /** What sync wrote before finding problems: still the answer, so it goes to stdout. */
  get [CliKitError.partialResult]() {
    return this.changes.flatMap((change) =>
      change._tag === "Write"
        ? [Message.msg`${Message.tag("Wrote", "success")} ${Message.path(change.path)}`]
        : [],
    );
  }
  /** `[file]: problem`, the ones sync can repair first, each pointing at the command that does. */
  override get text() {
    const line = (finding: Change.Finding) =>
      Message.msg`[${Message.path(finding.path, "label")}]: ${finding.problem}`;
    const fixable = this.findings
      .filter((finding) => finding.fixable)
      .map((finding) => Message.msg`${line(finding)} (run ${Message.code(this.repairCommand)})`);
    const byHand = this.findings.filter((finding) => !finding.fixable).map(line);
    const count = this.findings.length;
    return Message.join(
      [
        ...fixable,
        ...byHand,
        Message.msg`${Message.code("pkg sync")}: ${count} problem${count === 1 ? "" : "s"} found`,
      ],
      "\n  ",
    );
  }
}

/** `dryRun` is `--check`. Sync never relinks, so it carries no `installed`. */
export const SyncResult = Schema.Struct({
  dryRun: PlanOutput.PlanOutcome.fields.dryRun,
  changes: PlanOutput.PlanOutcome.fields.changes,
});
export interface SyncResult extends Schema.Schema.Type<typeof SyncResult> {}

const text = (result: SyncResult) =>
  Effect.map(PlanOutput.show, (show) => PlanOutput.wroteLines(show, result.changes));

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
      const repo = yield* Repo.Repo;
      const plan = yield* repo.planSync;
      // Applied, what sync repaired is no longer a finding; what needs a decision still is.
      const findings = check ? plan.findings : plan.findings.filter((f) => !f.fixable);
      const changes = check ? [] : changesOf(plan.steps);
      if (!check) {
        yield* repo.apply(plan);
      }
      if (findings.length > 0) {
        return yield* new OutOfSync({
          findings: findings.map(({ path, problem, fixable }) => ({
            path,
            problem: Message.plain(problem),
            fixable,
          })),
          changes,
          repairCommand: `${yield* CliKit.Invocation} pkg sync`,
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
