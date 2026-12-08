import * as path from "node:path";
import { describe, it } from "@effect/vitest";
import { RuleTester } from "vite-plus/lint/plugins-dev";

/**
 * The rule tester, on vitest, and a path inside the fixture packages: `app`
 * lists `@repo/lib` in dependencies, `other` lists it in devDependencies, and
 * `lib` lists nothing. Only their `package.json` files exist; the rules read
 * nothing else from disk, so a test's file needs no file behind it.
 */
RuleTester.describe = describe;
RuleTester.it = it;

export const tester = new RuleTester();

export const inFixture = (...segments: ReadonlyArray<string>) =>
  path.join(import.meta.dirname, "fixtures", "packages", ...segments);
