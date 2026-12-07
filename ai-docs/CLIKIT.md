# CliKit

How CliKit, the base for this repo's CLIs, applies the general practices in the `typescript-effect` skill's CLI reference, and what it adds on top of Effect. Read that reference first; this page covers only CliKit's own choices. Terms are in [GLOSSARY.md](./GLOSSARY.md).

Designed in issue #12; built by its sub-issues #13–#20.

## Where it lives

`packages/cli/src/clikit/`: `CliKit`, `CliKitError`, `RunMode`, `Output`, `Message`, `Interaction` and `Process`, with its internals under `clikit/internal/`. It imports nothing outside that folder, so it stays a move away from a package of its own: a `no-restricted-imports` override in the root `oxlint.config.ts` fails `vpr check` on any import that leaves it. The package's `exports` make it importable as `@repo/cli/clikit/<Module>` and block `@repo/cli/clikit/internal/*`.

`CliKitError` holds only CliKit's own errors. An application's errors live with the domain that raises them, as the dev CLI's do in `repo/RepoError`.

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
     get text() {
       return Message.msg`${Message.path(this.dir)} already exists`;
     }
   }
   ```

3. `Runtime.errorExitCode` on the error, for a library that supports CLIs without depending on CliKit.
4. The `exitKinds` map, for errors from code the CLI doesn't own.
5. `Effect.catchTag` in one command, when an error means something different there.

**The sentence.** CliKit prints the first sentence an error has: its `text` (a wrapped error), then Effect's `[CliError.userMessage]`, then its `message`. A library can set `CliError.userMessage` to give its errors a sentence for users without depending on CliKit, as it sets `Runtime.errorExitCode` for a code. `text` is a `Message`: parts marked by meaning (`code`, `path`, status tags), with paths kept absolute and rendered at the edge.

**Encoding.** Under `--json` an error is encoded with its own class, plus its plain sentence as `message`. A tagged error that isn't a `Schema` class is reported as `_tag` and `message` only, never by serializing its fields. So is one whose encoding fails, such as a field whose encoding needs a service the run doesn't have: the output is still one JSON value, and the exit code is still the error's. An error can also carry lines for stdout, for a failure that still has a partial result.

## Output

- Under `--json`, one JSON value on stdout: the result, or the error. No envelope.
- Text paths render relative to the current directory; JSON paths stay absolute. There is no base-path setting.
- Every suggested command starts with the **invocation**, one value given to `CliKit.run` (`vpr cli` here), defaulting to the root command's name.

## Prompting

One mechanism: [ADR-0001](./_adrs/0001-one-prompting-mechanism.md).

- Commands ask through `Interaction`; `orAsk` returns a given value or asks for a missing one.
- Each parameter a command may ask for is marked `CliKit.prompted`, which makes it a **prompted parameter**. A parameter asked only when an earlier answer calls for it (`--npm-scope`, only for public packages) stays unmarked: the command to run names it only when it is the one asked.
- Every question names the one flag or argument that answers it (`--tag`, `<name>`), and a select's choices are listed as available.
- When nobody can answer (`--no-input`, or no terminal), CliKit fails with `MissingInput` and builds the command to run instead from Effect's `CommandSpec`: the invocation, the command path, the arguments as given, then a placeholder for every prompted parameter still missing (`--flag <metavar>`, or `<name>` for a positional argument). Commands never build usage strings.

## Groups

Groups are plain `Command.withSubcommands`. `CliKit.run` turns Effect's implicit help into `MissingSubcommand`, exit 2, listing the subcommands from `CommandSpec`. An explicit `--help` still exits 0. A leaf with no handler is `Unexpected`.

## Run mode

`--json` and `--no-input` are on every CliKit CLI, owned by `RunMode`, and read from the raw arguments before parsing as well as registered with Effect's parser.
