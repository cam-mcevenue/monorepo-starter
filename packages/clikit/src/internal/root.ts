import { Effect, FileSystem, Path } from "effect";

/**
 * The nearest ancestor of the current directory, itself included, holding
 * `marker`, as a real path; when none holds it, the directory the CLI was run
 * in. A search that fails, such as on a directory it can't read, also falls
 * back to that directory, as a real path when it can be resolved: showing
 * paths never fails a run.
 *
 * @internal
 */
export const find = Effect.fnUntraced(function* (marker: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const cwd = path.resolve();
  const search = Effect.gen(function* () {
    let current = cwd;
    for (;;) {
      if (yield* fs.exists(path.join(current, marker))) {
        return yield* fs.realPath(current);
      }
      const parent = path.dirname(current);
      if (parent === current) {
        return yield* fs.realPath(cwd);
      }
      current = parent;
    }
  });
  return yield* search.pipe(
    Effect.catch(() => fs.realPath(cwd)),
    Effect.orElseSucceed(() => cwd),
  );
});
