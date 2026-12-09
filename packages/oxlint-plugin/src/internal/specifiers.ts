import type { ESTree } from "vite-plus/lint/plugins";

/**
 * Visitors that call `check` with every module specifier a file names as a
 * string literal: imports, re-exports, dynamic imports and `typeof import()`
 * types. `onFile` runs first, once per file.
 *
 * @internal
 */
export const everySpecifier = (options: {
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
