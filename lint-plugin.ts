import * as fs from "node:fs";
import * as path from "node:path";
import { type ESTree, definePlugin, defineRule } from "vite-plus/lint/plugins";

/**
 * This repo's own lint rules, loaded by `oxlint.config.ts` as the `repo` plugin.
 * Both keep packages apart: they reach each other only by name, and only when
 * declared. A package is the nearest directory with a `package.json`, so a
 * package nested in another, such as a template, is its own.
 *
 * `no-relative-package-imports`: a relative import never leaves its package,
 * so a package's `exports` map holds for every importer.
 *
 * `no-undeclared-workspace-imports`: a package imports another workspace
 * package (`@repo/*`) only when its own `package.json` lists it, or when it
 * imports itself. The root's devDependencies make some packages resolvable
 * from every directory, so resolving is no proof the import is allowed.
 */

/** Directory → the package directory that owns it, filled as files are linted. */
const owners = new Map<string, string | undefined>();

const ownerOf = (dir: string): string | undefined => {
  if (owners.has(dir)) return owners.get(dir);
  const parent = path.dirname(dir);
  const owner = fs.existsSync(path.join(dir, "package.json"))
    ? dir
    : parent === dir
      ? undefined
      : ownerOf(parent);
  owners.set(dir, owner);
  return owner;
};

/** What the rules read of a `package.json`: its name, and every package it lists. */
interface Manifest {
  readonly name: string | undefined;
  readonly listed: ReadonlySet<string>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Package directory → its manifest, read once. */
const manifests = new Map<string, Manifest>();

const manifestOf = (dir: string): Manifest => {
  const cached = manifests.get(dir);
  if (cached !== undefined) return cached;
  const json: unknown = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const fields = isRecord(json) ? json : {};
  const name = fields["name"];
  const manifest: Manifest = {
    name: typeof name === "string" ? name : undefined,
    listed: new Set(
      ["dependencies", "peerDependencies", "devDependencies"].flatMap((field) => {
        const dependencies = fields[field];
        return isRecord(dependencies) ? Object.keys(dependencies) : [];
      }),
    ),
  };
  manifests.set(dir, manifest);
  return manifest;
};

/** The package a bare `@repo/*` specifier names, such as `@repo/clikit` for `@repo/clikit/Message`. */
const workspacePackageOf = (specifier: string) => /^(@repo\/[^/]+)/.exec(specifier)?.[1];

const isRelative = (specifier: string) => /^\.\.?(?:\/|$)/.test(specifier);

/**
 * Visitors that call `check` with every module specifier a file names as a
 * string literal: imports, re-exports, dynamic imports and `typeof import()`
 * types. `onFile` runs first, once per file.
 */
const everySpecifier = (options: {
  readonly onFile: () => void;
  readonly check: (specifier: string, node: ESTree.Node) => void;
}) => {
  const visit = (source: ESTree.Node | null | undefined) => {
    if (source?.type === "Literal" && typeof source.value === "string") {
      options.check(source.value, source);
    }
  };
  return {
    Program: options.onFile,
    ImportDeclaration: (node: ESTree.ImportDeclaration) => visit(node.source),
    ExportAllDeclaration: (node: ESTree.ExportAllDeclaration) => visit(node.source),
    ExportNamedDeclaration: (node: ESTree.ExportNamedDeclaration) => visit(node.source),
    ImportExpression: (node: ESTree.ImportExpression) => visit(node.source),
    TSImportType: (node: ESTree.TSImportType) => visit(node.source),
  };
};

const noRelativePackageImports = defineRule({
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

const noUndeclaredWorkspaceImports = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A workspace package is imported only by a package that lists it." },
    messages: {
      undeclared:
        "'{{specifier}}' is not in this package's dependencies: add {{name}} to its package.json, or don't import it.",
    },
  },
  createOnce(context) {
    let manifest: Manifest | undefined;
    return everySpecifier({
      onFile: () => {
        const owner = ownerOf(path.dirname(context.filename));
        manifest = owner === undefined ? undefined : manifestOf(owner);
      },
      check: (specifier, node) => {
        const name = workspacePackageOf(specifier);
        if (name === undefined || manifest === undefined) return;
        if (manifest.name === name || manifest.listed.has(name)) return;
        context.report({ node, messageId: "undeclared", data: { specifier, name } });
      },
    });
  },
});

export default definePlugin({
  meta: { name: "repo" },
  rules: {
    "no-relative-package-imports": noRelativePackageImports,
    "no-undeclared-workspace-imports": noUndeclaredWorkspaceImports,
  },
});
