import { Effect, Option } from "effect";
import * as Model from "../Model.ts";
import * as Message from "../Message.ts";
import * as RepoCliError from "../RepoCliError.ts";
import * as Workspace from "../Workspace.ts";
import * as Interaction from "../Interaction.ts";
import * as Output from "../Output.ts";

/**
 * The `pkg` commands' questions that are more than a value given or asked
 * for, which `Interaction.orAsk` covers: a choice read from the workspace,
 * and a scope asked only when the repo has none.
 */

/** The question for a new package's name, `<name>`. */
export const packageName: Interaction.Text = {
  message: "Package name?",
  flag: "<name>",
  validate: (value) =>
    Model.decodePackageName(value).pipe(
      Effect.mapError(() => Message.plain(Message.msg`Invalid name — ${RepoCliError.nameHint}`)),
    ),
};

/** Pick one of a list, failing when it is empty or nobody can pick. */
export const resolveChoice = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<string>;
  readonly flag: string;
  readonly message: string;
  readonly choices: Effect.Effect<ReadonlyArray<string>, Workspace.LoadError>;
  readonly what: string;
}) {
  if (Option.isSome(options.provided)) {
    return options.provided.value;
  }
  const available = yield* options.choices;
  if (available.length === 0) {
    return yield* new RepoCliError.NothingToChoose({ what: options.what });
  }
  const interaction = yield* Interaction.Interaction;
  return yield* interaction.select({
    message: options.message,
    flag: options.flag,
    choices: available.map((choice) => ({ title: choice, value: choice })),
  });
});

const SCOPE_EXPLAINER = Message.msg`Public packages publish to npm under a scope, such as ${Message.code("@your-org")}.
This repo has none set yet, so pkg will add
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
  const workspace = yield* Workspace.Workspace;
  if ((yield* workspace.npmScope) !== undefined) {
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
