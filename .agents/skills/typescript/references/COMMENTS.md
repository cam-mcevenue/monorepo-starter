# Comments

Doc comments are JSDoc in the format Effect's packages use, so a package's docs read like those of the library most code here builds on. Effect's `@stability` tag is left out. A comment carries what the code can't say; everything the code says, it leaves to the code.

## Public modules

**Module header.** The file opens with a doc comment above its imports: what the module is for, and any rule that holds across it. It ends with `@since`.

```ts
/**
 * Reading and writing `package.json`.
 *
 * A manifest is kept twice: its exact contents, which is what gets written
 * back, and the fields the CLI reads, decoded from those contents.
 *
 * @since 1.0.0
 */
import { Effect, Schema } from "effect";
```

**Exports.** Every export has a doc comment, its sections in this order, each one only where it adds something:

1. A one-sentence description.
2. `**When to use**`: when to reach for it over its neighbours. Left out when the name already says.
3. `**Details**`: behaviour the signature can't show, such as what it fails with, or what it keeps and drops.
4. `**Gotchas**`: what surprises a caller.
5. `**Example** (Title)`: a `ts` block that imports by the package name, declares its inputs with `declare const`, and shows results as `// =>`.
6. `@see`, then `@category`, then `@since`.

```ts
/**
 * Decodes an npm scope as a person typed it.
 *
 * **Details**
 *
 * The input is trimmed, and the `@` is added when it was left off, before it is
 * validated. Fails with `RepoError.InvalidScope`, which names the input as given.
 *
 * **Example** (A scope without its `@`)
 *
 * ```ts
 * import * as Model from "@repo/pkg/Model"
 *
 * const scope = Model.decodeScope("acme") // succeeds with "@acme"
 * ```
 *
 * @category decoding
 * @since 1.0.0
 */
```

An example is code: it typechecks against the package, as a test would. Nothing checks it automatically yet, so typecheck it when writing it.

**Members.** Every interface property and every schema field has its own doc comment, one sentence. A schema and its same-name interface each carry the description; the schema's alone carries Details and an Example.

**Overloads.** Each overload signature carries the full doc comment: an editor shows the doc of the overload a call matches.

**Index files.** A doc comment above each `export * as X`, one sentence and `@since`.

**Categories.** Free text that groups a module's docs. Use the names Effect's packages use most: `models`, `schemas`, `constructors`, `combinators`, `getters`, `guards`, `services`, `layers`, `errors`, `constants`, `decoding`, `encoding`, `converting`, `transforming`, `formatting`, `parsing`, `running`. Where none fits, `utils`.

**`@since`** is the version the export first shipped in, and never changes after.

## Internal modules

**Module header** only when the file name doesn't say what the module is for. No `@since`.

**Exports** end in `@internal`, after a description when the name isn't enough; a bare `/** @internal */` otherwise. No `@category`, `@since` or Example: nothing outside the package can import them.

## Comments in code

An unexported helper, a statement or a line carries a comment only when the code can't say it:

- **Mirrored behaviour**: the code copies a dependency's rule, such as the values Effect's parser reads as true.
- **A reason**: why the code takes this path over the obvious one.
- **A non-obvious rule**: an order, a key, or a lifetime the code depends on.

A comment that restates the name or the code goes. A comment holding a rule the types could enforce becomes the types (see [`PATTERNS.md`](./PATTERNS.md)).
