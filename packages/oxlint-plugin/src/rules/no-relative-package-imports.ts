/**
 * The `no-relative-package-imports` rule: a relative import never leaves the
 * package it is written in.
 *
 * Packages reach each other by name, so a package's `exports` map holds for
 * every importer.
 *
 * For example, in `packages/repokit/src/Plan.ts` the rule reports an import of
 * `../../clikit/src/CliKit.ts`, which leaves repokit, and allows
 * `@camocado/clikit/CliKit`.
 *
 * @since 1.0.0
 */
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import { listingOf, ownerOf } from "../internal/packages.ts";
import { everySpecifier } from "../internal/specifiers.ts";

const isRelative = (specifier: string) => /^\.\.?(?:\/|$)/.test(specifier);

/**
 * The rule, for a plugin's `rules`.
 *
 * @category rules
 * @since 1.0.0
 */
export const rule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A relative import never leaves the package it is written in." },
    messages: {
      leavesPackage:
        "'{{specifier}}' leaves this package for {{target}}: import it by its package name instead{{name}}.",
    },
  },
  createOnce(context) {
    let from: string | undefined;
    return everySpecifier({
      onFile: () => {
        from = ownerOf(path.dirname(context.filename));
      },
      check: (specifier, node) => {
        if (!isRelative(specifier) || from === undefined) return;
        const resolved = path.resolve(path.dirname(context.filename), specifier);
        const target = ownerOf(path.dirname(resolved));
        if (target === from) return;
        // Read only here, on the way to a report, so an import that stays costs nothing.
        const name = target === undefined ? undefined : listingOf(target).name;
        context.report({
          node,
          messageId: "leavesPackage",
          data: {
            specifier,
            target: target === undefined ? "outside any package" : path.relative(from, target),
            name: name === undefined ? "" : ` (${name})`,
          },
        });
      },
    });
  },
});
