/**
 * How commands offer packages to pick: each by the name naming it gives back,
 * shown as `<name> (<path>)`, so two packages in folders of one name stay apart.
 */
import { Effect, Option, Path, Schema } from "effect";
import { Prompt } from "effect/cli";
import * as Ask from "@camocado/clikit/Ask";
import * as Model from "../../Model.ts";
import * as Repo from "../../Repo.ts";
import * as RepoError from "../../RepoError.ts";
import * as Packages from "../packages.ts";

/**
 * Packages as `Ask.Select` offers them.
 *
 * @internal
 */
export const asChoices = Effect.fnUntraced(function* <E, R>(
  listed: Effect.Effect<ReadonlyArray<Model.ListedPackage>, E, R>,
) {
  const path = yield* Path.Path;
  const { root } = yield* Repo.Repo;
  return (yield* listed).map((one): Prompt.SelectChoice<string> => ({
    title: Packages.shown({ path, root, listed: one }),
    value: one.packageName,
  }));
});

/**
 * On an `UnknownPackage` in `packages/`, fail again listing only the packages
 * the command could act on. Matched with `catchIf`: `catchTag` can't narrow
 * the caller's error type, which this leaves open.
 *
 * @internal
 */
export const listingAvailable =
  (choices: Effect.Effect<ReadonlyArray<Model.ListedPackage>, Repo.LoadError>) =>
  <A, E, R>(effect: Effect.Effect<A, E | RepoError.UnknownPackage, R>) =>
    effect.pipe(
      Effect.catchIf(Schema.is(RepoError.UnknownPackage), (error) =>
        Effect.gen(function* () {
          const available = yield* asChoices(choices);
          return yield* new RepoError.UnknownPackage({
            ...error,
            available: available.map((choice) => choice.title),
          });
        }),
      ),
    );

/**
 * The package a command acts on: the one given by its `package.json` name, or
 * else one picked from `choices`, which show each as `<name> (<path>)`.
 *
 * @internal
 */
export const choosePackage = Effect.fnUntraced(function* <E, R>(options: {
  /** The name given on the command line, if any. */
  readonly provided: Option.Option<string>;
  /** The argument that answers this, as the command declares it. */
  readonly param: Ask.SelectOptions["param"];
  /** The question shown at the prompt. */
  readonly message: string;
  /** The packages to pick from, read only when no name was given. */
  readonly choices: Effect.Effect<ReadonlyArray<Model.ListedPackage>, E, R>;
  /** What the choices are, for `EmptyChoices`. */
  readonly what: string;
}) {
  return yield* Model.decodePackageRef(
    yield* Ask.Select({ ...options, choices: asChoices(options.choices) }),
  );
});
