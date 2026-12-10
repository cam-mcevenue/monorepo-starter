/**
 * The `ts` examples in a source file's doc comments, and the compiler's
 * report on them, mapped back to the lines they came from.
 */

/**
 * One example: the code of a ` ```ts ` block in a doc comment, with the
 * comment's leading `*` taken off each line.
 *
 * @internal
 */
export interface Example {
  /** The source line, from 1, that the example's first line of code is on. */
  readonly line: number;
  /** The code, one line per source line, ending in a newline. */
  readonly code: string;
  /** How many characters were taken off the front of each line, so columns map back. */
  readonly indents: ReadonlyArray<number>;
}

/** The fence that opens an example: `ts`, unless it says `skip-check`. */
const isExampleFence = (line: string) => /^```ts\s*$/.test(line);
/** Any opening fence, an example's or not, such as ` ```json ` or ` ```ts skip-check `. */
const isOpeningFence = (line: string) => /^```\S/.test(line);
const isClosingFence = (line: string) => /^```\s*$/.test(line);

/**
 * Every example in the doc comments (`/** … *\/`) of `text`, in order. A
 * block fenced ` ```ts skip-check `, or in any other language, is left out,
 * and so is a fence outside a doc comment.
 *
 * @internal
 */
export const examplesIn = (text: string): ReadonlyArray<Example> => {
  const examples: Array<Example> = [];
  /** The block being read, if any; `undefined` lines for one that isn't an example. */
  let block: { readonly start: number; readonly lines: Array<string> | undefined } | undefined;
  let indents: Array<number> = [];
  let inDoc = false;
  text.split("\n").forEach((raw, index) => {
    const opens = !inDoc && /^\s*\/\*\*(?!\/)/.test(raw);
    inDoc ||= opens;
    if (inDoc && !opens) {
      const prefix = /^\s*\*(?!\/) ?/.exec(raw)?.[0] ?? "";
      const line = raw.slice(prefix.length);
      if (block === undefined) {
        if (isOpeningFence(line)) {
          block = { start: index + 2, lines: isExampleFence(line) ? [] : undefined };
          indents = [];
        }
      } else if (isClosingFence(line)) {
        if (block.lines !== undefined) {
          examples.push({
            line: block.start,
            code: block.lines.map((l) => `${l}\n`).join(""),
            indents,
          });
        }
        block = undefined;
      } else if (block.lines !== undefined) {
        block.lines.push(line);
        indents.push(prefix.length);
      }
    }
    if (inDoc && raw.includes("*/")) {
      inDoc = false;
      block = undefined;
    }
  });
  return examples;
};

/**
 * One error the compiler reported, where a person fixes it.
 *
 * @internal
 */
export interface Failure {
  /** Absolute path of the file to fix: the source an example came from. */
  readonly path: string;
  /** From 1. */
  readonly line: number;
  /** From 1. */
  readonly column: number;
  /** Such as `TS2322`. */
  readonly code: string;
  /** The compiler's message, continuation lines included. */
  readonly message: string;
}

/** An example as it was written for the compiler, and the source it came from. */
export interface Written {
  /** Absolute path of the source file. */
  readonly source: string;
  readonly example: Example;
}

const located = /^(.+)\((\d+),(\d+)\): error (TS\d+): (.*)$/;
const unlocated = /^error (TS\d+): (.*)$/;

/**
 * The errors in `output`, the compiler's report under `--pretty false`. An
 * error in a written example is moved to the line and column it came from;
 * any other stays where it is, and one naming no file is put on `project`.
 *
 * @internal
 */
export const failuresIn = (options: {
  /** The compiler's report. */
  readonly output: string;
  /** A path as the compiler printed it, made absolute. */
  readonly resolve: (file: string) => string;
  /** Each example by the absolute path it was written to. */
  readonly written: ReadonlyMap<string, Written>;
  /** Absolute path of the config the compiler ran. */
  readonly project: string;
}): ReadonlyArray<Failure> => {
  const failures: Array<Failure> = [];
  for (const line of options.output.split("\n")) {
    const at = located.exec(line);
    const bare = at === null ? unlocated.exec(line) : null;
    if (at !== null) {
      const [, file = "", row = "1", col = "1", code = "", message = ""] = at;
      const path = options.resolve(file);
      const from = options.written.get(path);
      const rowNumber = Number(row);
      failures.push(
        from === undefined
          ? { path, line: rowNumber, column: Number(col), code, message }
          : {
              path: from.source,
              line: from.example.line + rowNumber - 1,
              column: Number(col) + (from.example.indents[rowNumber - 1] ?? 0),
              code,
              message,
            },
      );
    } else if (bare !== null) {
      const [, code = "", message = ""] = bare;
      failures.push({ path: options.project, line: 1, column: 1, code, message });
    } else if (/^\s/.test(line) && line.trim() !== "" && failures.length > 0) {
      const last = failures.pop();
      if (last !== undefined) {
        failures.push({ ...last, message: `${last.message}\n${line}` });
      }
    }
  }
  return failures;
};
