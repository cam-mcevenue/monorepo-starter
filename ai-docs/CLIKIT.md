# CliKit

How CliKit, the base for this repo's CLIs, applies the general practices in the `typescript-effect` skill's CLI reference, and what it adds on top of Effect. Read that reference first; this page covers only CliKit's own choices. Terms are in [GLOSSARY.md](./GLOSSARY.md).

Designed in issue #12; built by its sub-issues #13–#20. Made a package of its own in #29.

## Where it lives

`packages/clikit`, the Public package `@camocado/clikit`: `CliKit`, `CliKitError`, `RunMode`, `Output`, `Style`, `Message`, `Interaction` and `Testing`, with its internals under `src/internal/`. It runs from `src/` in this Repo and ships `dist/` beside `src/` from npm (ADR-0002).

- **Imports** follow Effect: the root re-exports each module as a namespace (`import { CliKit, Message } from "@camocado/clikit"`), and each is also its own path (`@camocado/clikit/Message`). `Testing` is only a path, as Effect keeps `effect/testing` out of its root. `"sideEffects": false` lets a bundler drop what a CLI doesn't use. `@camocado/clikit/internal/*` is blocked.
- **Dependencies**: `effect` is a peer at `^` the catalog's version (`^4.2.1` now), so a CLI and CliKit share one Effect. The floor moves with the catalog: a catalog bump raises both peers in the same change. It is not `catalog:`, which pins an exact version and would publish an exact peer. `@effect/platform-node` is an optional peer at the same floor, for `Testing` only. Both are devDependencies at `catalog:` for CliKit's own tests.
- **Boundary**: CliKit lists no workspace package, and two rules in `@camocado/oxlint` (`packages/oxlint-plugin`) hold every package to that: a relative import never leaves its package, and an import of a workspace package (one under the Repo's private or public scope) needs the importer's `package.json` to list it.
- **Testing** runs a CLI in-process on a described machine and reads its exit code, stdout, stderr and `--json` value. It asserts nothing, so it needs no test runner; output comes through Effect's `TestConsole`, which `@effect/vitest`'s `it.effect` provides.

repokit (`packages/repokit`, `@camocado/repokit`) is the CLI built on it: the `rk` bin, the repo model, the `pkg` commands, and the templates and fragments they copy. It runs `pnpm` and `vp` through its own `Process` module, and its process and filesystem errors are in its `RepoError`: running child processes isn't a CLI concern (ADR-0005). The root lists it as a devDependency, so pnpm links `rk` and the `rk` task runs it as an install would. It runs from `src/` because the workspace link resolves outside `node_modules`, where Node strips types; installed from npm it runs the built JavaScript in `dist/`, which the release check (`packages/release-check`) runs from a packed tarball.

repokit reads a Repo's settings from the `"repokit"` block of the root `package.json`, owned by its `Settings` module: `privateScope` (the **private scope**, `@repo` unless set), `publicScope` (the **public scope**, recorded the first time one is given) and `protectedPackages` (each a **protected package**, set by hand). A command that uses an unset scope records the value it used. The lint plugin reads both scopes from the same block, without validating them; repokit does that.

`CliKitError` holds only CliKit's own errors. An application's errors live with the domain that raises them, as repokit's do in `RepoError`, its filesystem and process failures included.

## Errors

**Exit codes are Effect's.** CliKit reads an error's code with `Runtime.getErrorExitCode` and adds no second mechanism. Its four **exit kinds** are names for the codes it produces itself: `usage` 2, `refused` 1, `failed` 3, `cancelled` 130.

**Which code a typed failure exits with**, first match wins:

1. The `exitKinds` map given to `CliKit.run`, when it names the error's `_tag`. It is optional and partial: list only the errors to change. Its keys are the `_tag`s of the root command's error type, which Effect merges up through `withSubcommands`, minus CliKit's own errors (`Exclude<E, CliKitError.CliKitError>`, a type only they carry), so they autocomplete and a misspelled or removed tag fails to compile. Its values are only the four exit kinds.
2. The error's own `Runtime.errorExitCode`, honoured even outside the four kinds.
3. Effect's default, 1.

A defect is always `Unexpected`, exit 3, with the stack on stderr. An interruption is `Cancelled`, exit 130.

**Adding an error**, in the order to reach for them:

1. A plain `Schema.TaggedError`: exit 1, its own `message`.
2. A CliKit wrapper (`CliKitError.usage`, `.refused`, `.failed`, `.cancelled`) over Effect's class, for a CLI-owned error that wants a styled sentence or another kind. The wrapper sets the exit code and `kind`, makes `message` the plain sentence, and makes `text` required:

   ```ts
   class AlreadyExists extends CliKitError.refused(
     Schema.TaggedError<AlreadyExists, { readonly brand: unique symbol }>()("AlreadyExists", {
       dir: Schema.String,
     }),
   ) {
     override get text() {
       return Message.msg`${Message.path(this.dir)} already exists`;
     }
   }
   ```

   `text` takes `override`. Compiled from source it's abstract and `override` is optional. A published CliKit's declarations can't mark a mixin's member abstract, though, so there it's a concrete member that `noImplicitOverride` requires `override` on. It also means that from npm, leaving `text` out doesn't fail to compile.

3. `Runtime.errorExitCode` on the error, for a library that supports CLIs without depending on CliKit.
4. The `exitKinds` map, for errors from code the CLI doesn't own.
5. `Effect.catchTag` in one command, when an error means something different there.

**The sentence.** CliKit prints the first sentence an error has: its `text` (a wrapped error), then Effect's `[CliError.userMessage]`, then its `message`. A library can set `CliError.userMessage` to give its errors a sentence for users without depending on CliKit, as it sets `Runtime.errorExitCode` for a code. `text` is a `Message`: parts marked by meaning (`code`, `path`, status tags), with paths kept absolute and rendered at the edge.

**Encoding.** Under `--json` an error is encoded with its own class, plus its plain sentence as `message`. A tagged error that isn't a `Schema` class is reported as `_tag` and `message` only, never by serializing its fields. So is one whose encoding fails, such as a field whose encoding needs a service the run doesn't have: the output is still one JSON value, and the exit code is still the error's. An error can also carry lines for stdout, for a failure that still has a partial result.

## Output

- A command returns its Result, and `Output.command` prints it once: under `--json` one JSON value on stdout, the Result itself with no envelope; otherwise the command's `text`, an effect giving the lines for stdout. Under `--json` an error is still one JSON value on stdout, until the errors ticket (#55).
- stdout carries only the Result. Advice, such as "run `vp install`", is the command's own, printed with `Console.error` in both modes.
- Result text is styled by meaning through the `Style` service: `code`, `label`, `success`, `caution`, `info`, `danger`. CliKit builds it once from Effect's `TerminalCapabilities.canColor`; with colour off each function returns its input, so no escape code reaches a pipe, a file or JSON. Error sentences still use `Message`.
- CliKit doesn't render paths in Result text. repokit shows them relative to the Repo root, so text reads the same from any directory, and keeps them absolute in JSON.
- Every suggested command starts with the **invocation**, one value given to `CliKit.run` (`vpr rk` here), defaulting to the root command's name. CliKit puts it at the start of the commands it builds ("run this instead", a missing subcommand) and of every help example: a CLI writes its examples from the command path (`${commandPath.join(" ")} …`), and CliKit swaps the root command's name for the invocation as it prints help. An example that starts with anything else prints as written.
- A command that suggests a command of its own reads the invocation from the `CliKit.Invocation` service, as `pkg sync` does for the command that repairs what it found. A message built in an error's `text` getter can't read a service, so the command reads it when it raises the error and stores the suggested command as one of the error's fields.

## Prompting

One mechanism: [ADR-0001](./_adrs/0001-one-prompting-mechanism.md).

- Commands ask through `Interaction`; `orAsk` returns a given value or asks for a missing one.
- Each parameter a command may ask for is marked `CliKit.prompted`, which makes it a **prompted parameter**. A parameter asked only when an earlier answer calls for it (`--public-scope`, only for public packages) stays unmarked: the command to run names it only when it is the one asked.
- Every question names the one flag or argument that answers it (`--tag`, `<name>`), and a select's choices are listed as available.
- When nobody can answer (`--no-input`, or no terminal), CliKit fails with `MissingInput` and builds the command to run instead from Effect's `CommandSpec`: the invocation, the command path, the arguments as given, then a placeholder for every prompted parameter still missing (`--flag <metavar>`, or `<name>` for a positional argument). Commands never build usage strings.

## Groups

Groups are plain `Command.withSubcommands`. `CliKit.run` turns Effect's implicit help into `MissingSubcommand`, exit 2, listing the subcommands from `CommandSpec`. An explicit `--help` still exits 0. A leaf with no handler is `Unexpected`.

## Run mode

`--json` and `--no-input` are on every CliKit CLI, owned by `RunMode`, and read from the raw arguments before parsing as well as registered with Effect's parser.
