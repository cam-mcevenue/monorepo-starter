import { Predicate } from "effect";

/** Reading what an unknown error carries, the one way CliKit reads it everywhere. */

/** Its `_tag`, when it has a string one. */
export const tagOf = (error: unknown): string | undefined =>
  Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag) ? error._tag : undefined;

/** Its message: an `Error`'s own, anything else as a string. */
export const messageOf = (error: unknown): string =>
  Predicate.isError(error) ? error.message : String(error);
