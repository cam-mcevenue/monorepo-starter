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
    it.effect("are the three Public packages under @camocado", () =>
      Effect.gen(function* () {
        const { packages } = yield* Consumer.Consumer;
        expect(packages.toSorted()).toEqual([
          "@camocado/clikit",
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
});
