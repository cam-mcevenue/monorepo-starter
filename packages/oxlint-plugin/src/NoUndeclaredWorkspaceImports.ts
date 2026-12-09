/**
 * The `no-undeclared-workspace-imports` rule: a package imports another
 * workspace package only when its own `package.json` lists it, or when it
 * imports itself.
 *
 * A workspace package is one named under the Repo's private or public scope, as
 * its settings give them. The root's devDependencies make some packages
 * resolvable from every directory, so resolving is no proof the import is
 * allowed.
 *
 * @since 1.0.0
 */
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import { type PackageListing, listingOf, ownerOf, repoScopesOf } from "./internal/packages.ts";
import { everySpecifier } from "./internal/specifiers.ts";

/** The package a bare scoped specifier names, such as `@camocado/clikit` for `@camocado/clikit/Style`. */
const scopedPackageOf = (specifier: string) => {
  const match = /^(@[^/]+)\/([^/]+)/.exec(specifier);
  return match === null ? undefined : { scope: match[1] ?? "", name: `${match[1]}/${match[2]}` };
};

/**
 * The rule, for a plugin's `rules`.
 *
 * @category rules
 * @since 1.0.0
 */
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
    let scopes: ReadonlySet<string> = new Set();
    return everySpecifier({
      onFile: () => {
        const dir = path.dirname(context.filename);
        const owner = ownerOf(dir);
        listing = owner === undefined ? undefined : listingOf(owner);
        scopes = repoScopesOf(dir);
      },
      check: (specifier, node) => {
        const scoped = scopedPackageOf(specifier);
        if (scoped === undefined || listing === undefined || !scopes.has(scoped.scope)) return;
        const { name } = scoped;
        if (listing.name === name || listing.listed.has(name)) return;
        context.report({ node, messageId: "undeclared", data: { specifier, name } });
      },
    });
  },
});
