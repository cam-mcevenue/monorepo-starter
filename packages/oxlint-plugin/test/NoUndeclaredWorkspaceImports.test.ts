import * as NoUndeclaredWorkspaceImports from "@camocado/oxlint/NoUndeclaredWorkspaceImports";
import { inFixture, inRepo, outsideAnyRepo, tester } from "./tester.ts";

const libFile = inFixture("lib", "src", "Lib.ts");

tester.run("no-undeclared-workspace-imports", NoUndeclaredWorkspaceImports.rule, {
  valid: [
    {
      code: `import * as Lib from "@repo/lib/Lib";`,
      filename: inFixture("app", "src", "index.ts"),
    },
    {
      code: `import * as Lib from "@repo/lib";`,
      filename: inFixture("other", "test", "lib.test.ts"),
    },
    {
      code: `import * as Lib from "@repo/lib/Lib";`,
      filename: inFixture("lib", "test", "Lib.test.ts"),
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
    {
      code: `import * as Lib from "@repo/lib";`,
      filename: outsideAnyRepo("src", "index.ts"),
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
      code: `export type App = typeof import("@repo/app");`,
      filename: libFile,
      errors: [{ messageId: "undeclared" }],
    },
  ],
});
