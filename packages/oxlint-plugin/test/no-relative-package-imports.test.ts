import * as NoRelativePackageImports from "@camocado/oxlint/rules/no-relative-package-imports";
import * as path from "node:path";
import { inPackage, inPackages, tester } from "./tester.ts";

const appFile = inPackages("app", "src", "index.ts");

/** A package whose package.json has no name, and a directory in no package, beside it. */
const nameless = inPackage({})("src", "index.ts");
const outside = inPackage(undefined)("outside.ts");
const relativeTo = (file: string) => path.relative(path.dirname(nameless), file);
const fromApp = (file: string) => path.relative(path.dirname(appFile), file);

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
      errors: [
        {
          message:
            "'../../lib/src/Lib.ts' leaves this package for ../lib: import it by its package name instead (@repo/lib).",
        },
      ],
    },
    {
      code: `import * as Outside from "${relativeTo(outside)}";`,
      filename: nameless,
      errors: [
        {
          message: `'${relativeTo(outside)}' leaves this package for outside any package: import it by its package name instead.`,
        },
      ],
    },
    {
      code: `import * as Nameless from "${fromApp(nameless)}";`,
      filename: appFile,
      errors: [
        {
          message: `'${fromApp(nameless)}' leaves this package for ${path.relative(inPackages("app"), path.dirname(path.dirname(nameless)))}: import it by its package name instead.`,
        },
      ],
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
