import type { ESTree } from "vite-plus/lint/plugins";

/**
 * The package a bare specifier names, such as `@camocado/clikit` for
 * `@camocado/clikit/Style`, or `lodash` for `lodash/fp` and `lodash?raw`.
 * Relative, absolute, `#` and protocol specifiers, `node:fs` included, name
 * none.
 *
 * @internal
 */
export const packageNameOf = (specifier: string): string | undefined =>
  /^(?:@[^/?]+\/[^/?]+|[^@./#?][^/:?]*)(?=[/?]|$)/.exec(specifier)?.[0];

/**
 * Visitors that call `check` with every module specifier a file names as a
 * string literal: imports, re-exports, dynamic imports and `typeof import()`
 * types. `typeOnly` is true when the compiler erases the statement from what
 * it emits: `import type`, `export type`, and `typeof import()`. An inline
 * `import { type X }` is kept, as `verbatimModuleSyntax` keeps it. `onFile`
 * runs first, once per file.
 *
 * @internal
 */
export const everySpecifier = (options: {
  readonly onFile: () => void;
  readonly check: (specifier: string, node: ESTree.Node, typeOnly: boolean) => void;
}) => {
  const visit = (source: ESTree.Node | null | undefined, typeOnly: boolean) => {
    if (source?.type === "Literal" && typeof source.value === "string") {
      options.check(source.value, source, typeOnly);
    }
  };
  return {
    Program: options.onFile,
    ImportDeclaration: (node: ESTree.ImportDeclaration) =>
      visit(node.source, node.importKind === "type"),
    ExportAllDeclaration: (node: ESTree.ExportAllDeclaration) =>
      visit(node.source, node.exportKind === "type"),
    ExportNamedDeclaration: (node: ESTree.ExportNamedDeclaration) =>
      visit(node.source, node.exportKind === "type"),
    ImportExpression: (node: ESTree.ImportExpression) => visit(node.source, false),
    TSImportType: (node: ESTree.TSImportType) => visit(node.source, true),
  };
};
