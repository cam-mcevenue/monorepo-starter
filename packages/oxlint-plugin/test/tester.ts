import * as path from "node:path";
import { describe, it } from "@effect/vitest";
import { RuleTester } from "vite-plus/lint/plugins-dev";

/**
 * The rule tester, on vitest, and paths inside two fixture Repos. In `repo`,
 * whose settings give the public scope `@acme` and leave the private scope
 * at `@repo`: `app` lists `@repo/lib` in dependencies, `other` lists it in
 * devDependencies, and `lib` lists nothing. In `custom`, whose private scope
 * is `@internal`: `app` lists nothing. Only the `package.json` and
 * `pnpm-workspace.yaml` files exist; the rules read nothing else from disk,
 * so a test's file needs no file behind it.
 */
RuleTester.describe = describe;
RuleTester.it = it;

export const tester = new RuleTester();

export const inFixture = (...segments: ReadonlyArray<string>) =>
  path.join(import.meta.dirname, "fixtures", "repo", "packages", ...segments);

export const inCustomFixture = (...segments: ReadonlyArray<string>) =>
  path.join(import.meta.dirname, "fixtures", "custom", "packages", ...segments);
