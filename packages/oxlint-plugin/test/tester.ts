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
export const inFixture = (...segments: ReadonlyArray<string>) => inRepo("packages", ...segments);

/**
 * A path inside a package named `@repo/app`, listing nothing, in a fresh
 * directory outside any Repo.
 */
export const outsideAnyRepo = (...segments: ReadonlyArray<string>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oxlint-plugin-"));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "@repo/app" }));
  return path.join(dir, ...segments);
};
