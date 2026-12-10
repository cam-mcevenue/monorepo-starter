import { describe, expect, it } from "@effect/vitest";
import * as DocExamples from "#src/internal/doc-examples";

/** A source file, one line per entry, as `examplesIn` reads it. */
const source = (...lines: ReadonlyArray<string>) => lines.join("\n");

describe("examplesIn", () => {
  it("takes a ts block from a doc comment, with the line its code starts on", () => {
    const text = source(
      "/**",
      " * Greets.",
      " *",
      " * ```ts",
      ' * import { greet } from "@acme/a/Greeter"',
      " *",
      " *   greet()",
      " * ```",
      " */",
      "export const greet = () => 1;",
    );
    expect(DocExamples.examplesIn(text)).toEqual([
      {
        line: 5,
        code: 'import { greet } from "@acme/a/Greeter"\n\n  greet()\n',
        indents: [3, 2, 3],
      },
    ]);
  });

  it("leaves out skip-check, other languages, and fences outside a doc comment", () => {
    const text = source(
      "/**",
      " * ```ts skip-check",
      " * doesNotCompile(",
      " * ```",
      " *",
      " * ```json",
      ' * { "a": 1 }',
      " * ```",
      " */",
      "const s = `",
      "```ts",
      "notAnExample()",
      "```",
      "`;",
      "// ```ts",
      "// alsoNot()",
      "// ```",
      "/*",
      " * ```ts",
      " * norThis()",
      " * ```",
      " */",
    );
    expect(DocExamples.examplesIn(text)).toEqual([]);
  });

  it("finds every example in a file, each from its own line, comments one-line or not", () => {
    const text = source(
      "/** One line. */",
      "export const a = 1;",
      "/**",
      " * ```ts",
      " * a",
      " * ```",
      " */",
      "export const b = 2;",
      "  /**",
      "   * ```ts",
      "   * b",
      "   * ```",
      "   */",
    );
    expect(DocExamples.examplesIn(text).map(({ line, code }) => ({ line, code }))).toEqual([
      { line: 5, code: "a\n" },
      { line: 11, code: "b\n" },
    ]);
  });
});

describe("failuresIn", () => {
  const example: DocExamples.Example = { line: 40, code: "a\nb\n", indents: [3, 5] };
  const written = new Map([
    ["/repo/pkg/.rk-docs-x/example-1.ts", { source: "/repo/pkg/src/A.ts", example }],
  ]);
  const resolve = (file: string) => (file.startsWith("/") ? file : `/repo/pkg/${file}`);

  it("maps each error in an example to its source line and column, continuation lines kept", () => {
    const output = [
      ".rk-docs-x/example-1.ts(2,7): error TS2322: Type 'string' is not assignable to type 'number'.",
      "  Type 'x' is missing 'y'.",
      ".rk-docs-x/example-1.ts(1,1): error TS2304: Cannot find name 'a'.",
      "",
      "Found 2 errors in the same file, starting at: .rk-docs-x/example-1.ts:2",
    ].join("\n");
    expect(
      DocExamples.failuresIn({
        output,
        resolve,
        written,
        project: "/repo/pkg/.rk-docs-x/tsconfig.json",
      }),
    ).toEqual([
      {
        path: "/repo/pkg/src/A.ts",
        line: 41,
        column: 12,
        code: "TS2322",
        message: "Type 'string' is not assignable to type 'number'.\n  Type 'x' is missing 'y'.",
      },
      {
        path: "/repo/pkg/src/A.ts",
        line: 40,
        column: 4,
        code: "TS2304",
        message: "Cannot find name 'a'.",
      },
    ]);
  });

  it("keeps an error outside the examples where it is, and one with no file on the config", () => {
    const output = [
      "src/B.ts(3,2): error TS1005: ';' expected.",
      "error TS5083: Cannot read file '/repo/pkg/tsconfig.json'.",
    ].join("\n");
    expect(
      DocExamples.failuresIn({
        output,
        resolve,
        written,
        project: "/repo/pkg/.rk-docs-x/tsconfig.json",
      }),
    ).toEqual([
      { path: "/repo/pkg/src/B.ts", line: 3, column: 2, code: "TS1005", message: "';' expected." },
      {
        path: "/repo/pkg/.rk-docs-x/tsconfig.json",
        line: 1,
        column: 1,
        code: "TS5083",
        message: "Cannot read file '/repo/pkg/tsconfig.json'.",
      },
    ]);
  });
});
