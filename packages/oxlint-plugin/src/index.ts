import { definePlugin } from "vite-plus/lint/plugins";
import type { OxlintConfig } from "vite-plus/lint";
import * as NoRelativePackageImports from "./NoRelativePackageImports.ts";
import * as NoUndeclaredWorkspaceImports from "./NoUndeclaredWorkspaceImports.ts";

/**
 * repokit's lint rules, as the oxlint plugin `repokit`. Both keep packages
 * apart: they reach each other only by name, and only when declared.
 */
export default definePlugin({
  meta: { name: "repokit" },
  rules: {
    "no-relative-package-imports": NoRelativePackageImports.rule,
    "no-undeclared-workspace-imports": NoUndeclaredWorkspaceImports.rule,
  },
});

/**
 * An oxlint config fragment that loads this package as `repokit` and turns
 * every rule on. A Repo's lint config lists it in `extends`.
 */
export const recommended = {
  // Without this key, oxlint's extends turns its default plugins back on for a
  // Repo whose own config lists `plugins`. Empty adds none and removes none.
  plugins: [],
  jsPlugins: [{ name: "repokit", specifier: "@repo/oxlint-plugin" }],
  rules: {
    // A relative import never leaves its package: packages reach each other by name.
    "repokit/no-relative-package-imports": "error",
    // A workspace package is imported only by a package whose package.json lists it.
    "repokit/no-undeclared-workspace-imports": "error",
  },
} satisfies OxlintConfig;
