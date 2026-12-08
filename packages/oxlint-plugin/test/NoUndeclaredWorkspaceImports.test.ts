import * as NoUndeclaredWorkspaceImports from "@repo/oxlint-plugin/NoUndeclaredWorkspaceImports";
import { inCustomFixture, inFixture, tester } from "./tester.ts";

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
    { code: `import { Effect } from "effect";`, filename: inFixture("lib", "src", "Lib.ts") },
    {
      code: `import * as Other from "@elsewhere/other";`,
      filename: inFixture("lib", "src", "Lib.ts"),
    },
    {
      code: `import * as Lib from "@repo/lib";`,
      filename: inCustomFixture("app", "src", "index.ts"),
    },
  ],
  invalid: [
    {
      code: `import * as App from "@repo/app/App";`,
      filename: inFixture("lib", "src", "Lib.ts"),
      errors: [
        { messageId: "undeclared", data: { specifier: "@repo/app/App", name: "@repo/app" } },
      ],
    },
    {
      code: `import * as Ui from "@acme/ui";`,
      filename: inFixture("lib", "src", "Lib.ts"),
      errors: [{ messageId: "undeclared", data: { specifier: "@acme/ui", name: "@acme/ui" } }],
    },
    {
      code: `import * as Lib from "@internal/lib";`,
      filename: inCustomFixture("app", "src", "index.ts"),
      errors: [{ messageId: "undeclared" }],
    },
    {
      code: `export type App = typeof import("@repo/app");`,
      filename: inFixture("lib", "src", "Lib.ts"),
      errors: [{ messageId: "undeclared" }],
    },
  ],
});
