import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "@effect/vitest";
import { RuleTester } from "vite-plus/lint/plugins-dev";

/**
 * The rule tester, on vitest, and two ways to place a test's file. The rules
 * read only `package.json` files from disk, so a test's file needs no file
 * behind it.
 */
RuleTester.describe = describe;
RuleTester.it = it;

export const tester = new RuleTester();

/**
 * A path inside one of the fixture's packages: `app` and `lib`, side by side
 * in `fixtures/repo/packages`.
 */
export const inPackages = (...segments: ReadonlyArray<string>) =>
  path.join(import.meta.dirname, "fixtures", "repo", "packages", ...segments);

/**
 * A package with `manifest` as its `package.json`, in a fresh directory, or
 * no `package.json` at all when `manifest` is `undefined`. Each of `linked` is
 * a package's manifest in its `node_modules`, where pnpm links what it lists.
 * Gives a path inside it.
 */
export const inPackage = (
  manifest: object | undefined,
  linked: Readonly<Record<string, object>> = {},
) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oxlint-plugin-"));
  if (manifest !== undefined) {
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(manifest));
  }
  for (const [name, linkedManifest] of Object.entries(linked)) {
    const linkedDir = path.join(dir, "node_modules", name);
    fs.mkdirSync(linkedDir, { recursive: true });
    fs.writeFileSync(path.join(linkedDir, "package.json"), JSON.stringify(linkedManifest));
  }
  return (...segments: ReadonlyArray<string>) => path.join(dir, ...segments);
};
