/**
 * Editing a JSON file through the Draft, keeping its key order and layout.
 *
 * An edit parses the file as the run has left it, gives the value to a
 * function, and writes the result back the way the file was written: its
 * indent, its line endings, and whether it ends in a newline. Keys keep their
 * order, as `JSON.parse` and object spread keep it, so a key the edit doesn't
 * touch stays where it was and a new one goes last. Formatting inside a value,
 * such as a short array on one line, is the indent's once the file changes; an
 * edit that leaves the value as it was holds nothing.
 *
 * @since 1.0.0
 */
import * as Draft from "@camocado/clikit/Draft";
import { Effect, Schema } from "effect";
import { CliError } from "effect/cli";

/**
 * A file read as JSON that isn't.
 *
 * @category errors
 * @since 1.0.0
 */
export class InvalidJson extends Schema.TaggedError<
  InvalidJson,
  { readonly brand: unique symbol }
>()("InvalidJson", {
  /** The file, absolute. */
  path: Schema.String,
  /** What the parser reported. */
  problem: Schema.String,
}) {
  override get message() {
    return `${this.path} isn't valid JSON: ${this.problem}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** How a JSON file is written. */
interface Layout {
  /** One level of indent; empty for a file on one line. */
  readonly indent: string;
  readonly newline: "\n" | "\r\n";
  readonly finalNewline: boolean;
}

/** A file that holds `{}` or `[]` and nothing else, with no indent to learn from. */
const EMPTY_CONTAINER = /^\s*(\{\s*\}|\[\s*\])\s*$/;

const layoutOf = (text: string): Layout => {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const learnt = /^([ \t]+)\S/m.exec(text)?.[1];
  const oneLine = !text.trimEnd().includes("\n");
  return {
    indent: learnt ?? (oneLine && !EMPTY_CONTAINER.test(text) ? "" : "  "),
    newline,
    finalNewline: text.endsWith("\n"),
  };
};

const format = (json: Schema.Json, layout: Layout) => {
  const text = JSON.stringify(json, null, layout.indent).replaceAll("\n", layout.newline);
  return layout.finalNewline ? `${text}${layout.newline}` : text;
};

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json));

/**
 * Edits the JSON file at `path` through the Draft: `f` gets its value as the
 * run has left it, and what it returns is held as the file's new text, in the
 * file's own layout. Nothing is held when the value comes back as it was.
 *
 * **Example** (Bumping a manifest's version)
 *
 * ```ts
 * import * as Json from "@camocado/clikit-fs/Json"
 *
 * const bump = Json.edit("/repo/package.json", (json) =>
 *   typeof json === "object" && json !== null && !Array.isArray(json)
 *     ? { ...json, version: "1.1.0" }
 *     : json
 * )
 * ```
 *
 * @category editing
 * @since 1.0.0
 */
export const edit = Effect.fn("Json.edit")(function* (
  path: string,
  f: (json: Schema.Json) => Schema.Json,
) {
  const draft = yield* Draft.Draft;
  const text = yield* draft.readFileString(path);
  const json = yield* decode(text).pipe(
    Effect.mapError((error) => new InvalidJson({ path, problem: error.message })),
  );
  const next = f(json);
  if (JSON.stringify(next) !== JSON.stringify(json)) {
    yield* draft.writeFileString(path, format(next, layoutOf(text)));
  }
});
