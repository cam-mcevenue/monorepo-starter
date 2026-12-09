import { Effect, type PlatformError } from "effect";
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
