import { Effect } from "effect";
import { Command } from "effect/cli";
import * as Check from "@camocado/clikit/Check";
import * as Draft from "@camocado/clikit/Draft";
import * as Output from "@camocado/clikit/Output";
import { draftFailed } from "../../file-system.ts";
import * as Repo from "../../../Repo.ts";
import * as Options from "../options.ts";

/** @internal */
export const check = Command.make("check", { fix: Check.flag }, () =>
  Effect.gen(function* () {
    const repo = yield* Repo.Repo;
    const draft = yield* Draft.Draft;
    yield* repo.check;
    return yield* draft.commit;
  }).pipe(
    draftFailed,
    Check.failOnFindings,
    Output.command({ result: Draft.Committed, text: Draft.outputText }),
  ),
).pipe(
  Check.provide,
  Command.withDescription(
    "Check every package's package.json and tsconfig.build.json against the Repo: source imports, publish fields and build references. --fix writes what can be derived; the rest needs a decision",
  ),
  Options.examples([
    { args: "", description: "List what is out of place, and change nothing (CI)" },
    { args: "--fix", description: "Fix what can be derived, and list what needs a decision" },
  ]),
);
