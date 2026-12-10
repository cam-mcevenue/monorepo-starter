import * as NoUndeclaredWorkspaceImports from "@camocado/oxlint/rules/no-undeclared-workspace-imports";
import { inImporter, inPackages, inRepo, manifest, tester } from "./tester.ts";

const libFile = inPackages("lib", "src", "Lib.ts");

tester.run("no-undeclared-workspace-imports", NoUndeclaredWorkspaceImports.rule, {
  valid: [
    {
      code: `import * as Lib from "@repo/lib/Lib";`,
      filename: inPackages("app", "src", "index.ts"),
    },
    {
      code: `import * as Lib from "@repo/lib";`,
      filename: inPackages("other", "test", "lib.test.ts"),
    },
    {
      code: `import * as Lib from "@repo/lib/Lib";`,
      filename: inPackages("lib", "test", "Lib.test.ts"),
    },
    { code: `import * as Tools from "tools/bin";`, filename: inRepo("tools", "src", "index.ts") },
    { code: `import { Effect } from "effect";`, filename: libFile },
    { code: `import * as fs from "node:fs";`, filename: libFile },
    { code: `import * as Format from "./format.ts";`, filename: libFile },
    { code: `import * as Other from "@elsewhere/other";`, filename: libFile },
    // In the Repo's scopes, but no member has the name.
    { code: `import * as Ui from "@acme/ui";`, filename: libFile },
    { code: `import * as Gone from "@repo/gone";`, filename: libFile },
    // Has a package.json, but no glob matches it, or a `!` glob excludes it.
    { code: `import * as Stray from "@repo/stray";`, filename: libFile },
    { code: `import * as Excluded from "@repo/excluded";`, filename: libFile },
    // A catalog entry under the packages: list is not a glob.
    { code: `import * as Catalog from "tools-in-a-catalog";`, filename: libFile },
    // Outside any Repo, a package that would be in one is not reported.
    {
      code: `import * as Lib from "@repo/lib";`,
      filename: inImporter({ "lib/package.json": manifest("@repo/lib") }),
    },
    // An empty pnpm-workspace.yaml globs no packages.
    {
      code: `import * as Lib from "lib";`,
      filename: inImporter({ "pnpm-workspace.yaml": "", "lib/package.json": manifest("lib") }),
    },
    // pnpm finds no package under node_modules, bower_components or a dot directory.
    {
      code: `import * as A from "a"; import * as B from "b"; import * as C from "c";`,
      filename: inImporter({
        "pnpm-workspace.yaml": `packages:\n  - "pk/**"\n`,
        "pk/node_modules/a/package.json": manifest("a"),
        "pk/bower_components/b/package.json": manifest("b"),
        "pk/.c/package.json": manifest("c"),
      }),
    },
  ],
  invalid: [
    {
      code: `import * as App from "@repo/app/App";`,
      filename: libFile,
      errors: [
        { messageId: "undeclared", data: { specifier: "@repo/app/App", name: "@repo/app" } },
      ],
    },
    {
      code: `import * as PkgC from "@test/pkg-c";`,
      filename: libFile,
      errors: [
        { messageId: "undeclared", data: { specifier: "@test/pkg-c", name: "@test/pkg-c" } },
      ],
    },
    {
      code: `import * as Sub from "@test/pkg-c/sub";`,
      filename: libFile,
      errors: [
        { messageId: "undeclared", data: { specifier: "@test/pkg-c/sub", name: "@test/pkg-c" } },
      ],
    },
    {
      code: `import * as Tools from "tools";`,
      filename: libFile,
      errors: [{ messageId: "undeclared", data: { specifier: "tools", name: "tools" } }],
    },
    {
      code: `import * as Bin from "tools/bin";`,
      filename: libFile,
      errors: [{ messageId: "undeclared", data: { specifier: "tools/bin", name: "tools" } }],
    },
    {
      code: `import * as Inner from "@repo/inner";`,
      filename: libFile,
      errors: [
        { messageId: "undeclared", data: { specifier: "@repo/inner", name: "@repo/inner" } },
      ],
    },
    {
      code: `import * as A from "a";`,
      filename: inImporter({
        "pnpm-workspace.yaml": `packages:\n- pk/*\n`,
        "pk/a/package.json": manifest("a"),
      }),
      errors: [{ messageId: "undeclared", data: { specifier: "a", name: "a" } }],
    },
    {
      code: `import * as B from "b";`,
      filename: inImporter({
        "pnpm-workspace.yaml": `packages: [pk/a, "pk/b"] # flow\n`,
        "pk/b/package.json": manifest("b"),
      }),
      errors: [{ messageId: "undeclared", data: { specifier: "b", name: "b" } }],
    },
    {
      code: `import * as A from "a"; import * as B from "b";`,
      filename: inImporter({
        "pnpm-workspace.yaml": `packages:\n  - "{x,y}/[ab]"\n`,
        "x/a/package.json": manifest("a"),
        "y/b/package.json": manifest("b"),
      }),
      errors: [{ messageId: "undeclared" }, { messageId: "undeclared" }],
    },
    {
      code: `import * as Its from "its";`,
      filename: inImporter({
        "pnpm-workspace.yaml": `packages:\n  - 'it''s/*'\n`,
        "it's/its/package.json": manifest("its"),
      }),
      errors: [{ messageId: "undeclared", data: { specifier: "its", name: "its" } }],
    },
    {
      code: `export type App = typeof import("@repo/app");`,
      filename: libFile,
      errors: [{ messageId: "undeclared" }],
    },
  ],
});
