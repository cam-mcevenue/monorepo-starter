/**
 * Test support for code that changes files through the Draft: a Draft whose
 * files are held in memory. A package that tests with it lists
 * `@camocado/clikit` in its `devDependencies` or peers.
 *
 * @since 1.0.0
 */
import { Effect, Layer, Ref } from "effect";
import * as Draft from "./Draft.ts";
import * as HeldChanges from "./HeldChanges.ts";
import { isChild, isWithin, nameIn, notFound, parentsOf } from "./internal/paths.ts";

interface Memory {
  readonly files: ReadonlyMap<string, string>;
  /** Every directory: those holding a file, and those a change left empty. */
  readonly dirs: ReadonlySet<string>;
}

const applyTo = (memory: Memory, change: HeldChanges.HeldChange): Memory =>
  HeldChanges.HeldChange.$match(change, {
    Write: ({ path, contents }) => ({
      files: new Map(memory.files).set(path, contents),
      dirs: new Set([...memory.dirs, ...parentsOf(path)]),
    }),
    Remove: ({ path }) => ({
      files: new Map([...memory.files].filter(([file]) => !isWithin({ dir: path, path: file }))),
      dirs: new Set([...memory.dirs].filter((dir) => !isWithin({ dir: path, path: dir }))),
    }),
    Copy: ({ from, to }) => {
      const moved = (path: string) => `${to}${path.slice(from.length)}`;
      const isCopied = (path: string) => isWithin({ dir: from, path });
      return {
        files: new Map([
          ...memory.files,
          ...[...memory.files]
            .filter(([file]) => isCopied(file))
            .map(([file, contents]): [string, string] => [moved(file), contents]),
        ]),
        dirs: new Set([
          ...memory.dirs,
          ...parentsOf(to),
          ...[...memory.dirs].filter(isCopied).map(moved),
        ]),
      };
    },
  });

const makeMemory = Effect.fnUntraced(function* (initial: Readonly<Record<string, string>>) {
  const files = new Map(Object.entries(initial));
  const memory = yield* Ref.make<Memory>({
    files,
    dirs: new Set([...files.keys()].flatMap(parentsOf)),
  });
  return yield* HeldChanges.make({
    readFileString: (path) =>
      Effect.flatMap(Ref.get(memory), ({ files }) => {
        const contents = files.get(path);
        return contents === undefined
          ? notFound({ method: "readFileString", path })
          : Effect.succeed(contents);
      }),
    exists: (path) =>
      Effect.map(Ref.get(memory), ({ files, dirs }) => files.has(path) || dirs.has(path)),
    readDirectory: (path) =>
      Effect.flatMap(Ref.get(memory), ({ files, dirs }) =>
        dirs.has(path)
          ? Effect.succeed(
              [...files.keys(), ...dirs]
                .filter((entry) => isChild({ dir: path, path: entry }))
                .map((entry) => nameIn({ dir: path, path: entry })),
            )
          : notFound({ method: "readDirectory", path }),
      ),
    apply: (change) => Ref.update(memory, (now) => applyTo(now, change)),
  });
});

/**
 * A Draft over files held in memory, for tests: `files` maps each absolute
 * path to its text, and the directories holding them are there too.
 *
 * **Details**
 *
 * A commit applies the changes to those files, so later reads see them. A
 * directory stays when what it held is removed, as on a disk.
 *
 * **Example** (A test's Draft)
 *
 * ```ts
 * import * as DraftTesting from "@camocado/clikit/DraftTesting"
 *
 * const layer = DraftTesting.layerMemory({ files: { "/repo/README.md": "# Repo" } })
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layerMemory = (options: {
  /** Each absolute path, mapped to the file's text. */
  readonly files: Readonly<Record<string, string>>;
}) => Layer.effect(Draft.Draft, makeMemory(options.files));
