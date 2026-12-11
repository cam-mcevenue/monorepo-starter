import { type Option } from "effect";
import { Argument, Flag } from "effect/cli";
import * as Ask from "@camocado/clikit/Ask";
import * as Repo from "../../../Repo.ts";
import * as RepoDependencies from "../../repo-dependencies.ts";
import * as Choices from "../choices.ts";
import { Effect } from "effect";

/** @internal */
export const targetArgument = Argument.String("target").pipe(
  Argument.withDescription(
    "The package whose dependencies change, by its package.json name (prompts when omitted)",
  ),
  Argument.optional,
  Ask.suggestWhenMissing,
);

/** @internal */
export const dependencyArgument = Argument.String("dependency").pipe(
  Argument.withDescription(
    "The package it depends on, by its package.json name (prompts when omitted)",
  ),
  Argument.optional,
  Ask.suggestWhenMissing,
);

/** @internal */
export const devFlag = Flag.Boolean("dev").pipe(
  Flag.withDescription("List it in devDependencies: for tests and tools only, never built against"),
  Flag.withDefault(false),
);

/** @internal */
export const peerFlag = Flag.Boolean("peer").pipe(
  Flag.withDescription("List it in peerDependencies: a package the consumer provides and shares"),
  Flag.withDefault(false),
);

/**
 * The package whose dependencies change: `<target>`, or one picked from the
 * packages in `apps/` and `packages/`.
 *
 * @internal
 */
export const chooseTarget = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<string>;
  /** The question shown at the prompt. */
  readonly message: string;
}) {
  const repo = yield* Repo.Repo;
  return yield* Choices.choosePackage({
    ...options,
    param: targetArgument,
    choices: repo.dependencyTargets,
    what: `packages in ${RepoDependencies.SIDES.target.where}`,
  });
});
