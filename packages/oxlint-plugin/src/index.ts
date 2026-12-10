/**
 * repokit's lint rules, as the oxlint plugin `repokit`.
 *
 * The rules keep packages apart: packages reach each other only by name, only
 * when declared, and a public package never through a private one.
 *
 * @since 1.0.0
 */
import { definePlugin } from "vite-plus/lint/plugins";
import type { OxlintConfig } from "vite-plus/lint";
import * as NoRelativePackageImports from "./rules/no-relative-package-imports.ts";
import * as NoExtraneousDependencies from "./rules/no-extraneous-dependencies.ts";
import * as NoPrivateImports from "./rules/no-private-imports.ts";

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
    "no-extraneous-dependencies": NoExtraneousDependencies.rule,
    "no-private-imports": NoPrivateImports.rule,
    "no-relative-package-imports": NoRelativePackageImports.rule,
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
    // A file imports only packages its package.json lists, and a published package's src/
    // only those that install with it.
    "repokit/no-extraneous-dependencies": "error",
    // A public package's src/ imports no private package: consumers can't install it.
    "repokit/no-private-imports": "error",
  },
} satisfies OxlintConfig;
