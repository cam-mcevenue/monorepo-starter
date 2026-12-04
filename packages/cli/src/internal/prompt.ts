import { Effect, Option } from "effect";
import * as Model from "../Model.ts";
import * as Message from "../Message.ts";
import * as RepoCliError from "../RepoCliError.ts";
import * as Workspace from "../Workspace.ts";
import * as Interaction from "./interaction.ts";
import * as Output from "./output.ts";

/**
 * Resolving what a command wasn't given: the flag's value when it was, else
 * a question through `Interaction`, which fails with the command to run
 * instead when nobody can answer.
 */

export const resolveName = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<string>;
  readonly usage: string;
}) {
  const interaction = yield* Interaction.Interaction;
  const input = Option.isSome(options.provided)
    ? options.provided.value
    : yield* interaction.text({
        message: "Package name?",
        validate: (value) =>
          Model.decodePackageName(value).pipe(
            Effect.mapError(() =>
              Message.plain(Message.msg`Invalid name — ${RepoCliError.nameHint}`),
            ),
          ),
        unanswerable: { flags: ["<name>"], usage: options.usage },
      });
  return yield* Model.decodePackageName(input);
});

/** Pick one of a list, failing when it is empty or nobody can pick. */
export const resolveChoice = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<string>;
  readonly flag: string;
  readonly message: string;
  readonly choices: Effect.Effect<ReadonlyArray<string>, Workspace.LoadError>;
  readonly what: string;
  readonly usage: string;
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
    choices: available.map((choice) => ({ title: choice, value: choice })),
    unanswerable: { flags: [options.flag], usage: options.usage, available },
  });
});

/** `--public`, `--private`, or a question when neither is given. */
export const resolveVisibility = Effect.fnUntraced(function* (options: {
  readonly isPublic: boolean;
  readonly isPrivate: boolean;
  readonly usage: string;
}) {
  const { isPublic, isPrivate } = options;
  if (isPublic && isPrivate) {
    return yield* new RepoCliError.ConflictingFlags({ flags: ["--public", "--private"] });
  }
  if (isPublic || isPrivate) {
    return isPublic ? "public" : "private";
  }
  const interaction = yield* Interaction.Interaction;
  return yield* interaction.select<Model.Visibility>({
    message: "Package type?",
    choices: [
      { title: "private (stays in the workspace)", value: "private" },
      { title: "public (published to npm)", value: "public" },
    ],
    unanswerable: { flags: ["--public", "--private"], usage: options.usage },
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
export const resolveScope = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<string>;
  readonly usage: string;
}) {
  if (Option.isSome(options.provided)) {
    return yield* Model.decodeNpmScope(options.provided.value);
  }
  const workspace = yield* Workspace.Workspace;
  if ((yield* workspace.npmScope) !== undefined) {
    return undefined;
  }
  const interaction = yield* Interaction.Interaction;
  const answer = yield* interaction.text({
    message: "npm scope?",
    validate: (value) =>
      Model.decodeNpmScope(value).pipe(Effect.mapError((error) => Message.plain(error.text))),
    unanswerable: { flags: ["--npm-scope"], usage: options.usage },
    intro: Output.note(SCOPE_EXPLAINER),
  });
  return yield* Model.decodeNpmScope(answer);
});
