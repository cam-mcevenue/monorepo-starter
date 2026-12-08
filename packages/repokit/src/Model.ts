import { Effect, Schema } from "effect";
import * as RepoError from "./RepoError.ts";
import * as Settings from "./Settings.ts";

/** A package's directory name under `packages/`: lowercase kebab-case, no scope. */
export const PackageName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  Schema.brand("PackageName"),
);
export type PackageName = typeof PackageName.Type;

/** Trimmed first, so an argument and a prompt answer accept the same input. */
export const decodePackageName = (
  input: string,
): Effect.Effect<PackageName, RepoError.InvalidName> =>
  Schema.decodeEffect(PackageName)(input.trim()).pipe(
    Effect.mapError(() => new RepoError.InvalidName({ input })),
  );

/** A scope as a person types it: trimmed, with the `@` added when it was left off, then validated. */
export const decodeScope = (
  input: string,
): Effect.Effect<Settings.Scope, RepoError.InvalidScope> => {
  const trimmed = input.trim();
  return Schema.decodeEffect(Settings.Scope)(
    trimmed.startsWith("@") ? trimmed : `@${trimmed}`,
  ).pipe(Effect.mapError(() => new RepoError.InvalidScope({ input })));
};

export type Visibility = "public" | "private";
