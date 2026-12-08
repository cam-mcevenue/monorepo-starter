import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import { type PackageListing, listingOf, ownerOf } from "./internal/packages.ts";
import { everySpecifier } from "./internal/specifiers.ts";

/**
 * `no-undeclared-workspace-imports`: a package imports another workspace
 * package (`@repo/*`) only when its own `package.json` lists it, or when it
 * imports itself. The root's devDependencies make some packages resolvable
 * from every directory, so resolving is no proof the import is allowed.
 */

/** The package a bare `@repo/*` specifier names, such as `@repo/clikit` for `@repo/clikit/Message`. */
const workspacePackageOf = (specifier: string) => /^(@repo\/[^/]+)/.exec(specifier)?.[1];

export const rule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A workspace package is imported only by a package that lists it." },
    messages: {
      undeclared:
        "'{{specifier}}' is not in this package's dependencies: add {{name}} to its package.json, or don't import it.",
    },
  },
  createOnce(context) {
    let listing: PackageListing | undefined;
    return everySpecifier({
      onFile: () => {
        const owner = ownerOf(path.dirname(context.filename));
        listing = owner === undefined ? undefined : listingOf(owner);
      },
      check: (specifier, node) => {
        const name = workspacePackageOf(specifier);
        if (name === undefined || listing === undefined) return;
        if (listing.name === name || listing.listed.has(name)) return;
        context.report({ node, messageId: "undeclared", data: { specifier, name } });
      },
    });
  },
});
