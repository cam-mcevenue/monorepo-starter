import { NodeServices } from "@effect/platform-node";
import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import * as Consumer from "@repo/release-check/Consumer";

/**
 * The release check: the Public packages built, packed with pnpm and
 * installed from their tarballs into a throwaway Repo outside this
 * Repo, then run there the way another Repo runs them, from
 * `node_modules`. The only tests that see what a consumer sees. Building and
 * installing take a while, so every test shares one consumer.
 */

const consumer = Consumer.layer.pipe(Layer.provideMerge(NodeServices.layer));

/** Whether `dir` under an installed package exists. */
const installedHas = Effect.fnUntraced(function* (options: {
  readonly name: string;
  readonly dir: string;
}) {
  const { name, dir } = options;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { root } = yield* Consumer.Consumer;
  return yield* fs.exists(path.join(root, "node_modules", name, dir));
});

layer(consumer, { timeout: "5 minutes", excludeTestServices: true })("release check", (it) => {
  describe("the tarballs", () => {
    it.effect("are the four Public packages under @camocado", () =>
      Effect.gen(function* () {
        const { packages } = yield* Consumer.Consumer;
        expect(packages.toSorted()).toEqual([
          "@camocado/clikit",
          "@camocado/clikit-fs",
          "@camocado/oxlint",
          "@camocado/repokit",
        ]);
      }),
    );

    it.effect("each carry the build and the source beside it", () =>
      Effect.gen(function* () {
        const { packages } = yield* Consumer.Consumer;
        for (const name of packages) {
          expect({ name, dist: yield* installedHas({ name, dir: "dist" }) }).toEqual({
            name,
            dist: true,
          });
          expect({ name, src: yield* installedHas({ name, dir: "src" }) }).toEqual({
            name,
            src: true,
          });
        }
      }),
    );

    it.effect("carry repokit's templates and fragments", () =>
      Effect.gen(function* () {
        expect(
          yield* installedHas({ name: "@camocado/repokit", dir: "templates/pkg-effect" }),
        ).toBe(true);
        expect(yield* installedHas({ name: "@camocado/repokit", dir: "fragments" })).toBe(true);
      }),
    );
  });

  describe("rk from node_modules", () => {
    it.effect("starts and prints its help", () =>
      Effect.gen(function* () {
        const { rk } = yield* Consumer.Consumer;
        const result = yield* rk(["--help"]);
        expect(result).toMatchObject({ exitCode: 0 });
        expect(result.stdout).toContain("pkg");
      }),
    );

    it.effect("pkg add creates a package in the Repo", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { root, rk } = yield* Consumer.Consumer;
        const result = yield* rk([
          "pkg",
          "add",
          "@acme/widget",
          "--template",
          "pkg-effect",
          "--visibility",
          "private",
          "--no-install",
          "--no-input",
        ]);
        expect(result).toMatchObject({ exitCode: 0 });
        const manifest = yield* fs.readFileString(path.join(root, "packages/widget/package.json"));
        expect(JSON.parse(manifest)).toMatchObject({ name: "@acme/widget", private: true });
        expect(yield* fs.exists(path.join(root, "packages/widget/src/index.ts"))).toBe(true);
      }),
    );
  });

  describe("clikit's test support from node_modules", () => {
    it.effect("imports from @camocado/clikit/testing, and not from the root", () =>
      Effect.gen(function* () {
        const { node } = yield* Consumer.Consumer;
        const result = yield* node([
          "--input-type=module",
          "-e",
          [
            'const testing = await import("@camocado/clikit/testing");',
            'const root = await import("@camocado/clikit");',
            "console.log(JSON.stringify({",
            "  testDraft: typeof testing.TestDraft.layer,",
            '  inRoot: "TestDraft" in root,',
            "}));",
          ].join("\n"),
        ]);
        expect(result).toMatchObject({ exitCode: 0, stderr: "" });
        expect(JSON.parse(result.stdout)).toEqual({ testDraft: "function", inRoot: false });
      }),
    );
  });

  describe("clikit-fs from node_modules", () => {
    it.effect("edits a JSON file through the disk Draft, without repokit", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { root, node } = yield* Consumer.Consumer;
        const config = path.join(root, "config/settings.json");
        yield* fs.makeDirectory(path.dirname(config), { recursive: true });
        yield* fs.writeFileString(config, '{\n\t"name": "acme",\n\t"debug": true\n}\n');
        const script = path.join(root, "edit-config.mjs");
        yield* fs.writeFileString(script, EDIT_CONFIG);
        const result = yield* node([script, config]);
        expect(result).toMatchObject({ exitCode: 0, stderr: "" });
        expect(JSON.parse(result.stdout)).toEqual({
          dryRun: false,
          changes: [{ _tag: "Update", path: config }],
          runs: [],
          userRuns: [],
        });
        expect(yield* fs.readFileString(config)).toBe(
          '{\n\t"name": "acme",\n\t"debug": false\n}\n',
        );
      }),
    );
  });
});

/**
 * A script of a CLI built on CliKit and clikit-fs: turns `debug` off in the
 * JSON file it is given, commits, and prints the Result as JSON.
 */
const EDIT_CONFIG = `
import { NodeServices } from "@effect/platform-node";
import { Draft, DryRun } from "@camocado/clikit";
import { DraftDisk, Json } from "@camocado/clikit-fs";
import { Effect, Layer } from "effect";

const [file] = process.argv.slice(2);
const program = Effect.gen(function* () {
  yield* Json.edit(file, (json) => ({ ...json, debug: false }));
  const draft = yield* Draft.Draft;
  return yield* draft.commit;
}).pipe(
  Effect.provideService(DryRun.DryRun, false),
  Effect.provide(DraftDisk.layer.pipe(Layer.provide(NodeServices.layer))),
);
console.log(JSON.stringify(await Effect.runPromise(program)));
`;
