# Modules

## Public and internal modules

A public module is the package's API: a file consumers import by name. In a `src/` and
`src/internal/` layout, every top-level file in `src/` is one. An internal module is
implementation shared by a few public modules, kept under `internal/` (or a `src/<dir>/internal/`)
and out of the package's exports. A new file starts internal and becomes public when a consumer
outside the package needs it. Testing is never the reason: a test reaches internal modules
directly (see [`TSCONFIG.md`](./TSCONFIG.md)).

An export that must stay in a public module without being API, such as one whose move to
`internal/` would create an import cycle, carries `@internal`. A build config with
`stripInternal` leaves it out of the published `.d.ts`. A public declaration whose type names an
`@internal` one then breaks the published types, which means the named one is API after all.

## Deciding where code goes

Code moves into `internal/` when all three hold:

1. Only the package's own modules use it.
2. No public declaration's type names it.
3. It is no use alone: it takes a hook only the package can supply, or it is one step of a public operation.

A public declaration whose type names it makes it public, whatever else holds. An ordinary service layer that needs nothing from the package, such as a `Style.layer` reading the terminal, fails the third test and stays public.

A service whose implementation is picked per run splits three ways: the public module holds the service and what callers use, an internal module builds the implementation for the run, and the public module that wires the run calls it. Effect's `cli` does this with `CliOutput.Formatter`, `internal/formatter.ts` and `Command.run`.

**Publish late.** Making an internal export public is a minor release; making a public one internal breaks consumers. A package that is an app or a CLI, with no library consumers yet, keeps everything internal but its entry point and what its tests and public types need. An extension API, such as one for plugins, is a deliberate set of modules designed for it, never the internals that happen to exist.

**Another package needs an internal.** The other package is a consumer, so in order of preference:

- Make it public, in a module of its own when it is an extension point. Test support, such as fakes and fixtures, goes in a public testing module the other package lists in `devDependencies`.
- When the two packages' code shares internals throughout, they are one package: merge them, each part in a `src/<dir>/` with its own `internal/`, as Effect's `http`, `rpc` and `cli` live in `effect`.
- When several packages share code none of them owns, it is a package of its own.
- A few lines: copy them.

A path alias, a relative import into another package's `src/`, or an `exports` entry opened for one package is never the answer.

## Imports

Import every module as a namespace, public or internal, including inside its own package and
in tests. Use `import type * as` when only its types are used. The one exception is a module
you take a single export from, which is imported by name.

```ts
import * as Plan from "./Plan.ts";
import type * as Model from "./Model.ts";
import * as Manifest from "./internal/manifest.ts";
import { decodeText } from "./internal/text.ts"; // the only export used from this module

const plan = yield* Plan.create(snapshot, template, name, "private");
```

## Export names

Name each export for its namespaced call site: `Plan.create`, not `Plan.planCreate`. A service
tag named after its module is the exception, and reads `Workspace.Workspace`.

## Tree-shaking

Namespace imports tree-shake like named imports while the namespace is only used through
member access. Passing it as a value, spreading it, or indexing it with a computed key keeps
the whole module.
