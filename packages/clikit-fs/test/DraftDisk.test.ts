import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as DraftDisk from "@camocado/clikit-fs/DraftDisk";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, Ref, type Scope } from "effect";

/**
 * The disk Draft over a real temporary folder: what reaches the disk, and
 * when, seen through `FileSystem` beside the Draft.
 */

/**
 * A temporary folder holding a README, a stale file and a small template,
 * removed when the test's scope closes; `at` gives a path inside it.
 */
const folder = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "clikit-fs-" });
  const at = (relative: string) => path.join(root, relative);
  yield* fs.makeDirectory(at("templates/basic/src"), { recursive: true });
  yield* fs.writeFileString(at("README.md"), "# Toy");
  yield* fs.writeFileString(at("old.txt"), "stale");
  yield* fs.writeFileString(at("templates/basic/package.json"), "{}");
  yield* fs.writeFileString(at("templates/basic/src/index.ts"), "export {}");
  return { root, at };
});

/** The file's text on the disk, or `undefined` for nothing there. */
const onDisk = Effect.fnUntraced(function* (path: string) {
  const fs = yield* FileSystem.FileSystem;
  return (yield* fs.exists(path)) ? yield* fs.readFileString(path) : undefined;
});

const commit = (dryRun: boolean) =>
  Effect.flatMap(Draft.Draft, (draft) => draft.commit).pipe(
    Effect.provideService(DryRun.DryRun, dryRun),
  );

/** Each test gets a fresh Draft on the disk, over Node's filesystem, in a scope of its own. */
const onNode = <A, E>(
  effect: Effect.Effect<A, E, Draft.Draft | FileSystem.FileSystem | Path.Path | Scope.Scope>,
) =>
  effect.pipe(
    Effect.provide(DraftDisk.layer.pipe(Layer.provideMerge(NodeServices.layer))),
    Effect.scoped,
  );

