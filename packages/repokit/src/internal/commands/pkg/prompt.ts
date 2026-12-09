import { Effect, Option } from "effect";
import * as Model from "../../../Model.ts";
import * as Message from "@camocado/clikit/Message";
import * as RepoError from "../../../RepoError.ts";
import * as Repo from "../../../Repo.ts";
import * as Interaction from "@camocado/clikit/Interaction";
import * as Output from "@camocado/clikit/Output";
import * as Settings from "../../../Settings.ts";

/**
 * The `pkg` commands' own questions: a new package's name, and a scope
 * asked only when the repo has none.
 */

/** The question for a new package's name, `<name>`. */
export const packageName: Interaction.Text = {
  message: "Package name?",
  flag: "<name>",
  validate: (value) =>
    Model.decodePackageName(value).pipe(
      Effect.mapError(() => Message.plain(Message.msg`Invalid name — ${RepoError.nameHint}`)),
    ),
};

const SCOPE_EXPLAINER = Message.msg`Public packages publish to npm under a scope, such as ${Message.code("@your-org")}.
This repo has none set yet, so the CLI will add
  ${Settings.asWrittenInRoot("publicScope", "<your answer>")}
and name every public package ${Message.code("<scope>/<name>")}.`;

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
  const answer = yield* interaction.text({
    message: "Public scope?",
    flag: "--public-scope",
    validate: (value) =>
      Model.decodeScope(value).pipe(Effect.mapError((error) => Message.plain(error.text))),
    intro: Output.note(SCOPE_EXPLAINER),
  });
  return yield* Model.decodeScope(answer);
});
