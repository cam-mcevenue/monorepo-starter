import * as NoRelativePackageImports from "@camocado/oxlint/rules/no-relative-package-imports";
import { inPackages, tester } from "./tester.ts";

const appFile = inPackages("app", "src", "index.ts");

tester.run("no-relative-package-imports", NoRelativePackageImports.rule, {
  valid: [
    { code: `import * as Format from "./format.ts";`, filename: appFile },
    { code: `import pkg from "../package.json" with { type: "json" };`, filename: appFile },
    {
      code: `import * as Deep from "../../app/src/internal/deep.ts";`,
      filename: inPackages("app", "src", "nested", "file.ts"),
    },
    { code: `import * as Lib from "@repo/lib/Lib";`, filename: appFile },
    { code: `import * as fs from "node:fs";`, filename: appFile },
  ],
  invalid: [
    {
      code: `import * as Lib from "../../lib/src/Lib.ts";`,
      filename: appFile,
      errors: [{ messageId: "leavesPackage" }],
    },
    {
      code: `export * from "../../lib/src/Lib.ts";`,
      filename: appFile,
      errors: [{ messageId: "leavesPackage" }],
    },
    {
      code: `export { lib } from "../../lib/src/Lib.ts";`,
      filename: appFile,
      errors: [{ messageId: "leavesPackage" }],
    },
    {
      code: `const lib = await import("../../lib/src/Lib.ts");`,
      filename: appFile,
      errors: [{ messageId: "leavesPackage" }],
    },
    {
      code: `export type Lib = typeof import("../../lib/src/Lib.ts");`,
      filename: appFile,
      errors: [{ messageId: "leavesPackage" }],
    },
  ],
});
