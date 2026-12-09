import { Console, Effect, Option } from "effect";
import { Prompt } from "effect/cli";
import * as Model from "../../../Model.ts";
import * as RepoError from "../../../RepoError.ts";
import * as Repo from "../../../Repo.ts";
import * as Interaction from "@camocado/clikit/Interaction";
import * as Style from "@camocado/clikit/Style";
import * as Settings from "../../../Settings.ts";

/**
 * The `pkg` commands' own questions: a new package's name, and a scope
 * asked only when the repo has none.
 */

/** The question for a new package's name, `<name>`. */
export const packageName: Interaction.Question = {
  message: "Package name?",
  flag: "<name>",
  validate: (value) =>
    Model.decodePackageName(value).pipe(
      Effect.mapError(() => `Invalid name — ${RepoError.nameHint}`),
    ),
};

/** Said on stderr before asking for a scope: what the answer will change. */
const explainScope = Effect.gen(function* () {
  const style = yield* Style.Style;
  yield* Console.error(`Public packages publish to npm under a scope, such as ${style.code("@your-org")}.
This repo has none set yet, so the CLI will add
  ${style.code(Settings.asWritten("publicScope", "<your answer>"))} in the root ${style.code("package.json")}
and name every public package ${style.code("<scope>/<name>")}.`);
});

/**
 * The public scope to record for a repo that has none: `--public-scope`, or a question
 * that first says what the answer will change. `undefined` when the repo
 * already has one, so the planner uses that.
 */
export const resolvePublicScope = Effect.fnUntraced(function* (provided: Option.Option<string>) {
  if (Option.isSome(provided)) {
    return yield* Model.decodeScope(provided.value);
  }
  const repo = yield* Repo.Repo;
  if ((yield* repo.publicScope) !== undefined) {
    return undefined;
  }
  const interaction = yield* Interaction.Interaction;
  const answer = yield* interaction.ask(
    Prompt.String({
      message: "Public scope?",
      validate: (value) => Model.decodeScope(value).pipe(Effect.mapError((error) => error.message)),
    }),
    { flag: "--public-scope", intro: explainScope },
  );
  return yield* Model.decodeScope(answer);
});
