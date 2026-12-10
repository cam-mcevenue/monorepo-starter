import * as NoExtraneousDependencies from "@camocado/oxlint/rules/no-extraneous-dependencies";
import { inPackage, tester } from "./tester.ts";

/** A package listing one package in each field. */
const app = inPackage({
  name: "@repo/app",
  dependencies: { effect: "catalog:effect", "@repo/lib": "workspace:*" },
  peerDependencies: { "vite-plus": "^1.7.0" },
  optionalDependencies: { fsevents: "^2.3.0" },
  devDependencies: { vitest: "catalog:tooling" },
});
const shipped = app("src", "index.ts");
const nested = app("src", "deep", "module.ts");
const testFile = app("test", "index.test.ts");
const configFile = app("vite.config.ts");

/** A public package listing a private one for its tests: no-private-imports reports it in src/. */
const withPrivateDev = inPackage(
  { name: "@acme/a", devDependencies: { "@repo/tooling": "workspace:*" } },
  { "@repo/tooling": { name: "@repo/tooling", private: true } },
)("src", "index.ts");

/** A private package, such as a Vite app, which nobody installs: what it ships is its bundle. */
const web = inPackage({
  name: "@repo/web",
  private: true,
  devDependencies: { effect: "catalog:effect" },
})("src", "main.ts");

tester.run("no-extraneous-dependencies", NoExtraneousDependencies.rule, {
  valid: [
    // Listed for what src/ ships, in any of the shipped fields, by subpath too.
    { code: `import { Effect } from "effect";`, filename: shipped },
    { code: `import * as Schema from "effect/Schema";`, filename: nested },
    { code: `import * as Lib from "@repo/lib/Lib";`, filename: shipped },
    { code: `import type { OxlintConfig } from "vite-plus/lint";`, filename: shipped },
    { code: `import "fsevents";`, filename: shipped },
    { code: `import text from "effect/README.md?raw";`, filename: shipped },
    // Itself, Node's built-ins, and specifiers that name no package.
    { code: `import * as Other from "@repo/app/Other";`, filename: shipped },
    { code: `import * as fs from "node:fs";`, filename: shipped },
    { code: `import * as fs from "fs/promises";`, filename: shipped },
    { code: `import * as Format from "./format.ts";`, filename: shipped },
    { code: `import * as Internal from "#src/internal/x";`, filename: shipped },
    // Outside src/, a devDependency is listed enough.
    { code: `import { describe } from "vitest";`, filename: testFile },
    { code: `import { defineConfig } from "vitest/config";`, filename: configFile },
    // In src/, a devDependency's types only: the import is erased from what ships.
    { code: `import type { TestContext } from "vitest";`, filename: shipped },
    { code: `export type { TestContext } from "vitest";`, filename: shipped },
    { code: `export type * from "vitest";`, filename: shipped },
    { code: `export type Vitest = typeof import("vitest");`, filename: shipped },
    // A private package is never installed, so in its src/ a devDependency is listed enough.
    { code: `import { Effect } from "effect";`, filename: web },
    // A private devDependency in src/ is no-private-imports' to report, with its own advice.
    { code: `import * as Tooling from "@repo/tooling";`, filename: withPrivateDev },
    // A file in no package is left alone.
    { code: `import _ from "lodash";`, filename: inPackage(undefined)("src", "index.ts") },
  ],
  invalid: [
    {
      code: `import _ from "lodash";`,
      filename: web,
      errors: [{ messageId: "unlisted", data: { specifier: "lodash", name: "lodash" } }],
    },
    {
      code: `import _ from "lodash";`,
      filename: shipped,
      errors: [{ messageId: "unlisted", data: { specifier: "lodash", name: "lodash" } }],
    },
    {
      code: `import * as Fp from "lodash/fp";`,
      filename: testFile,
      errors: [{ messageId: "unlisted", data: { specifier: "lodash/fp", name: "lodash" } }],
    },
    {
      code: `import { recommended } from "@camocado/oxlint";`,
      filename: configFile,
      errors: [
        {
          messageId: "unlisted",
          data: { specifier: "@camocado/oxlint", name: "@camocado/oxlint" },
        },
      ],
    },
    {
      code: `import text from "lodash?raw";`,
      filename: shipped,
      errors: [{ messageId: "unlisted", data: { specifier: "lodash?raw", name: "lodash" } }],
    },
    {
      code: `export type Fp = typeof import("lodash/fp");`,
      filename: shipped,
      errors: [{ messageId: "unlisted" }],
    },
    {
      code: `import { describe } from "vitest";`,
      filename: shipped,
      errors: [{ messageId: "devOnly", data: { specifier: "vitest", name: "vitest" } }],
    },
    {
      // An inline `type` keeps the import: verbatimModuleSyntax emits `import {} from "vitest"`.
      code: `import { type TestContext } from "vitest";`,
      filename: nested,
      errors: [{ messageId: "devOnly" }],
    },
    {
      code: `const vitest = await import("vitest");`,
      filename: shipped,
      errors: [{ messageId: "devOnly" }],
    },
    {
      code: `export * from "vitest";`,
      filename: shipped,
      errors: [{ messageId: "devOnly" }],
    },
    {
      code: `export { describe } from "vitest";`,
      filename: shipped,
      errors: [{ messageId: "devOnly" }],
    },
  ],
});
