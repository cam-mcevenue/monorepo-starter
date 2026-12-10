import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "@effect/vitest";
import { RuleTester } from "vite-plus/lint/plugins-dev";

/**
 * The rule tester, on vitest, and paths inside the fixture Repo, whose
 * `pnpm-workspace.yaml` writes its globs every way a Repo may. Its members:
 * `@repo/app` lists `@repo/lib` in dependencies, `@repo/other` lists it in
 * devDependencies, and `@repo/lib`, `@test/pkg-c` (packages/forked), `tools`
 * and `@repo/inner` (nested/deep/inner) list nothing. `@repo/excluded` is
 * excluded by a `!` glob, and `@repo/stray` is matched by no glob. Only the
 * `package.json` and `pnpm-workspace.yaml` files exist; the rules read nothing
 * else from disk, so a test's file needs no file behind it.
 */
RuleTester.describe = describe;
RuleTester.it = it;

export const tester = new RuleTester();

/** A path inside the fixture Repo's root. */
export const inRepo = (...segments: ReadonlyArray<string>) =>
  path.join(import.meta.dirname, "fixtures", "repo", ...segments);

/** A path inside one of the fixture Repo's `packages/`. */
export const inPackages = (...segments: ReadonlyArray<string>) => inRepo("packages", ...segments);

/**
 * A fresh directory holding `files`, each path mapped to its text, with a
 * `package.json` named `@repo/importer` that lists nothing at `importer/`.
 * Gives a path inside that package. Without a `pnpm-workspace.yaml` among
 * `files`, it is outside any Repo.
 */
export const inImporter = (files: Readonly<Record<string, string>>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oxlint-plugin-"));
  const all = { ...files, "importer/package.json": JSON.stringify({ name: "@repo/importer" }) };
  for (const [file, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  return path.join(dir, "importer", "src", "index.ts");
};

/** A `package.json` named `name`. */
export const manifest = (name: string) => JSON.stringify({ name });