describe("the disk Draft", () => {
  it.effect("holds writes, copies and removes off the disk until commit", () =>
    onNode(
      Effect.gen(function* () {
        const { at } = yield* folder;
        const draft = yield* Draft.Draft;
        yield* draft.copy(at("templates/basic"), at("widget"));
        yield* draft.writeFileString(at("docs/notes.md"), "- widget");
        yield* draft.writeFileString(at("README.md"), "# Toy, with a widget");
        yield* draft.remove(at("old.txt"));
        expect(yield* onDisk(at("widget/package.json"))).toBeUndefined();
        expect(yield* onDisk(at("docs/notes.md"))).toBeUndefined();
        expect(yield* onDisk(at("README.md"))).toBe("# Toy");
        expect(yield* onDisk(at("old.txt"))).toBe("stale");
      }),
    ),
  );

  it.effect("commits them in order, then runs the after-commit actions in order", () =>
    onNode(
      Effect.gen(function* () {
        const { at } = yield* folder;
        const draft = yield* Draft.Draft;
        const ran = yield* Ref.make<ReadonlyArray<string>>([]);
        yield* draft.copy(at("templates/basic"), at("widget"));
        yield* draft.writeFileString(at("widget/package.json"), '{ "name": "widget" }');
        yield* draft.writeFileString(at("docs/notes.md"), "- widget");
        yield* draft.remove(at("old.txt"));
        yield* draft.remove(at("widget/src"));
        // Each action records what it finds on the disk when it runs.
        const record = (label: string) =>
          Effect.flatMap(onDisk(at("widget/package.json")), (manifest) =>
            Ref.update(ran, (labels) => [...labels, `${label}: ${manifest}`]),
          );
        yield* draft.afterCommitAction("install", record("install"));
        yield* draft.afterCommitAction("format", record("format"));
        const committed = yield* commit(false);
        expect(committed.changes).toEqual([
          { _tag: "Copy", from: at("templates/basic"), to: at("widget") },
          { _tag: "Create", path: at("widget/package.json") },
          { _tag: "Create", path: at("docs/notes.md") },
          { _tag: "Remove", path: at("old.txt") },
          { _tag: "Remove", path: at("widget/src") },
        ]);
        expect(yield* Ref.get(ran)).toEqual([
          'install: { "name": "widget" }',
          'format: { "name": "widget" }',
        ]);
        expect(yield* onDisk(at("docs/notes.md"))).toBe("- widget");
        expect(yield* onDisk(at("old.txt"))).toBeUndefined();
        expect(yield* onDisk(at("widget/src/index.ts"))).toBeUndefined();
        expect(yield* onDisk(at("templates/basic/package.json"))).toBe("{}");
      }),
    ),
  );

  it.effect("reads see the run's held changes, over the disk as it is", () =>
    onNode(
      Effect.gen(function* () {
        const { at, root } = yield* folder;
        const draft = yield* Draft.Draft;
        yield* draft.copy(at("templates/basic"), at("widget"));
        yield* draft.writeFileString(at("widget/README.md"), "# Widget");
        yield* draft.remove(at("widget/src"));
        yield* draft.remove(at("old.txt"));
        expect(yield* draft.readFileString(at("widget/package.json"))).toBe("{}");
        expect(yield* draft.readFileString(at("widget/README.md"))).toBe("# Widget");
        expect(yield* draft.readDirectory(at("widget"))).toEqual(["README.md", "package.json"]);
        expect(yield* draft.readDirectory(root)).toEqual(["README.md", "templates", "widget"]);
        expect(yield* draft.exists(at("widget/src"))).toBe(false);
        expect(yield* draft.exists(at("old.txt"))).toBe(false);
        expect(yield* draft.exists(at("templates/basic/src/index.ts"))).toBe(true);
        const error = yield* Effect.flip(draft.readFileString(at("old.txt")));
        expect(error.reason._tag).toBe("NotFound");
      }),
    ),
  );

  it.effect("a copy onto a directory merges into it, its files replacing those there", () =>
    onNode(
      Effect.gen(function* () {
        const { at } = yield* folder;
        const fs = yield* FileSystem.FileSystem;
        yield* fs.makeDirectory(at("widget"));
        yield* fs.writeFileString(at("widget/package.json"), "old");
        yield* fs.writeFileString(at("widget/kept.txt"), "kept");
        const draft = yield* Draft.Draft;
        yield* draft.copy(at("templates/basic"), at("widget"));
        expect(yield* draft.readFileString(at("widget/package.json"))).toBe("{}");
        expect(yield* draft.readDirectory(at("widget"))).toEqual([
          "kept.txt",
          "package.json",
          "src",
        ]);
        yield* commit(false);
        expect(yield* onDisk(at("widget/package.json"))).toBe("{}");
        expect(yield* onDisk(at("widget/kept.txt"))).toBe("kept");
      }),
    ),
  );

  it.effect("a commit that fails partway removes the directories its copies made", () =>
    onNode(
      Effect.gen(function* () {
        const { at } = yield* folder;
        const fs = yield* FileSystem.FileSystem;
        const draft = yield* Draft.Draft;
        const ran = yield* Ref.make(false);
        yield* draft.copy(at("templates/basic"), at("widget"));
        yield* draft.copy(at("templates/basic"), at("packages/new/gadget"));
        yield* draft.writeFileString(at("blocked/notes.md"), "- widget");
        yield* draft.afterCommitAction("install", Ref.set(ran, true));
        // Something else puts a file where the write needs a directory.
        yield* fs.writeFileString(at("blocked"), "in the way");
        const error = yield* Effect.flip(commit(false));
        expect(error).toMatchObject({ _tag: "PlatformError" });
        expect(yield* fs.exists(at("widget"))).toBe(false);
        expect(yield* fs.exists(at("packages"))).toBe(false);
        expect(yield* Ref.get(ran)).toBe(false);
      }),
    ),
  );

  it.effect("under a dry run writes nothing and runs nothing, and reports the same", () =>
    onNode(
      Effect.gen(function* () {
        const { at, root } = yield* folder;
        const fs = yield* FileSystem.FileSystem;
        const draft = yield* Draft.Draft;
        const ran = yield* Ref.make(false);
        const before = yield* fs.readDirectory(root, { recursive: true });
        yield* draft.copy(at("templates/basic"), at("widget"));
        yield* draft.writeFileString(at("README.md"), "# Changed");
        yield* draft.remove(at("old.txt"));
        yield* draft.afterCommitAction("install", Ref.set(ran, true));
        const committed = yield* commit(true);
        expect(committed).toEqual({
          dryRun: true,
          changes: [
            { _tag: "Copy", from: at("templates/basic"), to: at("widget") },
            { _tag: "Update", path: at("README.md") },
            { _tag: "Remove", path: at("old.txt") },
          ],
          runs: ["install"],
          userRuns: [],
        });
        expect((yield* fs.readDirectory(root, { recursive: true })).toSorted()).toEqual(
          before.toSorted(),
        );
        expect(yield* onDisk(at("README.md"))).toBe("# Toy");
        expect(yield* Ref.get(ran)).toBe(false);
      }),
    ),
  );
});
