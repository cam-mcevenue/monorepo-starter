/**
 * CliKit's Draft on the disk, through Effect's `FileSystem`.
 *
 * Reads see the run's held changes, falling through to the disk; writes,
 * copies and removes reach the disk only when the command commits, in order,
 * followed by its after-commit actions. A commit that fails partway removes
 * the directories it copied, and under a dry run nothing is written. All of
 * that is CliKit's `HeldChanges`, shared with its in-memory layer: this layer
 * only reads the disk and applies one change to it.
 *
 * @since 1.0.0
 */
import * as Draft from "@camocado/clikit/Draft";
import * as HeldChanges from "@camocado/clikit/HeldChanges";
import { Effect, FileSystem, Layer, Path } from "effect";

/**
 * The Draft on the disk, built from a `FileSystem` and a `Path`.
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const parentOf = (file: string) => fs.makeDirectory(path.dirname(file), { recursive: true });

  return yield* HeldChanges.make({
    readFileString: (file) => fs.readFileString(file),
    exists: (file) => fs.exists(file),
    readDirectory: (dir) => fs.readDirectory(dir),
    apply: HeldChanges.HeldChange.$match({
      Write: ({ path: file, contents }) =>
        Effect.andThen(parentOf(file), fs.writeFileString(file, contents)),
      // Effect's copy skips files already at the target unless told to overwrite them.
      Copy: ({ from, to }) => Effect.andThen(parentOf(to), fs.copy(from, to, { overwrite: true })),
      Remove: ({ path: target }) => fs.remove(target, { recursive: true, force: true }),
    }),
  });
});

/**
 * The Draft on the disk. Provide it on a CLI's root command, with a
 * `FileSystem` and a `Path`, such as `NodeServices.layer`.
 *
 * **Example** (A CLI's Draft)
 *
 * ```ts
 * import { NodeServices } from "@effect/platform-node"
 * import { Layer } from "effect"
 * import * as DiskDraft from "@camocado/clikit-fs/DiskDraft"
 *
 * const draft = DiskDraft.layer.pipe(Layer.provide(NodeServices.layer))
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer: Layer.Layer<Draft.Draft, never, FileSystem.FileSystem | Path.Path> =
  Layer.effect(Draft.Draft, make);
