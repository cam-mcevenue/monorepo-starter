/**
 * The `no-extraneous-dependencies` rule: a file imports only packages its
 * package's `package.json` lists, and what a published package's `src/`
 * imports must install with it.
 *
 * REMOVE when oxlint ships `import/no-extraneous-dependencies`: turn that on
 * in `recommended` instead, and delete this module and its test. Oxlint had no
 * such rule as of 1.96.0. Its implementation, oxc-project/oxc#15703, was
 * closed unmerged on 2026-05-12 until the team settles how to read
 * `package.json` without slowing every lint run.
 *
 * Node resolves an import by walking up through every parent `node_modules`,
 * so whatever the Repo's root lists resolves from every package, listed or
 * not, and neither Node nor TypeScript reports it. It breaks once the package
 * is installed elsewhere. This follows eslint-plugin-import's rule of the same
 * name, with its defaults:
 *
 * - Every package a file imports is in its package's `package.json`, in any
 *   field. A file in no package, the package itself, and Node's built-ins are
 *   left alone.
 * - In a published package's `src/`, a package only in `devDependencies` may
 *   be imported for its types alone: `import type`, `export type` or
 *   `typeof import()`, which the compiler erases. Whoever installs the
 *   package gets its `dependencies` and `peerDependencies`, never its
 *   `devDependencies`. Tests and config files outside `src/` may import it as
 *   they like, and so may a package with `"private": true`, such as a Vite
 *   app: nobody installs it, and what it ships is its bundle.
 *
 * @since 1.0.0
 */
import { builtinModules } from "node:module";
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import { type PackageListing, listingOf, ownerOf } from "../internal/packages.ts";
import { everySpecifier } from "../internal/specifiers.ts";

/**
 * The package a bare specifier names, such as `@camocado/clikit` for
 * `@camocado/clikit/Style`, or `lodash` for `lodash/fp` and `lodash?raw`.
 * Relative, absolute, `#` and protocol specifiers, `node:fs` included, name
 * none.
 */
const packageNameOf = (specifier: string) =>
  /^(?:@[^/?]+\/[^/?]+|[^@./#?][^/:?]*)(?=[/?]|$)/.exec(specifier)?.[0];

const builtins = new Set(builtinModules);

/**
 * The rule, for a plugin's `rules`.
 *
 * @category rules
 * @since 1.0.0
 */
export const rule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "A file imports only packages its package.json lists, and a published package's src/ only those that install with it.",
    },
    messages: {
      unlisted:
        "'{{specifier}}' is not in this package's package.json: add {{name}} to it, or don't import it.",
      devOnly:
        "'{{specifier}}' is only in devDependencies, which don't install with this package: move {{name}} to dependencies or peerDependencies, or import only its types with `import type`.",
    },
  },
  createOnce(context) {
    let listing: PackageListing | undefined;
    let ships = false;
    return everySpecifier({
      onFile: () => {
        const owner = ownerOf(path.dirname(context.filename));
        listing = owner === undefined ? undefined : listingOf(owner);
        ships =
          owner !== undefined &&
          listing?.published === true &&
          path.relative(owner, context.filename).startsWith(`src${path.sep}`);
      },
      check: (specifier, node, typeOnly) => {
        const name = packageNameOf(specifier);
        if (name === undefined || listing === undefined) return;
        if (name === listing.name || builtins.has(name) || listing.shipped.has(name)) return;
        if (!listing.devOnly.has(name)) {
          context.report({ node, messageId: "unlisted", data: { specifier, name } });
        } else if (ships && !typeOnly) {
          context.report({ node, messageId: "devOnly", data: { specifier, name } });
        }
      },
    });
  },
});
