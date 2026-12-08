import { definePlugin } from "vite-plus/lint/plugins";
import * as NoRelativePackageImports from "./NoRelativePackageImports.ts";
import * as NoUndeclaredWorkspaceImports from "./NoUndeclaredWorkspaceImports.ts";

/**
 * This repo's lint rules, as the oxlint plugin `repo`. Both keep packages
 * apart: they reach each other only by name, and only when declared.
 */
export default definePlugin({
  meta: { name: "repo" },
  rules: {
    "no-relative-package-imports": NoRelativePackageImports.rule,
    "no-undeclared-workspace-imports": NoUndeclaredWorkspaceImports.rule,
  },
});
