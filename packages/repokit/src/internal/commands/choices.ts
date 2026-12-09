/**
 * How commands offer packages to pick: each by the name naming it gives back,
 * shown as `<name> (<path>)`, so two packages in folders of one name stay apart.
 */
import { Effect, Path, Schema } from "effect";
import type * as Interaction from "@camocado/clikit/Interaction";
import * as Repo from "../../Repo.ts";
import * as RepoError from "../../RepoError.ts";
import * as Packages from "../packages.ts";

/**
 * Packages as `Interaction.orChoose` offers them.
 *
 * @internal
 */
export const asChoices = Effect.fnUntraced(function* <E, R>(
  listed: Effect.Effect<ReadonlyArray<Repo.Listed>, E, R>,
) {
  const path = yield* Path.Path;
  const { root } = yield* Repo.Repo;
  return (yield* listed).map((one): Interaction.Choice => ({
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
  (choices: Effect.Effect<ReadonlyArray<Repo.Listed>, Repo.LoadError>) =>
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
