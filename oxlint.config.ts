import { recommended } from "@effect/tsgo/oxlint-presets";
import type { OxlintConfig } from "vite-plus/lint";

/**
 * The one lint config. `vite.config.ts` imports it for `vpr check`, and editors
 * read it directly. The Effect rules need the Effect-patched Oxlint binding,
 * which `effect-tsgo` loads: the scripts run `effect-tsgo --tsrs-lint vp`, and
 * `.zed/settings.json` starts the language server as
 * `effect-tsgo --tsrs-lint oxlint --lsp`.
 */
export default {
  extends: [recommended],
  // Added to the preset's own plugins, which it keeps.
  plugins: ["import"],
  jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
  rules: {
    "vite-plus/prefer-vite-plus-imports": "error",
    // Owned here rather than in tsconfig: this is what Oxlint reads.
    "effecttsgo/effect-fn-opportunity": "error",
    // Modules never import each other in a cycle, inside a package or across packages.
    "import/no-cycle": "error",
  },
  overrides: [
    // CliKit imports nothing outside its own folder, so it stays a move away
    // from a package of its own: no parent directory, no workspace package.
    {
      files: ["packages/cli/src/clikit/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                regex: "^\\.\\./",
                message: "CliKit imports nothing outside packages/cli/src/clikit.",
              },
              {
                regex: "^@repo/",
                message: "CliKit imports nothing outside packages/cli/src/clikit.",
              },
            ],
          },
        ],
      },
    },
    {
      files: ["packages/cli/src/clikit/internal/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                regex: "^\\.\\./\\.\\./",
                message: "CliKit imports nothing outside packages/cli/src/clikit.",
              },
              {
                regex: "^@repo/",
                message: "CliKit imports nothing outside packages/cli/src/clikit.",
              },
            ],
          },
        ],
      },
    },
    {
      // A test reaches a package by its name, so the `exports` map holds for it too.
      files: ["**/test/**/*.ts", "**/*.test.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                regex: "^\\.{1,2}/(?:[^/]+/)*src(?:/|$)",
                message: "Import the package by its name and public modules, not a path into src/.",
              },
            ],
          },
        ],
      },
    },
  ],
  options: { typeAware: true, typeCheck: true },
} satisfies OxlintConfig;
