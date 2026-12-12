import { Effect, PlatformError } from "effect";
import * as RepoError from "../RepoError.ts";

/**
 * Names a filesystem failure by what was being done, and to which path.
 *
 * **When to use**
 *
 * Pipe every `FileSystem` call through it, so a failure says what repokit was
 * doing rather than only what the platform reported.
 *
 * @internal
 */
export const fileSystemFailed =
  (operation: string, path: string) =>
  <A, R>(
    effect: Effect.Effect<A, PlatformError.PlatformError, R>,
  ): Effect.Effect<A, RepoError.FileSystemFailed, R> =>
    Effect.mapError(effect, (cause) => new RepoError.FileSystemFailed({ operation, path, cause }));

/** `FileSystem`'s methods whose names don't read as what was being done. */
const OPERATIONS: Readonly<Record<string, string>> = { readFile: "read", writeFile: "write" };

/**
 * Names a filesystem failure from the Draft as every other one is named, so
 * Effect prints it. Any other failure passes through, as does one that names
 * no path, such as a rejected argument.
 *
 * @internal
 */
export const draftFailed = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.mapError(effect, (error) => {
    if (!PlatformError.isPlatformError(error) || error.reason._tag === "BadArgument") {
      return error;
    }
    const { method, pathOrDescriptor } = error.reason;
    return typeof pathOrDescriptor === "string"
      ? new RepoError.FileSystemFailed({
          operation: OPERATIONS[method] ?? method,
          path: pathOrDescriptor,
          cause: error,
        })
      : error;
  });
