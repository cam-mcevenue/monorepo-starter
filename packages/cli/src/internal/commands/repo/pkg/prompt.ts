import { Effect, Option } from "effect";
import * as Model from "../../../../repo/Model.ts";
import * as Message from "../../../../clikit/Message.ts";
import * as RepoError from "../../../../repo/RepoError.ts";
import * as Repo from "../../../../repo/Repo.ts";
import * as Interaction from "../../../../clikit/Interaction.ts";
import * as Output from "../../../../clikit/Output.ts";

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
  ${Message.code('"monorepoSettings": { "npmScope": "<your answer>" }')}
to the root ${Message.code("package.json")}, and name every public package ${Message.code("<scope>/<name>")}.`;

/**
 * The scope to record for a repo that has none: `--npm-scope`, or a question
 * that first says what the answer will change. `undefined` when the repo
 * already has one, so the planner uses that.
 */
export const resolveScope = Effect.fnUntraced(function* (provided: Option.Option<string>) {
  if (Option.isSome(provided)) {
    return yield* Model.decodeNpmScope(provided.value);
  }
  const repo = yield* Repo.Repo;
  if ((yield* repo.npmScope) !== undefined) {
    return undefined;
  }
  const interaction = yield* Interaction.Interaction;
  const answer = yield* interaction.text({
    message: "npm scope?",
    flag: "--npm-scope",
    validate: (value) =>
      Model.decodeNpmScope(value).pipe(Effect.mapError((error) => Message.plain(error.text))),
    intro: Output.note(SCOPE_EXPLAINER),
  });
  return yield* Model.decodeNpmScope(answer);
});
