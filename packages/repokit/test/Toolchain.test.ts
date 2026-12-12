import { NodeServices } from "@effect/platform-node";
import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Findings from "@camocado/clikit/Findings";
import * as DraftDisk from "@camocado/clikit-fs/DraftDisk";
import * as Toolchain from "@camocado/repokit/Toolchain";
import * as Repo from "@camocado/repokit/Repo";

/**
 * The one test on the real toolchain: `pnpm ls` resolving the repo
 * globs, and `vp fmt` over what a check writes. The root is reached through a
 * symlink, since macOS's /tmp is one and pnpm ls reports real paths.
 */

layer(NodeServices.layer)("Toolchain", (it) => {
  it.effect("fixes a repo opened through a symlink, then finds nothing to do", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const real = yield* fs.makeTempDirectoryScoped({ prefix: "repokit-toolchain-" });
      const files: Record<string, string> = {
        "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
        "package.json": JSON.stringify({
          name: "monorepo",
          private: true,
          repokit: { publicScope: "@acme" },
        }),
        "packages/foo/package.json": JSON.stringify({
          name: "@acme/foo",
          exports: { ".": "./src/index.ts" },
        }),
      };
      for (const [file, contents] of Object.entries(files)) {
        yield* fs.makeDirectory(path.dirname(path.join(real, file)), { recursive: true });
        yield* fs.writeFileString(path.join(real, file), contents);
      }
      const link = `${real}-link`;
      yield* fs.symlink(real, link);
      yield* Effect.addFinalizer(() => fs.remove(link).pipe(Effect.ignore));

      const repo = Repo.layerAt(link).pipe(Layer.provide(Toolchain.layer));
      yield* Effect.gen(function* () {
        const service = yield* Repo.Repo;
        expect((yield* service.removablePackages).map((listed) => listed.packageName)).toEqual([
          "@acme/foo",
        ]);
        const draft = yield* Draft.Draft;
        yield* service.check;
        const committed = yield* draft.commit;
        // Absolute under the real root, though the repo was opened through the link.
        expect(committed.changes).toEqual([
          {
            _tag: "Update",
            path: path.join(yield* fs.realPath(real), "packages/foo/package.json"),
          },
          {
            _tag: "Create",
            path: path.join(yield* fs.realPath(real), "packages/foo/tsconfig.build.json"),
          },
        ]);
        expect(service.root).toBe(yield* fs.realPath(real));
        yield* service.check;
        expect((yield* draft.commit).changes).toEqual([]);
        expect(yield* (yield* Findings.Findings).reported).toEqual([]);
      }).pipe(
        Effect.provideServiceEffect(Findings.Findings, Findings.make),
        Effect.provideService(DryRun.DryRun, false),
        Effect.provide(Layer.merge(repo, DraftDisk.layer)),
      );
    }),
  );

  it.effect("checks each example in its package, maps errors back, and leaves nothing behind", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "repokit-docs-" }),
      );
      const greeter = [
        "/**",
        " * Greets.",
        " *",
        " * ```ts",
        ' * import { greet } from "@acme/a/Greeter"',
        " *",
        ' * const unused = greet("a")',
        " * ```",
        " *",
        " * ```ts",
        ' * import { hello } from "@acme/a/Greeter"',
        " * ```",
        " *",
        " * ```ts skip-check",
        " * notChecked(",
        " * ```",
        " */",
        "export const greet = (name: string): string => name;",
        "",
      ].join("\n");
      const util = [
        "/**",
        " * ```ts",
        ' * const n: number = "one"',
        " * ```",
        " */",
        "export const util = 1;",
        "",
      ].join("\n");
      const files: Record<string, string> = {
        "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
        "package.json": JSON.stringify({ name: "monorepo", private: true }),
        "packages/a/package.json": JSON.stringify({
          name: "@acme/a",
          type: "module",
          exports: { "./*": "./src/*.ts" },
        }),
        "packages/a/tsconfig.json": JSON.stringify({
          compilerOptions: {
            strict: true,
            noEmit: true,
            module: "nodenext",
            moduleResolution: "nodenext",
            allowImportingTsExtensions: true,
            noUnusedLocals: true,
            types: [],
          },
          include: ["src/**/*.ts"],
        }),
        "packages/a/src/Greeter.ts": greeter,
        "packages/a/src/deep/internal/Util.ts": util,
        "packages/a/.rk-docs-old/example-1.ts": "left by a killed run",
      };
      for (const [file, contents] of Object.entries(files)) {
        yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true });
        yield* fs.writeFileString(path.join(root, file), contents);
      }
      // As an install would link it: this Repo's own effect-tsgo, whose shim follows the link.
      yield* fs.makeDirectory(path.join(root, "node_modules/.bin"), { recursive: true });
      yield* fs.symlink(
        path.resolve(import.meta.dirname, "../../../node_modules/.bin/effect-tsgo"),
        path.join(root, "node_modules/.bin/effect-tsgo"),
      );

      const checked = yield* Effect.flatMap(Repo.Repo, (repo) =>
        repo.checkExamples({ compiler: ["effect-tsgo", "tsrs"] }),
      ).pipe(
        Effect.provide(
          Layer.merge(Repo.layerAt(root).pipe(Layer.provide(Toolchain.layer)), DraftDisk.layer),
        ),
      );
      expect(checked.packages).toEqual([
        { packageName: "@acme/a", packagePath: path.join(root, "packages/a"), examples: 3 },
      ]);
      expect(
        checked.failures.map(({ path: file, line, code }) => ({
          file: path.relative(root, file),
          line,
          code,
        })),
      ).toEqual([
        { file: "packages/a/src/Greeter.ts", line: 11, code: "TS2305" },
        { file: "packages/a/src/deep/internal/Util.ts", line: 3, code: "TS2322" },
      ]);
      const left = yield* fs.readDirectory(path.join(root, "packages/a"));
      expect(left.filter((entry) => entry.startsWith(".rk-docs-"))).toEqual([]);
    }),
  );

  it.effect("when the compiler can't run, fails naming it, and still leaves nothing behind", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "repokit-docs-" }),
      );
      const files: Record<string, string> = {
        "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
        "package.json": JSON.stringify({ name: "monorepo", private: true }),
        "packages/a/package.json": JSON.stringify({ name: "@acme/a", type: "module" }),
        "packages/a/tsconfig.json": JSON.stringify({ include: ["src/**/*.ts"] }),
        "packages/a/src/A.ts": "/**\n * ```ts\n * const a = 1\n * ```\n */\nexport const a = 1;\n",
      };
      for (const [file, contents] of Object.entries(files)) {
        yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true });
        yield* fs.writeFileString(path.join(root, file), contents);
      }
      // A compiler no Repo has, wherever the tests run: pnpm exec fails before any check.
      const error = yield* Effect.flatMap(Repo.Repo, (repo) =>
        repo.checkExamples({ compiler: ["no-such-compiler"] }),
      ).pipe(
        Effect.provide(
          Layer.merge(Repo.layerAt(root).pipe(Layer.provide(Toolchain.layer)), DraftDisk.layer),
        ),
        Effect.flip,
      );
      expect(error).toMatchObject({ _tag: "CompilerFailed", compiler: "no-such-compiler" });
      expect(error.message).toMatch(/^no-such-compiler exited [1-9]\d* .*is it installed\?/);
      const left = yield* fs.readDirectory(path.join(root, "packages/a"));
      expect(left.filter((entry) => entry.startsWith(".rk-docs-"))).toEqual([]);
    }),
  );
});
