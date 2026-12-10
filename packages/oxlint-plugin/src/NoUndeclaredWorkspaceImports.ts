/**
 * The `no-undeclared-workspace-imports` rule: a package imports another
 * package in the Repo only when its own `package.json` lists it as a Repo
 * dependency, or when it imports itself.
 *
 * A package in the Repo is one its `pnpm-workspace.yaml` globs match, whatever
 * its scope. The root's devDependencies make some packages resolvable from
 * every directory, so resolving is no proof the import is allowed.
 *
 * @since 1.0.0
 */
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import { type PackageListing, listingOf, ownerOf, repoMembersOf } from "./internal/packages.ts";
import { everySpecifier } from "./internal/specifiers.ts";

/**
 * The package a bare specifier names, such as `@camocado/clikit` for
 * `@camocado/clikit/Style` or `tools` for `tools/bin`. Relative, absolute,
 * `#` and protocol specifiers name none.
 */
const packageNameOf = (specifier: string) =>
  /^(?:@[^/]+\/[^/]+|[^@./#][^/:]*)(?=\/|$)/.exec(specifier)?.[0];

/**
 * The rule, for a plugin's `rules`.
 *
 * @category rules
 * @since 1.0.0
 */
export const rule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A package in the Repo is imported only by a package that lists it." },
    messages: {
      undeclared:
        "'{{specifier}}' is not in this package's dependencies: add {{name}} to its package.json, or don't import it.",
    },
  },
  createOnce(context) {
    let listing: PackageListing | undefined;
    let members: ReadonlySet<string> = new Set();
    return everySpecifier({
      onFile: () => {
        const dir = path.dirname(context.filename);
        const owner = ownerOf(dir);
        listing = owner === undefined ? undefined : listingOf(owner);
        members = repoMembersOf(dir);
      },
      check: (specifier, node) => {
        const name = packageNameOf(specifier);
        if (name === undefined || listing === undefined || !members.has(name)) return;
        if (listing.name === name || listing.listed.has(name)) return;
        context.report({ node, messageId: "undeclared", data: { specifier, name } });
      },
    });
  },
});
