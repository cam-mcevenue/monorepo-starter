import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import { ownerOf } from "./internal/packages.ts";
import { everySpecifier } from "./internal/specifiers.ts";

/**
 * `no-relative-package-imports`: a relative import never leaves the package
 * it is written in. Packages reach each other by name, so a package's
 * `exports` map holds for every importer.
 */

const isRelative = (specifier: string) => /^\.\.?(?:\/|$)/.test(specifier);

export const rule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A relative import never leaves the package it is written in." },
    messages: {
      leavesPackage:
        "'{{specifier}}' leaves this package for {{target}}: import it by its package name instead.",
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
        context.report({
          node,
          messageId: "leavesPackage",
          data: {
            specifier,
            target: target === undefined ? "outside any package" : path.relative(from, target),
          },
        });
      },
    });
  },
});
