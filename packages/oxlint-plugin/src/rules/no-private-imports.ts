/**
 * The `no-private-imports` rule: a public package's `src/` imports no private
 * package.
 *
 * A public package ships its modules as the compiler emits them, not as a
 * bundle, so every import in its `src/` still names its package once
 * installed, types included: an `import type` the `.js` drops can stay in the
 * `.d.ts`. Inside the Repo, pnpm links a private package to its source and
 * the import works; installed from npm, the private package isn't there to
 * resolve. The rule reports each import of a package with `"private": true`,
 * whichever field lists it.
 *
 * A package is found where pnpm links it, in the importer's `node_modules`.
 * A package the importer doesn't list has no link there, so the rule is
 * silent about it, and `no-extraneous-dependencies` reports it unlisted.
 *
 * @since 1.0.0
 */
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import { linkedListingOf, listingOf, ownerOf, ships } from "../internal/packages.ts";
import { everySpecifier, packageNameOf } from "../internal/specifiers.ts";

/**
 * The rule, for a plugin's `rules`.
 *
 * @category rules
 * @since 1.0.0
 */
export const rule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A public package's src/ imports no private package." },
    messages: {
      private:
        "imports private package {{name}}, which consumers of {{importer}} can't install; make {{name}} public, or move the code into {{importer}}.",
    },
  },
  createOnce(context) {
    let importer: { readonly owner: string; readonly name: string } | undefined;
    return everySpecifier({
      onFile: () => {
        const owner = ownerOf(path.dirname(context.filename));
        const listing = owner === undefined ? undefined : listingOf(owner);
        importer =
          owner !== undefined &&
          listing?.name !== undefined &&
          ships({ owner, listing, filename: context.filename })
            ? { owner, name: listing.name }
            : undefined;
      },
      check: (specifier, node) => {
        const name = packageNameOf(specifier);
        if (importer === undefined || name === undefined) return;
        if (linkedListingOf({ owner: importer.owner, name })?.published === false) {
          context.report({ node, messageId: "private", data: { name, importer: importer.name } });
        }
      },
    });
  },
});
