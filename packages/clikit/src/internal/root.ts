import { Context, Effect, FileSystem, Layer, Option, Path } from "effect";

/**
 * The root a CLI's paths are shown relative to, and finding it from a marker
 * file. Here rather than in `CliKit` so the formatter can read it without an
 * import cycle; `CliKit` re-exports both.
 */

/**
 * The directory the CLI's output shows paths relative to, as its real path,
 * or none: then every path is shown as given. None unless the CLI provides it.
 */
export const Root: Context.Reference<Option.Option<string>> = Context.Reference(
  "@camocado/clikit/CliKit/Root",
  { defaultValue: () => Option.none() },
);

/**
 * The nearest ancestor of `cwd`, itself included, holding `marker`, and
 * otherwise `cwd` itself, as a real path.
 */
const nearest = Effect.fnUntraced(function* (marker: string, cwd: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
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

/**
 * `Root` from the nearest ancestor of the current directory, itself included,
 * holding `marker`, such as `pnpm-workspace.yaml`; when none holds it, the
 * directory the CLI was run in. A search that fails, such as on a directory
 * it can't read, also falls back to that directory: showing paths never
 * fails a run.
 */
export const layer = (options: { readonly marker: string }) =>
  Layer.effect(
    Root,
    Effect.gen(function* () {
      const cwd = (yield* Path.Path).resolve();
      return Option.some(yield* nearest(options.marker, cwd).pipe(Effect.orElseSucceed(() => cwd)));
    }),
  );
