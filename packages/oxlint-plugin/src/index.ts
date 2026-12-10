/**
 * repokit's lint rules, as the oxlint plugin `repokit`.
 *
 * Both rules keep packages apart: packages reach each other only by name, and
 * only when declared.
 *
 * @since 1.0.0
 */
import { definePlugin } from "vite-plus/lint/plugins";
import type { OxlintConfig } from "vite-plus/lint";
import * as NoRelativePackageImports from "./rules/no-relative-package-imports.ts";
import * as NoUndeclaredWorkspaceImports from "./rules/no-undeclared-workspace-imports.ts";

/**
 * The `repokit` plugin, with its rules under their names.
 *
 * **When to use**
 *
 * Use when a lint config loads the plugin itself. Most configs extend
 * `recommended` instead.
 *
 * @category utils
 * @since 1.0.0
 */
export default definePlugin({
  meta: { name: "repokit" },
  rules: {
    "no-relative-package-imports": NoRelativePackageImports.rule,
    "no-undeclared-workspace-imports": NoUndeclaredWorkspaceImports.rule,
  },
});

/**
 * An oxlint config that loads this package as the `repokit` plugin and turns
 * every rule on.
 *
 * **Example** (A Repo's lint config)
 *
 * ```ts
 * import type { OxlintConfig } from "vite-plus/lint"
 * import { recommended } from "@camocado/oxlint"
 *
 * export default { extends: [recommended] } satisfies OxlintConfig
 * ```
 *
 * @category configuration
 * @since 1.0.0
 */
export const recommended = {
  // Without this key, oxlint's extends turns its default plugins back on for a
  // Repo whose own config lists `plugins`. Empty adds none and removes none.
  plugins: [],
  jsPlugins: [{ name: "repokit", specifier: "@camocado/oxlint" }],
  rules: {
    // A relative import never leaves its package: packages reach each other by name.
    "repokit/no-relative-package-imports": "error",
    // A package in the Repo is imported only by a package whose package.json lists it.
    "repokit/no-undeclared-workspace-imports": "error",
  },
} satisfies OxlintConfig;
