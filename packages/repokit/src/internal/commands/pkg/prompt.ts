/**
 * The `pkg` commands' own questions: a new package's name, and a scope
 * asked only when the repo has none.
 */
import { Console, Effect, Option } from "effect";
import { Prompt } from "effect/cli";
import * as Model from "../../../Model.ts";
import * as RepoError from "../../../RepoError.ts";
import * as Repo from "../../../Repo.ts";
import * as Interaction from "@camocado/clikit/Interaction";
import * as Options from "../options.ts";
import * as Style from "@camocado/clikit/Style";
import * as Settings from "../../../Settings.ts";
import * as SettingsBlock from "../../settings-block.ts";

/**
 * The question for a new package's name, `<name>`.
 *
 * @internal
 */
export const packageName: Interaction.Question = {
  message: "Package name?",
  param: Options.nameArgument,
  validate: (value) =>
    Model.decodeNewPackageName(value).pipe(
      Effect.as(value),
      Effect.mapError((error) =>
        error._tag === "InvalidScope" ? error.message : `Invalid name — ${RepoError.nameHint}`,
      ),
    ),
};

const explainScope = Effect.gen(function* () {
  const style = yield* Style.Style;
  yield* Console.error(`Public packages publish to npm under a scope, such as ${style.code("@your-org")}.
This repo has none set yet, so the CLI will add
  ${style.code(SettingsBlock.asWritten("publicScope", "<your answer>"))} in the root ${style.code("package.json")}
and name every public package ${style.code("<scope>/<name>")}.`);
});

/**
 * The public scope to record for a repo that has none: `--public-scope`, the
 * scope the new package was named in, or a question that first says what the
 * answer will change. `undefined` when the repo
 * already has one, so the planner uses that.
 *
 * @internal
 */
export const resolvePublicScope = Effect.fnUntraced(function* (options: {
  /** `--public-scope`, as given. */
  readonly provided: Option.Option<string>;
  /** The scope the new package was named in, if the command names one. */
  readonly fromName?: Settings.Scope | undefined;
}) {
  const { provided, fromName } = options;
  if (Option.isSome(provided)) {
    return yield* Model.decodeScope(provided.value);
  }
  const repo = yield* Repo.Repo;
  if ((yield* repo.publicScope) !== undefined) {
    return undefined;
  }
  if (fromName !== undefined) {
    return fromName;
  }
  const interaction = yield* Interaction.Interaction;
  const answer = yield* interaction.ask(
    Prompt.String({
      message: "Public scope?",
      validate: (value) => Model.decodeScope(value).pipe(Effect.mapError((error) => error.message)),
    }),
    { param: Options.publicScopeFlag, intro: explainScope },
  );
  return yield* Model.decodeScope(answer);
});
