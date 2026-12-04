import { Effect, Option } from "effect";
import { Prompt, TerminalCapabilities } from "effect/cli";
import * as Model from "../Model.ts";
import * as RepoCliError from "../RepoCliError.ts";
import * as Workspace from "../Workspace.ts";
import * as Message from "../Message.ts";
import * as Output from "./output.ts";

/**
 * Asking for what wasn't given. A prompt runs only when someone can answer
 * it: `TerminalCapabilities.canPrompt`, which `--json` turns off. Otherwise the command fails
 * with `MissingInput`, naming the flags and the whole command to run instead.
 */

/** A prompt nobody can answer, as `MissingInput` reports it. */
type Unanswerable = ConstructorParameters<typeof RepoCliError.MissingInput>[0];

/** Prompt, or fail with the flags and the command to run when nobody is there to answer. */
export const ask = Effect.fnUntraced(function* <A, E, R>(
  unanswerable: Unanswerable,
  prompt: Effect.Effect<A, E, R>,
) {
  // False when stdin or stdout isn't a terminal, and under `--json` (see `Output.noPrompts`).
  const { canPrompt } = yield* TerminalCapabilities.TerminalCapabilities;
  const json = yield* Output.Json;
  if (!canPrompt) {
    // `--json` is a global flag, so the command's own usage can't see it.
    const usage = json ? `${unanswerable.usage} --json` : unanswerable.usage;
    return yield* new RepoCliError.MissingInput({ ...unanswerable, usage });
  }
  return yield* prompt;
});

export const resolveName = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<string>;
  readonly usage: string;
}) {
  const input = Option.isSome(options.provided)
    ? options.provided.value
    : yield* ask(
        { flags: ["<name>"], usage: options.usage },
        Prompt.run(
          Prompt.String({
            message: "Package name?",
            validate: (value) =>
              Model.decodePackageName(value).pipe(
                Effect.mapError(() =>
                  Message.plain(Message.msg`Invalid name — ${RepoCliError.nameHint}`),
                ),
              ),
          }),
        ),
      );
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
  return yield* ask(
    { flags: [options.flag], usage: options.usage, available },
    Prompt.run(
      Prompt.Select({
        message: options.message,
        choices: available.map((choice) => ({ title: choice, value: choice })),
      }),
    ),
  );
});

/** `--public`, `--private`, or a prompt when neither is given. */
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
  return yield* ask(
    { flags: ["--public", "--private"], usage: options.usage },
    Prompt.run(
      Prompt.Select<Model.Visibility>({
        message: "Package type?",
        choices: [
          { title: "private (stays in the workspace)", value: "private" },
          { title: "public (published to npm)", value: "public" },
        ],
      }),
    ),
  );
});

const SCOPE_EXPLAINER = Message.msg`Public packages publish to npm under a scope, such as ${Message.code("@your-org")}.
This repo has none set yet, so pkg will add
  ${Message.code('"monorepoSettings": { "npmScope": "<your answer>" }')}
to the root ${Message.code("package.json")}, and name every public package ${Message.code("<scope>/<name>")}.`;

/**
 * The scope to record for a repo that has none: `--npm-scope`, or a prompt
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
  const answer = yield* ask(
    { flags: ["--npm-scope"], usage: options.usage },
    Output.note(SCOPE_EXPLAINER).pipe(
      Effect.andThen(
        Prompt.run(
          Prompt.String({
            message: "npm scope?",
            validate: (value) =>
              Model.decodeNpmScope(value).pipe(
                Effect.mapError((error) => Message.plain(error.text)),
              ),
          }),
        ),
      ),
    ),
  );
  return yield* Model.decodeNpmScope(answer);
});
