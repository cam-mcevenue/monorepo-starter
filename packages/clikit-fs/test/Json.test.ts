import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as DraftTesting from "@camocado/clikit/DraftTesting";
import * as Json from "@camocado/clikit-fs/Json";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";

/**
 * JSON editing on its own, over CliKit's in-memory Draft: the text an edit
 * leaves in the file, and when it holds nothing.
 */

const MANIFEST = "/repo/package.json";

const manifest = [
  "{",
  '  "name": "widget",',
  '  "version": "1.0.0",',
  '  "scripts": {',
  '    "build": "tsrs",',
  '    "test": "vp test"',
  "  },",
  '  "private": true',
  "}",
  "",
].join("\n");

/** Edits `text`, held at `MANIFEST`, with `f`; the file's text afterwards. */
const edited = (text: string, f: (json: Schema.Json) => Schema.Json) =>
  Effect.gen(function* () {
    yield* Json.edit(MANIFEST, f);
    return yield* Effect.flatMap(Draft.Draft, (draft) => draft.readFileString(MANIFEST));
  }).pipe(Effect.provide(DraftTesting.layerMemory({ files: { [MANIFEST]: text } })));

const isObject = (json: Schema.Json): json is Schema.JsonObject =>
  typeof json === "object" && json !== null && !Array.isArray(json);

/** Sets `key` on an object, leaving any other value alone. */
const set = (key: string, value: Schema.Json) => (json: Schema.Json) =>
  isObject(json) ? { ...json, [key]: value } : json;

describe("a JSON edit", () => {
  it.effect("keeps every untouched key where it was, and adds a new one last", () =>
    Effect.gen(function* () {
      const text = yield* edited(manifest, (json) =>
        isObject(json) ? { ...json, version: "1.1.0", type: "module" } : json,
      );
      expect(text).toBe(
        [
          "{",
          '  "name": "widget",',
          '  "version": "1.1.0",',
          '  "scripts": {',
          '    "build": "tsrs",',
          '    "test": "vp test"',
          "  },",
          '  "private": true,',
          '  "type": "module"',
          "}",
          "",
        ].join("\n"),
      );
    }),
  );

  it.effect("keeps the keys around one it removes where they were", () =>
    Effect.gen(function* () {
      const text = yield* edited(manifest, (json) => {
        if (!isObject(json)) return json;
        const { version: _, ...rest } = json;
        return rest;
      });
      expect(JSON.parse(text)).toEqual({
        name: "widget",
        scripts: { build: "tsrs", test: "vp test" },
        private: true,
      });
      expect(Object.keys(JSON.parse(text))).toEqual(["name", "scripts", "private"]);
    }),
  );

  it.effect("keeps the file's indent, and its lack of a final newline", () =>
    Effect.gen(function* () {
      const tabs = '{\n\t"name": "widget",\n\t"nested": {\n\t\t"a": 1\n\t}\n}';
      expect(yield* edited(tabs, set("name", "gadget"))).toBe(
        '{\n\t"name": "gadget",\n\t"nested": {\n\t\t"a": 1\n\t}\n}',
      );
      const four = '{\n    "name": "widget"\n}\n';
      expect(yield* edited(four, set("name", "gadget"))).toBe('{\n    "name": "gadget"\n}\n');
    }),
  );

  it.effect("keeps Windows line endings", () =>
    Effect.gen(function* () {
      const crlf = '{\r\n  "name": "widget",\r\n  "private": true\r\n}\r\n';
      expect(yield* edited(crlf, set("name", "gadget"))).toBe(
        '{\r\n  "name": "gadget",\r\n  "private": true\r\n}\r\n',
      );
    }),
  );

  it.effect("keeps a file on one line on one line, and indents an empty one", () =>
    Effect.gen(function* () {
      expect(yield* edited('{"name":"widget"}', set("private", true))).toBe(
        '{"name":"widget","private":true}',
      );
      expect(yield* edited("{}\n", set("name", "widget"))).toBe('{\n  "name": "widget"\n}\n');
    }),
  );

  it.effect("that leaves the value as it was holds nothing, whatever the layout", () =>
    Effect.gen(function* () {
      const compact = '{\n  "files": ["src", "dist"]\n}\n';
      const committed = yield* Effect.gen(function* () {
        yield* Json.edit(MANIFEST, (json) => json);
        return yield* Effect.flatMap(Draft.Draft, (draft) => draft.commit);
      }).pipe(
        Effect.provideService(DryRun.DryRun, true),
        Effect.provide(DraftTesting.layerMemory({ files: { [MANIFEST]: compact } })),
      );
      expect(committed.changes).toEqual([]);
    }),
  );

  it.effect("of a file that isn't JSON fails naming the file", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(edited("{ name: widget }", (json) => json));
      expect(error).toMatchObject({ _tag: "InvalidJson", path: MANIFEST });
      expect(error.message).toContain(`${MANIFEST} isn't valid JSON`);
    }),
  );
});
