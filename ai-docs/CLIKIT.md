# CliKit

How CliKit, the base for this repo's CLIs, applies the general practices in the `typescript-effect` skill's CLI reference, and what it adds on top of Effect. Read that reference first; this page covers only CliKit's own choices. Terms are in [GLOSSARY.md](./GLOSSARY.md).

Designed in issue #12; built by its sub-issues #13–#20. Made a package of its own in #29.

## Where it lives

`packages/clikit`, the Public package `@camocado/clikit`: `CliKit`, `CliKitError`, `RunMode`, `Output`, `Style`, `Interaction` and `Testing`, with its internals under `src/internal/`. It runs from `src/` in this Repo and ships `dist/` beside `src/` from npm (ADR-0002).

- **Imports** follow Effect: the root re-exports each module as a namespace (`import { CliKit, Style } from "@camocado/clikit"`), and each is also its own path (`@camocado/clikit/Style`). `Testing` is only a path, as Effect keeps `effect/testing` out of its root. `"sideEffects": false` lets a bundler drop what a CLI doesn't use. `@camocado/clikit/internal/*` is blocked.
- **Dependencies**: `effect` is a peer at `^` the catalog's version (`^4.2.1` now), so a CLI and CliKit share one Effect. The floor moves with the catalog: a catalog bump raises both peers in the same change. It is not `catalog:`, which pins an exact version and would publish an exact peer. `@effect/platform-node` is an optional peer at the same floor, for `Testing` only. Both are devDependencies at `catalog:` for CliKit's own tests.
- **Boundary**: CliKit lists no workspace package, and two rules in `@camocado/oxlint` (`packages/oxlint-plugin`) hold every package to that: a relative import never leaves its package, and an import of a workspace package (one under the Repo's private or public scope) needs the importer's `package.json` to list it.
- **Testing** runs a CLI in-process on a described machine and reads its exit code (as Effect's runtime decides it), stdout, stderr and `--json` value. It asserts nothing, so it needs no test runner; output comes through Effect's `TestConsole`, which `@effect/vitest`'s `it.effect` provides.

repokit (`packages/repokit`, `@camocado/repokit`) is the CLI built on it: the `rk` bin, the repo model, the `pkg` commands, and the templates and fragments they copy. It runs `pnpm` and `vp` through its own `Process` module, and its process and filesystem errors are in its `RepoError`: running child processes isn't a CLI concern (ADR-0005). The root lists it as a devDependency, so pnpm links `rk` and the `rk` task runs it as an install would. It runs from `src/` because the workspace link resolves outside `node_modules`, where Node strips types; installed from npm it runs the built JavaScript in `dist/`, which the release check (`packages/release-check`) runs from a packed tarball.

repokit reads a Repo's settings from the `"repokit"` block of the root `package.json`, owned by its `Settings` module: `privateScope` (the **private scope**, `@repo` unless set), `publicScope` (the **public scope**, recorded the first time one is given) and `protectedPackages` (each a **protected package**, set by hand). A command that uses an unset scope records the value it used. The lint plugin reads both scopes from the same block, without validating them; repokit does that.

`CliKitError` holds only CliKit's own errors. An application's errors live with the domain that raises them, as repokit's do in `RepoError`, its filesystem and process failures included.

## Errors

Errors are Effect's (ADR-0005). An error is a plain `Schema.TaggedError` with a plain-text `message` built from its fields. One meant for people also sets Effect's `[CliError.userMessage]` to that message, and `Command.runWith`, inside `CliKit.run`, prints it under its `ERROR` heading on stderr, under `--json` too. No error carries styled text, an exit kind, or a sentence beyond `message`:

```ts
class AlreadyExists extends Schema.TaggedError<AlreadyExists, { readonly brand: unique symbol }>()(
  "AlreadyExists",
  { dir: Schema.String },
) {
  override get message() {
    return `${this.dir} already exists`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}
```

- **Exit codes are Effect's:** an error's own `Runtime.errorExitCode`, otherwise 1; 130 on interruption, including a quit at a prompt. CliKit adds no exit-code model.
- **An error without `userMessage`**, and a defect, are left to the runtime, which reports them as unexpected failures and exits 1.
- **CliKit's own errors** are `MissingInput` and `EmptyChoices` in `CliKitError`, shaped like Effect's `CliError`s: a type-id field that `CliKitError.isCliKitError` checks, and `userMessage`. Both exit 1.
- **The CLI's layer** is provided to the command's handler (`Command.provide`), so a failure building it, such as repokit's `NoRepoRoot`, prints like any command's.
- **A failure is never JSON.** Under `--json` stdout stays empty and the message goes to stderr; a caller checks the exit code, then reads the right stream.

## Output

- A command returns its Result, and `Output.command` prints it once: under `--json` one JSON value on stdout, the Result itself with no envelope; otherwise the command's `text`, an effect giving the lines for stdout. Failures pass through untouched, for Effect to print.
- stdout carries only the Result. Advice, such as "run `vp install`", is the command's own, printed with `Console.error` in both modes.
- Result text is styled by meaning through the `Style` service: `code`, `label`, `success`, `caution`, `info`, `danger`. CliKit builds it once from Effect's `TerminalCapabilities.canColor`; with colour off each function returns its input, so no escape code reaches a pipe, a file or JSON. Errors don't use it: their messages are plain text, which Effect's formatter escapes.
- **Root**: a CLI shows paths relative to a root it knows, as its toolchain (Vite+, oxlint, Vitest) does, so output reads the same on every machine. `CliKit.Root` is that directory, unset unless the CLI provides it around the run. `CliKit.layerRoot({ marker })` finds it as the nearest directory above the current one holding `marker`, and falls back to the directory the CLI was run in.
  - With a root, CliKit's `Formatter` strips it from the error messages Effect prints. Errors keep absolute paths in their fields, since a message getter can't read a service. A path outside the root stays absolute, and CliKit's own errors print as given: their message is a command to run.
  - Result text is the command's own: repokit's reads the Repo root to show paths relative to it. JSON keeps every path absolute.
  - repokit provides `layerRoot({ marker: "pnpm-workspace.yaml" })`, and `Repo.layer` loads from that root, failing with `NoRepoRoot` when it holds no marker.
- Every suggested command starts with the **invocation**, one value given to `CliKit.run` (`vpr rk` here), defaulting to the root command's name. CliKit puts it at the start of the command to run it builds for `MissingInput`, and of every help example: a CLI writes its examples from the command path (`${commandPath.join(" ")} …`), and CliKit swaps the root command's name for the invocation as it prints help. An example that starts with anything else prints as written.
- A command that suggests a command of its own reads the invocation from the `CliKit.Invocation` service, as `pkg sync` does for the command that repairs what it found. A message built in an error's `message` getter can't read a service, so the command reads it when it raises the error and stores the suggested command as one of the error's fields.

## Prompting

One mechanism: [ADR-0001](./_adrs/0001-one-prompting-mechanism.md).

- Commands ask through `Interaction`; `orAsk` returns a given value or asks for a missing one.
- Each parameter a command may ask for is marked `CliKit.prompted`, which makes it a **prompted parameter**. A parameter asked only when an earlier answer calls for it (`--public-scope`, only for public packages) stays unmarked: the command to run names it only when it is the one asked.
- Every question names the one flag or argument that answers it (`--tag`, `<name>`), and a select's choices are listed as available.
- A quit at a prompt (Ctrl-C, or the end of input) interrupts the run, which exits 130.
- A choice built at run time that comes up empty fails with `EmptyChoices`, naming what was looked for, whether or not anyone could answer.
- When nobody can answer (`--no-input`, or no terminal), CliKit fails with `MissingInput` and builds the command to run instead from Effect's `CommandSpec`: the invocation, the command path, the arguments as given, then a placeholder for every prompted parameter still missing (`--flag <metavar>`, or `<name>` for a positional argument). Commands never build usage strings.

## Groups and help

Groups are plain `Command.withSubcommands`, and help is Effect's. A group run without a subcommand shows its help on stdout and exits 0, as does `--help`. A command line that doesn't parse shows its help and the errors on stderr, under `--json` too, and exits 1. CliKit's presenter only routes help to the right stream and starts each example with the invocation.

## Run mode

`--json` and `--no-input` are on every CliKit CLI, owned by `RunMode` and registered with Effect's parser. `--no-input` is also read from the raw arguments before parsing, since whether anyone may be asked is settled before any command runs.
